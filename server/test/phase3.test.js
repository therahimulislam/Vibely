const opaque = require('./opaque');
let signingKey, readingKey;
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createECDH, createHmac, randomBytes, randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io } = require('../../client/node_modules/socket.io-client');
const { start } = require('./fixture');
let app, second, alice, bob, chat, User, Chat, Message;
async function request(endpoint, account, method='GET', body, status=200) {
    const response = await fetch(app.url+'/api/'+endpoint,{method,headers:{
        'Content-Type':'application/json',Authorization:'Bearer '+account?.accessToken,
    },body:body == null ? undefined : JSON.stringify(body)});
    const data = await response.json().catch(()=>({}));
    assert.equal(response.status,status, endpoint+' '+(data.error||response.status));
    return data;
}
async function wait(s,event) {
    try { return (await once(s,event,{signal:AbortSignal.timeout(6000)}))[0]; }
    catch { throw Error('Timeout waiting for '+event); }
}
const login = username => request('auth/login',null,'POST',{email:username+'@example.com',password:'test-pass',deviceId:randomUUID()});
before(async()=>{
    app = await start(0,true);
    ({User,Chat,Message}=mongoose.models);
    for (const username of ['alice','bobby']) {
        await User.create({username,name:username,email:username+'@example.com',password:'test-pass',isVerified:true});
    }
    alice=await login('alice');
    bob=await login('bobby');
    const {generateIdentity,unlockIdentity} = await import('../../client/src/utils/vault.js');
    const secret='local recovery phrase for testing';
    const [a,b]=await Promise.all([generateIdentity(alice.user._id,secret),generateIdentity(bob.user._id,secret)]);
    await request('security/key',alice,'POST',{publicKey:a.publicKey});
    await request('security/key',bob,'POST',{publicKey:b.publicKey});
    await request('security/key',alice,'POST',{publicKey:b.publicKey},409);
    signingKey = await unlockIdentity(alice.user._id,secret,a.backup,a.keyId);
    readingKey = await unlockIdentity(bob.user._id,secret,b.backup,b.keyId);
    chat=await Chat.create({participants:[alice.user._id,bob.user._id]});
});
after(async()=>{
    if (second) { second.closing=true; await second.close(); }
    if (app) await app.stop();
});

test('production preflight rejects insecure origins, weak secrets and broken provider settings', async () => {
    const {validateDeployment} = require('../src/services/infrastructure');
    const config = {
        NODE_ENV:'production', CLIENT_URL:'https://app.example.com', CLIENT_URLS:'',
        JWT_SECRET:randomBytes(32).toString('hex'), REFRESH_SECRET:randomBytes(32).toString('hex'),
        TURN_SECRET:'', TURN_URLS:'', TURN_RELAY_ONLY:'0', STUN_URL:'',
        LIVEKIT_URL:'', LIVEKIT_API_KEY:'', LIVEKIT_API_SECRET:'',
        VAPID_PRIVATE_KEY:'', VAPID_PUBLIC_KEY:'', VAPID_SUBJECT:'',
    };
    const previous = Object.fromEntries(Object.keys(config).map(key => [key,process.env[key]]));
    try {
        Object.assign(process.env,config);
        assert.doesNotThrow(validateDeployment);
        const {iceConfiguration} = require('../src/services/relay');
        assert.equal(iceConfiguration().iceTransportPolicy,'all');
        assert.match(iceConfiguration().iceServers[0].urls,/^stun:/);
        assert.throws(()=>iceConfiguration(true),{statusCode:503});
        process.env.STUN_URL='off';
        assert.deepEqual(iceConfiguration().iceServers,[]);
        for (const overrides of [
            {LIVEKIT_URL:'wss://video.example.com'},
            {LIVEKIT_URL:'ws://video.example.com',LIVEKIT_API_KEY:'key',LIVEKIT_API_SECRET:'secret'},
            {CLIENT_URL:''}, {CLIENT_URL:'https://*.example.com'}, {CLIENT_URL:'http://app.example.com'},
            {JWT_SECRET:'short'}, {JWT_SECRET:config.REFRESH_SECRET}, {TURN_RELAY_ONLY:'1'},
            {VAPID_SUBJECT:'mailto:ops@example.com'},
        ]) {
            Object.assign(process.env,config,overrides);
            assert.throws(validateDeployment);
        }
        const pair = require('web-push').generateVAPIDKeys();
        Object.assign(process.env,config,{VAPID_SUBJECT:'mailto:ops@example.com',
            VAPID_PRIVATE_KEY:pair.privateKey,VAPID_PUBLIC_KEY:pair.publicKey});
        assert.doesNotThrow(validateDeployment);
        process.env.VAPID_PUBLIC_KEY = require('web-push').generateVAPIDKeys().publicKey;
        assert.throws(validateDeployment,/matching VAPID/);
    } finally {
        for (const [key,value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
    assert.equal((await request('health')).status,'ok');
    assert.equal((await request('ready')).ready,true);
});

test('relay credentials are scoped, time limited and never downgrade a relay-only call',async()=>{
    await request('security/ice',null,'GET',null,401);
    await request('security',bob,'PATCH',{relayOnly:true},503);
    process.env.TURN_SECRET=randomBytes(32).toString('hex');
    process.env.TURN_URLS='turns:relay.example.com:5349?transport=tcp,turn:relay.example.com:3478';
    try {
        await request('security',bob,'PATCH',{relayOnly:true,hideTyping:true});
        const config=await request('security/ice',bob);
        assert.equal(config.iceTransportPolicy,'relay');
        const server=config.iceServers[0];
        assert.equal(server.urls.length,2);
        assert.ok(config.expiresAt > Date.now()/1000 && config.expiresAt <= Date.now()/1000+3600);
        assert.equal(server.credential,createHmac('sha1',process.env.TURN_SECRET).update(server.username).digest('base64'));
        assert.equal(JSON.stringify(config).includes(process.env.TURN_SECRET),false);
        assert.notEqual((await request('security/ice',alice)).iceServers[0].username,server.username);
        process.env.TURN_URLS='';
        await request('security/ice',bob,'GET',null,503);
        await request('security',bob,'PATCH',{relayOnly:false,hideTyping:false});
    } finally {process.env.TURN_SECRET='';process.env.TURN_URLS='';}
});

test('sealed delivery keeps envelopes out of history, checks membership and rejects forwarding',async()=>{
    const {seal,unseal} = await import('../../client/src/utils/vault.js');
    const id = signingKey;
    const api = 'security/letters/';
    const {members} = await request('security/keys/'+chat.id,alice);
    const payload = await seal(id,chat.id,members,'highly private',null);
    await request(api+chat.id,alice,'POST',{...payload,recipients:payload.recipients.slice(1)},409);
    const {message}=await request(api+chat.id,alice,'POST',payload,201);
    assert.equal(message.text,'');
    assert.equal(message.privateEnvelope,undefined);
    const history = await request('messages/'+chat.id,bob);
    assert.equal(JSON.stringify(history).includes(payload.ciphertext),false);
    const letter=await request(api+message._id,bob);
    const recipient=readingKey;
    assert.equal((await unseal(recipient,letter,message)).text,'highly private');
    await assert.rejects(unseal(recipient,{...letter,chatId:randomUUID()},message));
    await assert.rejects(unseal(recipient,{...letter,ciphertext:letter.ciphertext.slice(0,-32)},message));
    await request('messages/'+message._id+'/forward',bob,'POST',{chatId:chat.id},400);
    const once = await seal(id,chat.id,members,'caption',new File(['photo'],'photo.png',{type:'image/png'}),{inline:true,once:true});
    const response = await request(api+chat.id,alice,'POST',{...once,inline:true,once:true},201);
    const url = api+response.message._id;
    await request(url,bob,'GET',null,403);
    await request(url+'/open',alice,'POST',{},403);
    const attempts = await Promise.all([1,2].map(()=>fetch(app.url+'/api/'+url+'/open',{
        method:'POST',headers:{Authorization:'Bearer '+bob.accessToken},
    })));
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,410]);
    const opened = await attempts.find(r=>r.ok).json();
    assert.equal((await unseal(recipient,opened,response.message)).text,'caption');
    await request('messages/'+response.message._id+'?type=everyone',alice,'DELETE');
    await Chat.updateOne({_id:chat.id},{$pull:{participants:bob.user._id}});
    try { await request(api+message._id,bob,'GET',null,404); }
    finally { await Chat.updateOne({_id:chat.id},{$push:{participants:bob.user._id}}); }
    await request('messages/'+message._id+'?type=everyone',alice,'DELETE');
    assert.equal((await Message.findById(message._id).select('+privateEnvelope')).privateEnvelope,undefined);
});

test('encrypted history batches only visible inline letters and defers large files', async () => {
    const {seal,unseal} = await import('../../client/src/utils/vault.js');
    const thread = await Chat.create({participants:[alice.user._id,bob.user._id]});
    const path = 'security/letters/'+thread.id;
    const {members} = await request('security/keys/'+thread.id,alice);
    const file = new File(['attachment'], 'plan.txt', {type:'text/plain'});
    const payload = await seal(signingKey, thread.id, members, 'caption', file, {inline:true});
    const {message} = await request(path,alice,'POST',{...payload,inline:true},201);
    const create = attrs => Message.create({
        chatId:thread._id,senderId:alice.user._id,type:'sealed',inlineEncrypted:true,
        privateEnvelope:{recipients:payload.recipients,ciphertext:payload.ciphertext}, ...attrs,
    });
    const hidden = await Promise.all([
        create({deletedFor:[bob.user._id]}),create({isDeleted:true}),create({inlineEncrypted:false}),
        create({expiresAt:new Date(Date.now()-1000)}),create({chatId:chat._id}),
        create({privateEnvelope:{recipients:[],ciphertext:payload.ciphertext}}),
    ]);
    const once = await create({viewOnce:{enabled:true}});
    const large = await create({privateEnvelope:{recipients:payload.recipients,ciphertext:randomBytes(100000).toString('base64')}});
    const chunked = await create({privateEnvelope:{recipients:payload.recipients,ciphertext:'message:'+'a'.repeat(64)}});
    const ids = [message._id,once.id,large.id,chunked.id,...hidden.map(row=>row.id)];
    const batch = (ids,code=200) => request(path+'/batch',bob,'POST',{ids},code);
    const page = await batch(ids);
    assert.deepEqual(Object.keys(page.letters),[message._id]);
    assert.deepEqual(page.separate.sort(),[large.id,chunked.id].sort());
    const body = await unseal(readingKey,page.letters[message._id],message,{attachmentBlob:true});
    assert.equal(body.text,'caption');
    assert.equal(await body.file.blob.text(),'attachment');
    assert.equal(body.file.bytes,undefined);
    assert.equal((await Message.findById(once._id)).viewOnce.views.length,0);
    const previews = (code = 200) => request('security/previews',bob,'POST',{ids,chatIds:ids.map(() => thread.id)},code);
    assert.deepEqual(Object.keys((await previews()).letters),[message._id]);
    await Chat.updateOne({_id:thread.id},{$set:{lastMessage:once._id}});
    assert.deepEqual(await previews(),{letters:{},separate:[]});
    assert.equal((await Message.findById(once._id)).viewOnce.views.length,0);
    await Chat.updateOne({_id:thread.id},{$set:{lastMessage:large._id}});
    assert.deepEqual(await previews(),{letters:{},separate:[large.id]});
    await request('security/previews',bob,'POST',{ids:[message._id],chatIds:[]},400);
    await batch(Array(31).fill(message._id),400);
    await batch(['invalid'],400);
    await Chat.updateOne({_id:thread.id},{$pull:{participants:bob.user._id}});
    await batch(ids,404);
    assert.deepEqual(await previews(),{letters:{},separate:[]});
});

test('push sends a generic payload once, honors mutes and revoked sessions, prunes stale endpoints',async()=>{
    const push=require('../src/services/push');
    const {Job,Subscription}=require('../src/models/Push');
    const browser=await login('bobby');
    const keys=require('web-push').generateVAPIDKeys();
    Object.assign(process.env,{VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:'mailto:test@example.com'});
    const ecdh=createECDH('prime256v1');
    const entry={endpoint:'https://fcm.googleapis.com/fcm/send/fixture',keys:{
        auth:randomBytes(16).toString('base64url'),p256dh:ecdh.generateKeys().toString('base64url'),
    }};
    const events=[];
    const send=async (endpoint,payload)=>events.push(JSON.parse(payload));
    const queue=async (mock=send)=>{
        const msg=await Message.create({chatId:chat.id,senderId:alice.user._id,text:'do not include in notification'});
        await push.enqueue(msg);
        await Job.updateMany({},{$set:{due:new Date(0)}});
        await Promise.all([push.drain(mock),push.drain(mock)]);
    };
    try {
        await request('security/push',browser,'PUT',{...entry,endpoint:'https://localhost/unsafe'},400);
        await request('security/push',browser,'PUT',entry,204);
        await queue();
        assert.deepEqual(events,[{kind:'message',silent:false}]);
        await request('users/chat-notifications',browser,'PUT',{chatId:chat.id,mutedUntil:new Date(Date.now()+60000)});
        await queue();
        assert.equal(events.length,1);
        await request('users/chat-notifications',browser,'PUT',{chatId:chat.id});
        await queue(async()=>{throw Object.assign(Error(),{statusCode:410});});
        assert.equal(await Subscription.countDocuments(),0);
        await request('security/push',browser,'PUT',entry,204);
        await request('auth/logout',browser,'POST',{});
        assert.equal(await Subscription.countDocuments(),0);
        await queue();
        assert.equal(events.length,1);
        assert.equal(await Subscription.countDocuments(),0);
    } finally {process.env.VAPID_PRIVATE_KEY='';process.env.VAPID_PUBLIC_KEY='';process.env.VAPID_SUBJECT='';}
});

test('two Socket.IO servers share delivery, call signaling, rate limits and session revocation',async t=>{
    const {configureCluster,limiterStore}=require('../src/services/infrastructure');
    const listener = require('node:http').createServer();
    second=new Server(listener);
    await configureCluster(second,true);
    require('../src/sockets').initializeSocket(second);
    listener.listen(0,'127.0.0.1');
    if (!second.httpServer.listening) await once(second.httpServer,'listening');
    const other=await login('bobby');
    const connect=(url,account)=>io(url,{transports:['websocket'],auth:{token:account.accessToken},reconnection:false});
    const caller=connect(app.url,alice);
    const peer=connect('http://127.0.0.1:'+second.httpServer.address().port,other);
    try {
        await Promise.all([wait(caller,'connect'),wait(peer,'connect')]);
        for(let i=0;i<75 && await app.io.of('/').adapter.serverCount()<2;i++) await new Promise(resolve=>setTimeout(resolve,100));
        assert.equal(await app.io.of('/').adapter.serverCount(),2);
        const activity = [];
        for (const event of ['userTyping','userStopTyping']) peer.on(event,()=>activity.push(event));
        await request('security',alice,'PATCH',{hideTyping:true});
        caller.emit('typing',{chatId:chat.id});
        caller.emit('stopTyping',{chatId:chat.id});
        const message=wait(peer,'receiveMessage');
        caller.emit('sendMessage',{chatId:chat.id,...await opaque(chat)});
        assert.equal((await message).message.type,'sealed');
        const receipts = new Set();
        const receive = ({message})=>receipts.add(message._id);
        peer.on('receiveMessage',receive);
        const sent = [];
        const times = [];
        for (let batch=0;batch<8;batch++) await Promise.all(Array.from({length:4},async()=>{
            const start = performance.now();
            const ack = await caller.timeout(8000).emitWithAck('sendMessage',{
                chatId:chat.id,...await opaque(chat),
            });
            assert.ok(ack.message?._id);
            sent.push(ack.message._id);
            times.push(performance.now()-start);
        }));
        for (let i=0;i<100 && receipts.size<sent.length;i++) await new Promise(resolve=>setTimeout(resolve,30));
        peer.off('receiveMessage',receive);
        assert.equal(new Set(sent).size,32);
        assert.deepEqual(new Set(sent),receipts);
        assert.equal(await Message.countDocuments({_id:{$in:sent}}),32);
        t.diagnostic('32 local cross-node sends, four concurrent, p95 ack '+Math.ceil(times.sort((a,b)=>a-b)[30])+' ms');
        assert.deepEqual(activity,[]);
        await request('security',alice,'PATCH',{hideTyping:false});
        const typing = wait(peer,'userTyping');
        caller.emit('typing',{chatId:chat.id});
        assert.equal((await typing).userId,alice.user._id);
        const stopped = wait(peer,'userStopTyping');
        caller.emit('stopTyping',{chatId:chat.id});
        assert.equal((await stopped).userId,alice.user._id);
        assert.deepEqual(activity,['userTyping','userStopTyping']);
        await request('security',bob,'PATCH',{disableCalls:true});
        const denied = wait(caller,'callError');
        caller.emit('callUser',{callId:randomUUID(),recipientId:bob.user._id,offer:{type:'offer'}});
        await denied;
        await request('security',bob,'PATCH',{disableCalls:false});
        const callId=randomUUID();
        const ring=wait(peer,'incomingCall');
        caller.emit('callUser',{callId,recipientId:bob.user._id,offer:{type:'offer'},callType:'audio'});
        assert.equal((await ring).callId,callId);
        const answered=wait(caller,'callAnswered');
        peer.emit('answerCall',{callId,answer:{type:'answer'}});
        assert.equal((await answered).responderId,bob.user._id);
        const restart=wait(peer,'restartOffer');
        caller.emit('restartOffer',{callId,description:{type:'offer'}});
        assert.equal((await restart).senderId,alice.user._id);
        const ended=wait(caller,'callEnded');
        peer.emit('endCall',{callId});
        await ended;
        const mine = (await request('security/calls',alice)).calls[0];
        const theirs = (await request('security/calls',bob)).calls[0];
        assert.equal(mine.result,'answered');
        assert.equal(mine.outgoing,true);
        assert.equal(theirs.outgoing,false);
        assert.equal(mine.chatId,chat.id);
        assert.equal(mine.trace,undefined);
        await request('security/calls/'+theirs._id,alice,'DELETE',null,204);
        assert.equal((await request('security/calls',bob)).calls.length,1);
        await request('security/calls/'+mine._id,alice,'DELETE',null,204);
        assert.equal((await request('security/calls',alice)).calls.length,0);
        const missedId=randomUUID();
        const ringing=wait(peer,'incomingCall');
        caller.emit('callUser',{callId:missedId,recipientId:bob.user._id,offer:{type:'offer'}});
        await ringing;
        const missed=wait(peer,'callEnded');
        caller.emit('endCall',{callId:missedId});
        await missed;
        assert.equal((await request('security/calls',bob)).calls[0].result,'missed');
        const stores=[limiterStore('test',true).store,limiterStore('test',true).store];
        for (const store of stores) store.init({windowMs:60000});
        assert.equal((await stores[0].increment('tester')).totalHits,1);
        assert.equal((await stores[1].increment('tester')).totalHits,2);
        const group = await Chat.create({participants:chat.participants,groupOwner:alice.user._id,isGroup:true,groupName:'Remote'});
        const invite=wait(peer,'incomingCall');
        caller.emit('startGroupCall',{chatId:group.id,callType:'audio'});
        assert.equal((await invite).chatId,group.id);
        const joined=wait(caller,'groupParticipantJoined');
        peer.emit('joinGroupCall',{chatId:group.id});
        assert.equal((await joined).participant._id,bob.user._id);
        const removed=wait(peer,'groupCallEnded');
        await request('chats/'+group.id+'/members/'+bob.user._id,alice,'DELETE');
        assert.equal((await removed).chatId,group.id);
        const entry = (await request('security/calls',bob)).calls[0];
        assert.equal(entry.group,true);
        assert.equal(entry.kind,'audio');
        caller.emit('leaveGroupCall',{chatId:group.id});
        const disconnected=wait(peer,'disconnect');
        await request('auth/logout',other,'POST',{});
        await disconnected;
    } finally {caller.disconnect();peer.disconnect();}
});

test('encrypted database snapshot restores to empty storage, excluding live sessions and expired content',async()=>{
    const {backup,restore}=require('../src/scripts/backup');
    const db=mongoose.connection.db;
    const target=db.client.db('restore_fixture');
    const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'vibely-restore-'));
    const file=path.join(tmp,'test.vibelydb');
    const key=randomBytes(32);
    await Message.create({chatId:chat.id,senderId:bob.user._id,text:'archive evidence'});
    const {store} = require('../src/services/cipherParts');
    const ref = await store(chat._id,'message','a'.repeat(4194305));
    const abandoned = await store(chat._id,'plan','b'.repeat(12001));
    await Message.create({chatId:chat._id,senderId:bob.user._id,type:'sealed',privateEnvelope:{ciphertext:ref}});
    const share = await Message.create({chatId:chat.id,senderId:bob.user._id,type:'location',
        liveUntil:new Date(Date.now()+600000),locationPoint:{latitude:10,longitude:20}});
    await Message.create({chatId:chat.id,senderId:bob.user._id,text:'expired',expiresAt:new Date(0)});
    try {
        await backup(db,file,key);
        const encrypted=await fs.readFile(file);
        assert.equal(encrypted.includes(Buffer.from('alice@example.com')),false);
        await assert.rejects(restore(target,file,randomBytes(32)));
        const damaged = path.join(tmp,'damaged');
        encrypted[Math.floor(encrypted.length/2)] ^= 1;
        await fs.writeFile(damaged,encrypted);
        await assert.rejects(restore(target,damaged,key));
        assert.equal((await target.listCollections().toArray()).length,0);
        await restore(target,file,key);
        assert.equal(await target.collection('cipherparts').countDocuments({ref}),2);
        assert.equal(await target.collection('cipherparts').countDocuments({ref:abandoned}),0);
        assert.equal(await target.collection('messages').countDocuments({text:'expired'}),0);
        assert.equal(await target.collection('messages').countDocuments({text:'archive evidence'}),1);
        assert.equal((await target.collection('messages').findOne({_id:share._id})).locationPoint,undefined);
        const user=await target.collection('users').findOne({username:'alice'});
        assert.deepEqual(user.sessions,[]);
        assert.equal(user.email,'alice@example.com');
        await assert.rejects(restore(target,file,key),/empty/);
    } finally {await fs.rm(tmp,{recursive:true,force:true});}
});

test('device location uses a local IP lookup, identifies private networks and normalizes mapped IPv4',()=>{
    const locate = require('../src/services/deviceLocation');
    assert.deepEqual(locate('::ffff:8.8.8.8',ip=>ip==='8.8.8.8'?{city:'Mountain View',region:'CA',country:'US'}:null),
        {ip:'8.8.8.8',location:'Mountain View, CA, United States'});
    assert.equal(locate('192.168.1.4').location,'Private network');
    assert.equal(locate('::1').location,'Local device');
    assert.equal(locate('untrusted').location,'Location unavailable');
    // Reverse proxy fallback uses rightmost public IP only when req.ip is loopback/private.
    assert.equal(locate.resolveClientIp({ip:'127.0.0.1',headers:{'x-forwarded-for':'1.2.3.4, 8.8.8.8, 10.0.0.2'}}),'8.8.8.8');
    assert.equal(locate.resolveClientIp({ip:'::1',headers:{'x-real-ip':'8.8.8.8'}}),'8.8.8.8');
    assert.equal(locate.resolveClientIp({ip:'49.37.148.92',headers:{'x-forwarded-for':'1.2.3.4'}}),'49.37.148.92');
    assert.equal(locate.resolveClientIp({ip:'127.0.0.1',headers:{}}),'127.0.0.1');
});

test('status visibility, duplicate views, styling and expiry are enforced by the API',async()=>{
    const owner=await User.create({username:'host',name:'Host',email:'host@example.com',password:'test-pass',isVerified:true});
    const account=await login('host');
    await request('status',account,'POST',{text:'x'.repeat(501)},400);
    await request('status',account,'POST',{text:'hello',look:'url(https://example.org/track)'},400);
    await request('status',account,'POST',{text:'hello',sticker:'heart',x:120,y:45},400);
    const appearance = {font:'editorial',alignment:'right',sticker:'heart',x:63,y:42};
    const {status}=await request('status',account,'POST',{text:'hello',background:'url(https://example.org/track)',...appearance},201);
    assert.equal(status.background,'#086954');
    const view='status/'+status._id+'/view';
    await request(view,alice,'PATCH',null,403);
    await User.updateOne({_id:owner._id},{$addToSet:{contacts:alice.user._id}});
    await request(view,alice,'PATCH',null,403);
    await User.updateOne({_id:alice.user._id},{$addToSet:{contacts:owner._id}});
    await Promise.all([request(view,alice,'PATCH'),request(view,alice,'PATCH')]);
    const seen=(await request('status',alice)).statuses.find(g=>g.user._id===owner.id).items[0];
    assert.equal(seen.isViewed,true);
    assert.deepEqual(seen.appearance,appearance);
    assert.deepEqual(seen.viewers,[]);
    assert.equal((await request('status',account)).myStatuses.items[0].viewers.length,1);
    await request('status/'+status._id,alice,'DELETE',null,404);
    await mongoose.models.Status.updateOne({_id:status._id},{expiresAt:new Date(0)});
    await request(view,alice,'PATCH',null,404);
    assert.equal((await request('status',account)).myStatuses,null);
});

test('default handles cover short and non-Latin names, including older signed-in accounts',async()=>{
    const pair=await Promise.all(['Li','李明'].map((name,i)=>User.create({name,email:'private'+i+'@example.org',isVerified:true})));
    for(const user of pair) {
        assert.match(user.username,/^[a-z0-9._]{3,30}$/);
        assert.ok(!user.username.includes('private'));
    }
    await User.updateOne({_id:alice.user._id},{$unset:{username:1}});
    const first=await request('auth/me',alice);
    assert.ok(first.user.username);
    assert.equal((await request('auth/me',alice)).user.username,first.user.username);
});

test('new direct chats require recipient approval across every send path, including mutual contacts',async()=>{
    const person=await User.create({name:'Kiran',username:'kiran',email:'kiran@example.com',password:'test-pass',
        isVerified:true,contacts:[alice.user._id]});
    await User.updateOne({_id:alice.user._id},{$addToSet:{contacts:person._id}});
    const peer=await login('kiran');
    const open=()=>fetch(app.url+'/api/chats/create',{method:'POST',headers:{
        Authorization:'Bearer '+alice.accessToken,'Content-Type':'application/json',
    },body:JSON.stringify({participantId:person.id})}).then(r=>r.json());
    const [first,second]=await Promise.all([open(),open()]);
    const chatId=first.chat._id;
    assert.equal(chatId,second.chat._id);
    assert.equal(first.chat.requestStatus,'pending');
    const path='chats/'+chatId+'/request';
    await request(path,alice,'PATCH',{action:'accept'},403);
    for(const account of [alice,peer]){
        await request('messages/send',account,'POST',{chatId,text:'test'},400);
        await request('messages/location',account,'POST',{chatId,latitude:1,longitude:2,accuracy:3,minutes:0},403);
        await request('security/letters/'+chatId,account,'POST',{},404);
        await request('messages/scheduled',account,'POST',{chatId,text:'test',scheduledFor:new Date(Date.now()+60000)},400);
    }
    const upload=new FormData();
    upload.append('chatId',chatId);
    upload.append('media',new Blob(['test'],{type:'text/plain'}),'test.txt');
    const denied=await fetch(app.url+'/api/messages/send',{method:'POST',body:upload,headers:{Authorization:'Bearer '+alice.accessToken}});
    assert.equal(denied.status,400);
    const source=await Message.create({chatId:chat.id,senderId:alice.user._id,text:'source'});
    await request('messages/'+source.id+'/forward',alice,'POST',{chatId},400);
    assert.equal(await Message.countDocuments({chatId}),0);
    const accepted=await request(path,peer,'PATCH',{action:'accept'});
    assert.equal(accepted.chat.acceptedBy,person.id);
    assert.ok(accepted.chat.acceptedAt);
    const {generateIdentity} = await import('../../client/src/utils/vault.js');
    const {publicKey} = await generateIdentity(peer.user._id,'local fixture passphrase');
    await request('security/key',peer,'POST',{publicKey});
    const thread = await Chat.findById(chatId);
    const {message}=await request('security/letters/'+chatId,alice,'POST',await opaque(thread),201);
    await Promise.all([alice,peer].map(user=>request('messages/'+message._id+'/react',user,'POST',{emoji:'❤️'})));
    assert.equal((await Message.findById(message._id)).reactions.length,2);
    await request('messages/'+message._id+'/react',alice,'POST',{emoji:'❤️'});
    assert.equal((await Message.findById(message._id)).reactions.length,1);
    await request('messages/'+message._id+'/react',alice,'POST',{emoji:'invalid'},400);
    await request('messages/'+message._id+'/pin',peer,'POST',{});
    const infoPath = 'messages/'+message._id+'/info';
    await request(infoPath,peer,'GET',null,403);
    const {confirmDelivery} = require('../src/services/messageDelivery');
    await confirmDelivery(app.io,person.id,chatId,[message._id]);
    const firstDelivery = (await request(infoPath,alice)).messageInfo.deliveryTimes[person.id];
    assert.ok(Date.parse(firstDelivery));
    await confirmDelivery(app.io,person.id,chatId,[message._id]);
    await request('messages/seen',peer,'PATCH',{chatId,through:message._id});
    const info=(await request('messages/'+message._id+'/info',alice)).messageInfo;
    assert.equal(info.pinnedBy._id,person.id);
    assert.equal(info.deliveryTimes[person.id], firstDelivery);
    assert.ok(Date.parse(firstDelivery) <= Date.parse(info.readBy[0].seenAt));
    assert.ok(info.readBy[0].seenAt);
    await request('chats/'+chatId+'/history',bob,'DELETE',null,404);
    await request('chats/'+chatId+'/history',alice,'DELETE');
    assert.equal((await request('messages/'+chatId,alice)).messages.length,0);
    assert.equal((await request('messages/pins/'+chatId,alice)).pinnedMessages.length,0);
    assert.equal((await request('chats',alice)).chats.find(row=>row._id===chatId).lastMessage,null);
    assert.equal((await request('messages/'+chatId,peer)).messages.length,1);
    await request('security/letters/'+chatId,peer,'POST',await opaque(thread),201);
    assert.equal((await request('messages/'+chatId,alice)).messages.length,1);
});

test('thread calls are paged by owner and chat, and clearing a chat keeps personal call history', async () => {
    const group = await Chat.create({isGroup:true,groupName:'Studio',groupOwner:alice.user._id,
        participants:[alice.user._id,bob.user._id]});
    const History = mongoose.models.CallHistory;
    const record = (owner,chatId) => ({owner,chatId,trace:randomUUID(),kind:'audio',startedAt:new Date(),endedAt:new Date()});
    await History.insertMany([
        ...Array.from({length:41},()=>record(alice.user._id,group.id)),
        record(alice.user._id,chat.id),record(bob.user._id,group.id),
    ]);
    const path = 'security/calls?chatId='+group.id;
    const summaries = async () => (await request('security/calls?latest=1',alice)).calls.filter(c=>c.chatId===group.id);
    const page = await request(path,alice);
    assert.deepEqual(await summaries(), [page.calls[0]]);
    await request(path+'&latest=1',alice,'GET',null,400);
    assert.equal(page.calls.length,40);
    assert.ok(page.calls.every(c=>c.chatId===group.id && c.result==='missed'));
    const older = await request(path+'&before='+page.next,alice);
    assert.equal(older.calls.length,1);
    assert.equal(older.next,null);
    await request('security/calls?chatId=invalid',alice,'GET',null,400);
    await request('chats/'+group.id+'/history',alice,'DELETE');
    assert.deepEqual(await summaries(), []);
    assert.equal((await request(path,alice)).calls.length,0);
    assert.equal((await request(path,bob)).calls.length,1);
    assert.ok((await request('security/calls',alice)).calls.some(c=>c.chatId===group.id));
    const fresh = await History.create(record(alice.user._id,group.id));
    assert.deepEqual((await request(path,alice)).calls.map(c=>c._id),[fresh.id]);
    assert.deepEqual((await summaries()).map(c=>c._id),[fresh.id]);
});
test('location access, fixed pins, live updates and revocation stay inside the original chat', async () => {
    const group = await Chat.create({isGroup:true,groupName:'Walk',groupOwner:alice.user._id,
        participants:[alice.user._id,bob.user._id]});
    const point = { latitude:28.5945, longitude:77.22, accuracy:12 };
    const send = async minutes => request('messages/location',alice,'POST',
        {chatId:group.id,envelope:await opaque(await Chat.findById(group.id)),minutes},201);
    await request('messages/location',alice,'POST',{chatId:group.id,minutes:0,...point},400);
    await request('messages/location',alice,'POST',{chatId:group.id,minutes:11,envelope:await opaque(group)},400);
    const fixed = (await send(0)).message;
    const path = id => 'messages/'+id+'/location';
    assert.equal(fixed.locationPoint,undefined);
    assert.ok((await request(path(fixed._id),bob)).envelope.ciphertext);
    await request(path(fixed._id),alice,'PATCH',point,400);
    await request('messages/'+fixed._id+'/forward',bob,'POST',{chatId:chat.id},400);
    const {message} = await send(10);
    const location = path(message._id);
    assert.equal(message.locationPoint,undefined);
    assert.equal(message.type,'location');
    assert.ok(Math.abs(Date.parse(message.liveUntil)-Date.now()-600000)<5000);
    await request(location,bob,'PATCH',point,403);
    await request(location,bob,'DELETE',null,404);
    const update = await opaque(group);
    await request(location,alice,'PATCH',{envelope:update});
    const current=await request(location,bob);
    assert.deepEqual(current.envelope,update);
    assert.equal(current.longitude,undefined);
    assert.equal(current.audience,undefined);
    const history=await request('messages/'+group.id,bob);
    assert.equal(JSON.stringify(history).includes('latitude'),false);
    await Chat.updateOne({_id:group.id},{$pull:{participants:bob.user._id}});
    await request(location,bob,'GET',null,403);
    await Chat.updateOne({_id:group.id},{$push:{participants:bob.user._id}});
    await request(location,alice,'DELETE');
    assert.deepEqual(await request(location,bob),{ended:true});
    await request(location,alice,'PATCH',point,410);
    assert.equal((await Message.findById(message._id).select('+locationPoint')).locationPoint,undefined);

    // Joining the group after a point was shared must not expose that point.
    const newcomer = await User.create({name:'Walker',username:'walker',email:'walker@example.com',
        password:'test-pass',isVerified:true});
    const joined = await login('walker');
    await Chat.updateOne({_id:group.id},{$push:{participants:newcomer._id}});
    await request(path(fixed._id),joined,'GET',null,403);
    await Chat.updateOne({_id:group.id},{$pull:{participants:newcomer._id},$set:{'groupSettings.adminOnlyMessages':true}});
    await request('messages/location',bob,'POST',{...point,chatId:group.id,minutes:10},403);

    for (const minutes of [30,60,480,720]) {
        const live = (await send(minutes)).message;
        assert.ok(Math.abs(Date.parse(live.liveUntil)-Date.now()-minutes*60000)<5000);
        await Message.updateOne({_id:live._id},{$set:{liveUntil:new Date(0)}});
        assert.deepEqual(await request(path(live._id),bob),{ended:true});
        await request(path(live._id),alice,'PATCH',point,410);
    }
    const expired = (await send(1440)).message;
    await Message.updateOne({_id:expired._id},{$set:{'locationPoint.validUntil':new Date(0)}});
    assert.deepEqual(await request(path(expired._id),bob),{ended:true});
    await request(path(expired._id),alice,'PATCH',point,410);
    await request('chats/'+group.id+'/history',bob,'DELETE');
    await request(path(fixed._id),bob,'GET',null,404);
    await request('messages/'+fixed._id+'?type=everyone',alice,'DELETE');
    assert.equal((await Message.findById(fixed._id).select('+locationPoint')).locationPoint,undefined);
});
test('scheduled media protects its name, bytes and caption through delivery', async () => {
    const {dispatchDueScheduledMessages} = require('../src/services/cronService');
    const {seal,unseal,unpack} = await import('../../client/src/utils/vault.js');
    const thread = await Chat.create({participants:[alice.user._id,bob.user._id]});
    const {members} = await request('security/keys/'+thread.id,alice);
    for (const [type,name] of [['image/png','photo.png'],['video/mp4','video.mp4'],['audio/mpeg','song.mp3']]) {
        const payload = await seal(signingKey,thread.id,members,'Scheduled '+name,new File([name],name,{type}));
        const {scheduledMessage} = await request('security/letters/'+thread.id,alice,'POST',
            {...payload,scheduledFor:new Date(Date.now()+3600000)},201);
        assert.equal(scheduledMessage.type,'sealed');
        assert.equal(JSON.stringify(scheduledMessage).includes(name),false);
        await mongoose.models.ScheduledMessage.updateOne({_id:scheduledMessage._id},{$set:{scheduledFor:new Date(0)}});
        await dispatchDueScheduledMessages(app.io);
        const row = await Message.findOne({clientMessageId:payload.clientMessageId});
        assert.equal(row.type,'sealed');
        assert.equal(row.text,'');
        const envelope = await request('security/letters/'+row.id,bob);
        const body = await unseal(readingKey,envelope,{chatId:thread.id,senderId:alice.user._id,clientMessageId:payload.clientMessageId});
        assert.equal(body.text,'Scheduled '+name);
        assert.equal(body.file.name,name);
        assert.equal(body.file.mime,type);
        assert.equal(Buffer.from(unpack(body.file.bytes)).toString(),name);
    }
});

test('25 MiB encrypted attachment survives upload, storage and verified download', async () => {
    const {seal,unseal,unpack,MAX_FILE_BYTES} = await import('../../client/src/utils/vault.js');
    assert.equal(MAX_FILE_BYTES,25 * 1024 ** 2);
    const thread = await Chat.create({participants:[alice.user._id,bob.user._id]});
    const {members} = await request('security/keys/'+thread.id,alice);
    await assert.rejects(seal(signingKey,thread.id,members,'',{size:MAX_FILE_BYTES+1}), /25 MB/);
    const bytes = randomBytes(MAX_FILE_BYTES);
    const payload = await seal(signingKey,thread.id,members,'',new File([bytes],'exact.bin'));
    const {message} = await request('security/letters/'+thread.id,alice,'POST',payload,201);
    const row = await Message.findById(message._id).select('+privateEnvelope');
    assert.match(row.privateEnvelope.ciphertext,/^message:/);
    const envelope = await request('security/letters/'+message._id,bob);
    const body = await unseal(readingKey,envelope,message);
    assert.ok(bytes.equals(unpack(body.file.bytes)));
    await request('messages/'+message._id+'?type=everyone',alice,'DELETE');
    const Part = mongoose.model('CipherPart');
    await Part.updateMany({chatId:thread.id},{$set:{checkedAt:new Date(0)}});
    await require('../src/services/cipherParts').collect();
    assert.equal(await Part.countDocuments({chatId:thread.id}),0);
});

test('11,000 includes the owner and large plan fields are stored outside group history', async () => {
    const {validEnvelope,MAX_MEMBERS} = require('../src/services/encryptedContent');
    assert.equal(MAX_MEMBERS,11000);
    const members = Array.from({length:11000},()=>({id:new mongoose.Types.ObjectId().toString(),keyId:randomBytes(32).toString('hex')}));
    const value = {clientMessageId:randomUUID(),ciphertext:randomBytes(3000000).toString('base64'),
        recipients:members.map(m=>[m.id,m.keyId])};
    assert.equal(validEnvelope(value,members),true);
    const extra = {id:alice.user._id,keyId:'x'};
    assert.equal(validEnvelope({...value,recipients:[...value.recipients,[extra.id,extra.keyId]]},[...members,extra]),false);
    await request('chats/group',alice,'POST',{name:'Too many',participants:members.map(m=>m.id)},409);
    const group = await Chat.create({isGroup:true, groupName:'At capacity',groupOwner:alice.user._id,
        participants:[alice.user._id,...members.slice(1).map(m=>m.id)]});
    await request('chats/group/add',alice,'PUT',{chatId:group.id,userId:bob.user._id},409);
    const small = await Chat.create({isGroup:true,groupName:'Encoded',groupOwner:alice.user._id,
        participants:[alice.user._id,bob.user._id],plansEnabled:true});
    const path = 'planning/'+small.id;
    const title = 'vibely-plan-v1:'+JSON.stringify({...await opaque(small),ciphertext:value.ciphertext,sender:alice.user._id});
    const {decisions} = await request(path,alice,'POST',{action:'decide',title});
    assert.match(decisions[0].title,/^plan:/);
    const field = await request(path+'/fields/'+decisions[0].title.slice(5),bob);
    assert.equal(field.value===title,true);
});
test('32 group seats including host, renewable lease and a concurrent final seat',async()=>{
    const {generateAccessToken} = require('../src/services/tokenService');
    const Call = require('../src/models/Call');
    const users = Array.from({length:33},(_,i)=>({
        _id:new mongoose.Types.ObjectId(),name:'Guest '+i,username:'guest'+i,
        email:'guest'+i+'@example.com',sessions:[{_id:new mongoose.Types.ObjectId()}],hidePresence:true,
        blockedUsers:[],
    }));
    await User.collection.insertMany(users);
    const ids = users.map(u=>String(u._id));
    const group = await Chat.create({participants:ids,groupOwner:ids[0],isGroup:true,groupName:'32 seats'});
    const clients = users.map((u,i)=>io(app.url,{transports:['websocket'],reconnection:false,autoConnect:false,
        auth:{token:generateAccessToken(ids[i],String(u.sessions[0]._id))}}));
    const payload = {chatId:group.id,callType:'video'};
    const roomId = 'group:'+group.id;
    try {
        await Promise.all(clients.map(s=>{const ready=wait(s,'connect'); s.connect(); return ready;}));
        const start = wait(clients[0],'groupCallJoined');
        clients[0].emit('startGroupCall',payload);
        const host = await start;
        assert.equal(host.hostId,ids[0]);
        const join = async s=>{
            const success = wait(s,'groupCallJoined');
            s.emit('joinGroupCall',payload);
            return success;
        };
        await Promise.all(clients.slice(1,31).map(join));
        const race = await Promise.all(clients.slice(31).map(s=>new Promise((resolve,reject)=>{
            const timer = setTimeout(()=>reject(Error('No admission decision')),6000);
            s.once('callError',()=>{clearTimeout(timer); resolve(false);});
            s.once('groupCallJoined',()=>{clearTimeout(timer); resolve(true);});
            s.emit('joinGroupCall',payload);
        })));
        assert.equal(race.filter(Boolean).length,1);
        const full = await Call.findById(roomId);
        assert.equal(full.peers.length,32);
        assert.equal(new Set(full.peers.map(p=>p.id)).size,32);
        const waiting = clients[31+race.indexOf(false)];
        const denied = wait(waiting,'callError');
        waiting.emit('joinGroupCall',payload);
        assert.match((await denied).error,/32 participants/);
        await Call.updateOne({_id:roomId},{$set:{expiresAt:new Date(Date.now()+10000)}});
        await require('../src/sockets/callHandler').renew(app.io);
        assert.ok((await Call.findById(roomId)).expiresAt.getTime() > Date.now()+60000);
        const left = wait(clients[0],'groupParticipantLeft');
        clients[1].emit('leaveGroupCall',payload);
        await left;
        assert.equal((await join(waiting)).participants.length,32);
        const ended = wait(waiting,'groupCallEnded');
        clients[0].emit('leaveGroupCall',payload);
        await ended;
        assert.equal(await Call.findById(roomId),null);
    } finally {clients.forEach(s=>s.disconnect());}
});
test('encrypted group admission scopes tokens and routes only current host envelopes',async t=>{
    const {TokenVerifier} = require('livekit-server-sdk');
    const {seal,unseal} = await import('../../client/src/utils/vault.js');
    const media = require('../src/services/mediaRoom');
    t.mock.method(media,'remove',async()=>{});
    const group = await Chat.create({participants:[alice.user._id,bob.user._id],
        groupOwner:alice.user._id,isGroup:true,groupName:'Encrypted room'});
    const connect = account=>io(app.url,{transports:['websocket'],reconnection:false,
        auth:{token:account.accessToken},autoConnect:false});
    const host = connect(alice), guest = connect(bob);
    const key = randomUUID(), secret = randomBytes(32).toString('hex');
    Object.assign(process.env,{LIVEKIT_URL:'wss://video.example.com',LIVEKIT_API_KEY:key,LIVEKIT_API_SECRET:secret});
    const payload = {chatId:group.id,callType:'audio'};
    try {
        const ready = Promise.all([wait(host,'connect'),wait(guest,'connect')]);
        host.connect();
        guest.connect();
        await ready;
        const invited = wait(guest,'incomingCall');
        const initial = wait(host,'callRoster');
        host.emit('startGroupCall',payload);
        assert.equal((await invited).server,undefined);
        assert.equal((await initial).members.length,1);
        const welcomed = wait(guest,'groupCallJoined');
        const changed = wait(guest,'callRoster');
        guest.emit('joinGroupCall',payload);
        const {server,room} = await welcomed;
        const claims = await new TokenVerifier(key,secret).verify(server.token);
        assert.equal(claims.sub,bob.user._id);
        assert.equal(claims.video.room,room);
        assert.equal(claims.video.canPublishData,false);
        assert.equal(claims.video.roomAdmin,undefined);
        assert.ok(claims.exp-Math.floor(Date.now()/1000)<=120);
        const {revision,members} = await changed;
        assert.equal(members.length,2);
        const context = 'call:'+room+':'+revision;
        const material = randomBytes(32).toString('base64');
        const envelope = await seal(signingKey,context,members,material);
        const message = {...payload,room,revision,envelope};
        const received = wait(guest,'callKey');
        const unexpected = [];
        host.on('callKey',data=>unexpected.push(data));
        guest.emit('callKey',message);
        host.emit('callKey',{...message,revision:revision-1});
        host.emit('callKey',message);
        const delivered = await received;
        assert.equal(delivered.revision,revision);
        const author = members.find(m=>m.id===alice.user._id);
        const opened = await unseal(readingKey,{...delivered.envelope,chatId:context,author},
            {chatId:context,clientMessageId:envelope.clientMessageId,senderId:alice.user._id});
        assert.equal(opened.text,material);
        const next = wait(host,'callRoster');
        guest.emit('leaveGroupCall',payload);
        const remaining = await next;
        assert.ok(remaining.revision>revision);
        assert.deepEqual(remaining.members.map(m=>m.id),[alice.user._id]);
        assert.deepEqual(unexpected,[]);
        const done = wait(host,'groupCallEnded');
        host.emit('leaveGroupCall',payload);
        await done;
    } finally {
        host.disconnect();
        guest.disconnect();
        Object.assign(process.env,{LIVEKIT_URL:'',LIVEKIT_API_KEY:'',LIVEKIT_API_SECRET:''});
    }
});
test('LiveKit Cloud requires relay for all calls and grants one-to-one access only to the answering device', async t=>{
    const {TokenVerifier} = require('livekit-server-sdk');
    const {seal} = await import('../../client/src/utils/vault.js');
    const media = require('../src/services/mediaRoom');
    const remove = t.mock.method(media,'remove',async()=>{});
    const key=randomUUID(), secret=randomBytes(32).toString('hex');
    const settings={LIVEKIT_MANAGED_TURN:'1',LIVEKIT_URL:'wss://test.livekit.cloud',LIVEKIT_API_KEY:key,LIVEKIT_API_SECRET:secret};
    const old=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]]));
    const clients=[alice,bob,bob].map(account=>io(app.url,{transports:['websocket'],reconnection:false,
        auth:{token:account.accessToken},autoConnect:false}));
    const [host,guest,other]=clients;
    try {
        Object.assign(process.env,{...settings,LIVEKIT_URL:'wss://test.livekit.cloud.example.org'});
        assert.throws(media.configured,/Managed TURN/);
        Object.assign(process.env,settings);
        const policy=await request('security/ice',alice);
        assert.deepEqual(policy,{managedTurn:true,groupServer:true,directServer:true,iceServers:[],iceTransportPolicy:'relay'});
        const security=await request('security',bob);
        assert.equal(security.forcedRelay,true);
        assert.equal(security.relayAvailable,true);
        const ready=Promise.all(clients.map(s=>wait(s,'connect')));
        clients.forEach(s=>s.connect());
        await ready;
        const callId=randomUUID(), dial={callId,recipientId:bob.user._id,callType:'video'};
        const denied=wait(host,'callError');
        host.emit('callUser',{...dial,offer:{type:'offer'}});
        await denied;
        const unexpected=[];
        for (const event of ['directRoomJoined','callKey','callModeChanged']) other.on(event,()=>unexpected.push(event));
        guest.on('iceCandidate',()=>unexpected.push('iceCandidate'));
        const incoming=wait(guest,'incomingCall');
        host.emit('callUser',{...dial,managed:true});
        const invitation=await incoming;
        assert.equal(invitation.managed,true);
        assert.equal(invitation.offer,undefined);
        assert.equal(invitation.server,undefined);
        const joined=Promise.all([wait(host,'directRoomJoined'),wait(guest,'directRoomJoined'),wait(other,'callEnded')]);
        guest.emit('answerCall',{callId,managed:true});
        const [a,b]=await joined;
        assert.equal(a.room,b.room);
        assert.equal(a.members.length,2);
        for (const [entry,account] of [[a,alice],[b,bob]]) {
            const claims=await new TokenVerifier(key,secret).verify(entry.server.token);
            assert.equal(claims.sub,account.user._id);
            assert.equal(claims.video.room,entry.room);
            assert.equal(claims.video.roomAdmin,undefined);
        }
        const {room,chatId,revision,members}=a;
        const envelope=await seal(signingKey,'call:'+room+':'+revision,members,randomBytes(32).toString('base64'));
        const delivered=wait(guest,'callKey');
        host.emit('iceCandidate',{callId,candidate:{candidate:'unused'}});
        host.emit('callKey',{room,chatId,revision,callId,envelope});
        assert.equal((await delivered).callId,callId);
        const mode=(client,action,id)=>client.emit('switchCallMode',{callId,action,id});
        const both=()=>Promise.all([wait(host,'callModeChanged'),wait(guest,'callModeChanged')]);
        const audio=both();
        mode(guest,'audio');
        assert.deepEqual((await audio).map(x=>x.stage),['audio','audio']);
        const requestVideo=both();
        mode(host,'request');
        const [waiting,incomingVideo]=await requestVideo;
        assert.equal(waiting.stage,'waiting');
        assert.equal(incomingVideo.stage,'incoming');
        const id=waiting.id;
        const cancelled=both();
        mode(host,'accept',id);
        mode(other,'accept',id);
        mode(host,'cancel',id);
        assert.deepEqual((await cancelled).map(x=>x.stage),['cancel','cancel']);
        const retry=both();
        mode(host,'request');
        const [next]=await retry;
        assert.notEqual(next.id,id);
        const approved=both();
        mode(guest,'accept',id);
        mode(guest,'accept',next.id);
        assert.deepEqual((await approved).map(x=>x.stage),['preparing','preparing']);
        const video=both();
        mode(host,'ready',next.id);
        mode(guest,'ready',next.id);
        assert.deepEqual((await video).map(x=>x.stage),['video','video']);
        const done=wait(host,'callEnded');
        guest.emit('endCall',{callId});
        await done;
        assert.equal(remove.mock.callCount(),1);
        const entry=await mongoose.models.CallHistory.findOne({chatId,owner:alice.user._id}).sort({_id:-1});
        assert.equal(entry.group,false);
        assert.ok(entry.joinedAt && entry.endedAt);
        assert.deepEqual(unexpected,[]);
    } finally {
        clients.forEach(s=>s.disconnect());
        Object.assign(process.env,old);
    }
});

test('expanding a managed call keeps the same room and restricts the new key to admitted devices',async t=>{
    const media=require('../src/services/mediaRoom');
    t.mock.method(media,'remove',async()=>{});
    const {generateIdentity,seal}=await import('../../client/src/utils/vault.js');
    await User.create({username:'guestvideo',name:'Guest',email:'guestvideo@example.com',password:'test-pass',isVerified:true});
    const third=await login('guestvideo');
    const userId=third.user._id;
    const key=await generateIdentity(userId,'guest recovery phrase for testing');
    await request('security/key',third,'POST',{publicKey:key.publicKey});
    await Chat.create({participants:[alice.user._id,userId],requestStatus:'accepted'});
    const settings={LIVEKIT_URL:'wss://test.livekit.cloud',LIVEKIT_API_KEY:randomUUID(),LIVEKIT_API_SECRET:randomBytes(32).toString('hex')};
    const old=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]]));
    const clients=[alice,bob,third,bob].map(account=>io(app.url,{transports:['websocket'],reconnection:false,
        auth:{token:account.accessToken},autoConnect:false}));
    const [host,peer,guest,other]=clients;
    try {
        Object.assign(process.env,settings);
        const ready=Promise.all(clients.map(s=>wait(s,'connect')));
        clients.forEach(s=>s.connect());
        await ready;
        const callId=randomUUID();
        const incoming=wait(peer,'incomingCall');
        host.emit('callUser',{callId,recipientId:bob.user._id,callType:'video',managed:true});
        await incoming;
        const joined=wait(host,'directRoomJoined');
        peer.emit('answerCall',{callId,managed:true});
        const original=await joined;
        assert.equal(await other.timeout(3000).emitWithAck('inviteToCall',{callId,userId}),false);
        const invitation=wait(guest,'incomingCall');
        const expanded=wait(peer,'callExpanded');
        assert.equal(await host.timeout(3000).emitWithAck('inviteToCall',{callId,userId}),true);
        const {chatId,room}=await expanded;
        assert.equal(room,original.room);
        assert.notEqual(chatId,original.chatId);
        assert.equal((await invitation).chatId,chatId);
        const rejected=wait(other,'callError');
        other.emit('joinGroupCall',{chatId});
        await rejected;
        const roster=wait(host,'callRoster');
        const welcome=wait(guest,'groupCallJoined');
        guest.emit('joinGroupCall',{chatId});
        assert.equal((await welcome).room,room);
        const {revision,members}=await roster;
        assert.equal(members.length,3);
        assert.ok(revision>original.revision);
        const envelope=await seal(signingKey,'call:'+room+':'+revision,members,randomBytes(32).toString('base64'));
        const delivered=Promise.all([wait(peer,'callKey'),wait(guest,'callKey')]);
        host.emit('callKey',{room,chatId,revision,envelope});
        for (const message of await delivered) assert.equal(message.revision,revision);
        const done=wait(guest,'groupCallEnded');
        host.emit('leaveGroupCall',{chatId});
        await done;
        assert.equal(await mongoose.models.CallHistory.exists({chatId:original.chatId,owner:userId}),null);
    } finally {
        clients.forEach(s=>s.disconnect());
        Object.assign(process.env,old);
    }
});

test('wallpapers belong to the authenticated owner, validate edits and reject stale writes',async()=>{
    // Both fixture accounts share the same local IP with all preceding integration tests.
    await require('../src/middleware/rateLimiter').apiLimiter.resetKey('127.0.0.1');
    const {defaults,collections,palettes}=await import('../../client/src/wallpapers/catalog.js');
    const endpoint='users/wallpapers';
    const url=app.url+'/api/'+endpoint;
    const token=account=>({Authorization:'Bearer '+account.accessToken});
    const put=async (settings,status=200,photo)=>{
        const body=new FormData();
        body.append('settings',JSON.stringify({version:1,revision:0,changes:{},...settings}));
        if (photo) body.append(photo.id,new Blob([photo.data],{type:'image/jpeg'}),'lake.jpg');
        const res=await fetch(url,{method:'PUT',headers:token(alice),body});
        assert.equal(res.status,status);
        return res.json().catch(()=>({}));
    };
    const base=defaults('light');
    assert.equal((await fetch(url)).status,401);
    const malformed=[
        {type:'script'},{density:'tight'},{collectionId:'unknown'},{scale:181},{intensity:-1},
        {paletteId:'custom',background:'url(example)',pattern:'#002211'},{paletteId:'unknown'},
    ];
    for (const patch of malformed) await put({changes:{light:{...base,...patch}}},400);
    await put({chatId:new mongoose.Types.ObjectId().toString(),changes:{light:base}},403);
    const favorites=palettes.map((palette,i)=>({...base,collectionId:collections[i%collections.length].id,paletteId:palette.id}));
    const first=await put({changes:{light:base,dark:defaults('dark')},favorites});
    assert.deepEqual(first.favorites,favorites);
    await put({changes:{light:null}},409);
    const room=await Chat.create({participants:[alice.user._id,bob.user._id],isGroup:true,groupName:'Wallpaper study'});
    const chatId=String(room._id);
    const changed=await put({revision:1,chatId,changes:{dark:favorites[3]}});
    assert.deepEqual(changed.chats[chatId].dark,favorites[3]);
    assert.deepEqual(changed.global,first.global);
    assert.equal((await request(endpoint,bob)).revision,0);
    assert.deepEqual(await request(endpoint,alice),changed);
    const id=randomUUID();
    const options={revision:2,changes:{light:{type:'image',imageId:id,x:50,y:80,zoom:150,dimming:35,blur:2}}};
    await put(options,400,{id,data:'<svg onload="alert(1)"/>'});
    const sharp=require('sharp');
    const jpeg=(width,height)=>sharp({create:{width,height,channels:3,background:'#205060'}}).jpeg().toBuffer();
    await put(options,400,{id,data:await jpeg(2,2)});
    await put(options,200,{id,data:await jpeg(300,200)});
    await put({revision:3,changes:{light:{...options.changes.light,zoom:170}}});
    const get=account=>fetch(url+'/photo/'+id,{headers:token(account)});
    assert.equal((await get(bob)).status,404);
    const photo=await get(alice);
    assert.equal(photo.status,200);
    assert.equal(photo.headers.get('content-type'),'image/webp');
    assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).width,300);
    await put({revision:4,changes:{light:null},favorites:[options.changes.light]});
    assert.equal((await get(alice)).status,200);
    await put({revision:5,changes:{},favorites:[]});
    assert.equal((await get(alice)).status,404);
    const result=await put({revision:6,chatId,changes:{dark:null}});
    assert.deepEqual(result.chats,{});
    assert.deepEqual(result.global,{dark:defaults('dark')});
});
