// Run from the repository root. Only --cloud opts in to billable service traffic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
const backend=createRequire(new URL('../../../server/package.json',import.meta.url));
const {values}=parseArgs({options:{
    participants:{type:'string',default:'32'}, seconds:{type:'string',default:'10'},
    route:{type:'string',default:'auto'},cloud:{type:'boolean',default:false},
}});
const size=Number(values.participants), duration=Number(values.seconds);
assert(Number.isInteger(size) && size>=2 && size<=32);
assert(Number.isInteger(duration) && duration>=5 && duration<=300);
assert(['mixed','auto','udp','tls'].includes(values.route));
assert(values.cloud || values.route==='auto','Transport selection requires --cloud');
const cloudSettings=values.cloud ? backend('./test/cloudMedia')() : null;

const {start}=backend('./test/fixture');
const {generateAccessToken}=backend('./src/services/tokenService');
const {iceConfiguration}=backend('./src/services/relay');
const {RoomServiceClient}=backend('livekit-server-sdk');
const mongoose=backend('mongoose');
const host='127.0.0.1', port=5180;
let fixture, vite, service, roomId, chatId;
const browsers=[];
const frames=[];
const all=method=>Promise.all(frames.map(frame=>frame.evaluate(m=>window.participant[m](),method)));
const route=i=>values.route==='mixed'?['udp','tls'][i%2]:values.route;

async function waitFor(label,condition,timeout=60000) {
    const until=Date.now()+timeout;
    let clients, polls=0;
    do {
        clients=await all('status');
        const failed=clients.findIndex(c=>c.failure);
        if (failed>=0) throw Error('Client '+failed+' failed during '+label+' — '+JSON.stringify(clients[failed]));
        if (condition(clients)) return clients;
        if (label==='media' && (++polls%12===0)) {
            const pending=clients.map((c,i)=>({i,...c})).filter(c=>!c.sound||c.frames<2||c.audioCount<size-1);
            console.log('Pending media',pending.length,JSON.stringify(pending.slice(0,3)));
        }
        await sleep(350);
    } while (Date.now()<until);
    const count=key=>clients.filter(c=>c[key]).length;
    const minTracks=Math.min(...clients.map(c=>c.audioCount));
    throw Error(label+' timed out. Ready '+count('ready')+', video '+count('frames')+', sound '+count('sound')+', minimum audio tracks '+minTracks);
}

async function run() {
    fixture=await start(5179);
    const {User,Chat,Call}=mongoose.models;
    Object.assign(process.env,values.cloud?cloudSettings:{
        LIVEKIT_URL:'ws://127.0.0.1:7880',LIVEKIT_API_KEY:'devkey',LIVEKIT_API_SECRET:'secret',
    });
    service=new RoomServiceClient(process.env.LIVEKIT_URL.replace(/^ws/,'http'),process.env.LIVEKIT_API_KEY,process.env.LIVEKIT_API_SECRET);
    vite=await createServer({root:fileURLToPath(new URL('../../',import.meta.url)),configFile:false,envDir:false,
        logLevel:'error',server:{host,port,strictPort:true,hmr:false,cors:false},
        optimizeDeps:{include:['openpgp','socket.io-client','livekit-client','zustand','react','axios','react-hot-toast']}});
    await vite.listen();
    const launch=()=>chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||undefined,args:[
        '--disable-extensions','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling',
        '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
    ]});
    const base='http://'+host+':'+port;
    const users=Array.from({length:size},(_,index)=>({
        _id:new mongoose.Types.ObjectId(),name:'Load '+index,username:'load'+index,
        email:'load'+index+'@example.com',sessions:[{_id:new mongoose.Types.ObjectId()}],hidePresence:true,blockedUsers:[],
    }));
    const ids=users.map(u=>String(u._id));
    // Avoid concentrating all decoders and ICE connections in a single
    // Chrome process. Each participant has its own keys, socket and tracks.
    for(let offset=0;offset<size;offset+=4) {
        if (offset%16===0) browsers.push(await launch());
        const page=await browsers.at(-1).newPage();
        page.on('crash',()=>console.error('Renderer failed at client '+offset));
        page.on('pageerror',e=>console.error('Browser error',e.name));
        page.on('console',msg=>{if(msg.type()==='error' && !values.cloud) console.log('Local browser',msg.text().replace(/\?[^ ']+/g,'').slice(0,176));});
        await page.goto(base+'/test/calls/load.html');
        await page.evaluate(async n=>{
            const pending=[];
            for (let i=0;i<n;i++) {
                const el=document.createElement('iframe');
                el.src='/test/calls/load.html';
                pending.push(new Promise(resolve=>el.onload=resolve));
                el.width=180;
                el.height=120;
                document.body.append(el);
            }
            await Promise.all(pending);
        },Math.min(4,size-offset));
        const batch=page.frames().slice(1);
        await Promise.all(batch.map(async (frame,i)=>{
            const key=await frame.evaluate(async uid=>{
                window.participant=await import(new URL('/test/calls/participant.js',document.baseURI).href);
                return window.participant.enroll(uid);
            },ids[offset+i]);
            users[offset+i].encryptionKey=key;
        }));
        frames.push(...batch);
    }
    assert.equal(frames.length,size);
    await User.collection.insertMany(users);
    chatId=(await Chat.create({isGroup:true,participants:ids,groupName:'Synthetic media check',groupOwner:ids[0]})).id;
    await Promise.all(frames.map(async (f,i)=>{
        const config=iceConfiguration();
        if (values.cloud) assert(config.managedTurn && config.iceTransportPolicy==='relay');
        const token=generateAccessToken(ids[i],String(users[i].sessions[0]._id));
        await f.evaluate(opts=>window.participant.connect(opts),{uid:ids[i],index:i,watch:ids[(i+1)%size],url:fixture.url,token,config,route:route(i)});
    }));
    console.log('Enrolled '+size+' synthetic clients for '+(values.cloud?'LiveKit Cloud':'loopback')+' ('+values.route+').');
    const join=i=>frames[i].evaluate(([id,host])=>window.participant.join(id,host),[chatId,!i]);
    await join(0);
    await waitFor('host',clients=>clients[0].ready);
    roomId=(await Call.findOne({chatId})).room;
    for (let start=1;start<size;start+=4) {
        const n=Math.min(size,start+4);
        await Promise.all(frames.slice(start,n).map((_,i)=>join(start+i)));
        await waitFor('join '+n,clients=>clients.slice(0,n).every(c=>c.ready&&c.peers===n-1));
        console.log(n+' clients connected.');
    }
    const clients=await waitFor('media',list=>list.every(c=>c.audioCount===size-1&&c.frames>1&&c.sound));
    const participants=await service.listParticipants(roomId);
    assert.equal(participants.length,size);
    for (const p of participants) {
        assert.equal(p.tracks.length,2);
        assert(p.tracks.every(track=>track.encryption>0),'Unencrypted publication');
    }
    const baseline=await all('stats');
    const started=Date.now();
    console.log('All '+size+' clients received '+(size-1)+' audio tracks and decoded their assigned video. Sampling '+duration+'s.');
    await sleep(duration*1000);
    const end=await all('stats');
    const final=await all('status');
    const sampleSeconds=(Date.now()-started)/1000;
    let received=0, lost=0;
    const routes={};
    for (let i=0;i<size;i++) {
        const info=end[i];
        // LiveKit may multiplex publishing and subscribing on one transport.
        assert(info.routes.length>0,'Missing transport for '+i);
        for (const routeInfo of info.routes) {
            const {candidate,policy,scheme,relay}=routeInfo;
            // Chrome can report a peer-reflexive candidate derived from TURN.
            // Require the selected TURN URL scheme, relay protocol and policy.
            const viaTurn=candidate==='relay' || (candidate==='prflx' &&
                ((scheme==='turns' && relay==='tls') || (scheme==='turn' && ['udp','tcp'].includes(relay))));
            if (values.cloud) assert(policy==='relay' && viaTurn,
                'Expected TURN for '+i+', observed '+JSON.stringify(routeInfo));
            const r=viaTurn ? 'relay-'+relay : 'direct';
            if (route(i)!=='auto') assert.equal(r,'relay-'+route(i));
            routes[r]=(routes[r]||0)+1;
        }
        assert(final[i].ready && final[i].sound && final[i].frames>clients[i].frames && final[i].audioCount===size-1,'Stalled media at '+i);
        assert(info.received>baseline[i].received,'No media at '+i);
        received+=info.received-baseline[i].received;
        lost+=Math.max(0,info.lost-baseline[i].lost);
    }
    console.log(JSON.stringify({participants:size,encryptedTracks:2*size,routes,received,lost,
        minimumDecodedFrames:Math.min(...final.map((c,i)=>c.frames-clients[i].frames)),sampleSeconds}));
}

try { await run(); }
finally {
    if (frames[0]&&chatId) await frames[0].evaluate(id=>window.participant.close(id),chatId).catch(()=>{});
    await Promise.allSettled(browsers.map(b=>b.close()));
    if (roomId) await service.deleteRoom(roomId).catch(()=>{});
    await vite?.close();
    await fixture?.stop();
}
