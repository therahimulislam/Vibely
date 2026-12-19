// One isolated browser frame per participant. No real camera, mic or account data.
import {io} from 'socket.io-client';
import {readPrivateKey} from 'openpgp';
import {createKeyPair,keyFingerprint,pack} from '../../src/utils/vault';
import {groupMedia} from '../../src/utils/groupMedia';
import useCallStore from '../../src/store/useCallStore';
import useAuthStore from '../../src/store/useAuthStore';
import usePrivacy from '../../src/store/usePrivacy';

const state = useCallStore.getState;
let socket, room, failure, context, target, video, meter, timer, player;
let transport='auto', rosterRevision=0, keyRevision=0;
// Simulate a network where only the selected kind of TURN server is reachable.
// Never inject our own ICE credentials or change the application's relay policy.
function limitServers(config) {
    if (transport==='auto' || !config?.iceServers?.length) return config;
    const servers=config.iceServers.map(server=>({...server,urls:[server.urls].flat().filter(url=>
        transport==='tls' ? url.startsWith('turns:') : url.startsWith('turn:')&&!url.includes('transport=tcp')
    )})).filter(server=>server.urls.length);
    if (!servers.length) throw Error('Requested TURN transport unavailable');
    return {...config,iceServers:servers};
}
const connections = [];
const NativePC = window.RTCPeerConnection;
window.RTCPeerConnection = class extends NativePC {
    constructor(config,...args) {
        super(limitServers(config),...args);
        connections.push(this);
    }
    setConfiguration(config) { super.setConfiguration(limitServers(config)); }
};

export async function enroll(uid) {
    const {publicKey,privateKey} = await createKeyPair();
    const keyId = await keyFingerprint(publicKey);
    const key = await readPrivateKey({binaryKey:privateKey});
    useAuthStore.setState({user:{_id:uid}});
    usePrivacy.getState().unlock({uid,keyId,key});
    return {publicKey:pack(publicKey),keyId};
}

function sources(index) {
    const canvas = document.createElement('canvas');
    canvas.width=160;
    canvas.height=90;
    const brush=canvas.getContext('2d');
    let frame=0;
    const draw=()=>{
        brush.fillStyle='hsl('+index*11+' 60% 42%)';
        brush.fillRect(0,0,160,90);
        brush.fillStyle='white';
        brush.fillText('Vibely '+index+' / '+(++frame),12,40);
        brush.fillRect((frame*5)%160,65,6,8);
    };
    draw();
    timer=setInterval(draw,150);
    const stream=canvas.captureStream(8);
    context=new AudioContext({sampleRate:48000});
    const tone=context.createOscillator();
    const volume=context.createGain();
    volume.gain.value=.15;
    tone.frequency.value=400+index*35;
    const sink=context.createMediaStreamDestination();
    tone.connect(volume).connect(sink);
    tone.start();
    stream.addTrack(sink.stream.getAudioTracks()[0]);
    return stream;
}

export async function connect({uid,index,url,token,config,watch,route}) {
    transport=route;
    target=watch;
    const localStream=sources(index);
    await context.resume();
    const fail=message=>{failure=message;};
    socket=io(url,{transports:['websocket'],auth:{token},reconnection:false,autoConnect:false});
    socket.on('callError',data=>fail(data.error));
    socket.on('disconnect',()=>fail('Lost signaling'));
    socket.on('groupCallJoined',data=>{
        if (!data.server) return fail('Expected a forwarding server');
        useCallStore.setState({localStream,groupRoom:data.room,securing:true});
        state().syncRemoteParticipants(data.participants.filter(p=>p._id!==uid));
        room=groupMedia(data,socket,config,fail);
        room.visible([target]);
    });
    socket.on('groupParticipantJoined',({participant})=>{
        state().upsertRemoteParticipant(participant);
        room?.visible([target]);
    });
    socket.on('callRoster',data=>{ rosterRevision=data.revision; room?.roster(data); });
    socket.on('callKey',data=>{ keyRevision=data.revision; room?.accept(data); });
    socket.on('groupParticipantLeft',({userId})=>state().removeRemoteParticipant(userId));
    return new Promise((resolve,reject)=>{
        socket.once('connect',()=>resolve(true));
        socket.once('connect_error',e=>reject(Error('Signaling unavailable '+(e.data?.code||e.message))));
        socket.connect();
    });
}

export function join(chatId,host) {
    socket.emit(host?'startGroupCall':'joinGroupCall',{chatId,callType:'video'});
}

export function status() {
    const peers=Object.values(state().remoteParticipants);
    const stream=state().remoteParticipants[target]?.stream;
    const audioCount=peers.filter(p=>p.stream?.getAudioTracks().some(t=>t.readyState==='live')).length;
    const audio=stream?.getAudioTracks()[0], picture=stream?.getVideoTracks()[0];
    if (audio && player?.srcObject?.getAudioTracks()[0]!==audio) {
        player?.pause();
        meter?.disconnect();
        // Chromium needs a playing element to pull remote WebRTC audio.
        player=new Audio();
        player.muted=true;
        player.srcObject=new MediaStream([audio]);
        player.play().catch(()=>{failure='Audio playback blocked';});
        meter=context.createAnalyser();
        const silent=context.createGain();
        silent.gain.value=0;
        context.createMediaStreamSource(player.srcObject).connect(meter).connect(silent).connect(context.destination);
    }
    if (picture && video?.srcObject?.getVideoTracks()[0]!==picture) {
        video?.remove();
        video=document.createElement('video');
        video.muted=true;
        video.playsInline=true;
        video.srcObject=new MediaStream([picture]);
        document.body.append(video);
        video.play().catch(()=>{failure='Video playback blocked';});
    }
    const samples=new Float32Array(2048);
    meter?.getFloatTimeDomainData(samples);
    return {failure,rosterRevision,keyRevision,ice:connections.map(pc=>pc.iceConnectionState),ready:!!room&&!state().securing,peers:peers.length,audioCount,
        sound:samples.some(x=>Math.abs(x)>.005),frames:video?.getVideoPlaybackQuality().totalVideoFrames||0};
}

export async function stats() {
    let received=0,lost=0;
    const routes=[];
    for (const pc of connections) {
        if (pc.connectionState!=='connected') continue;
        const report=await pc.getStats();
        for (const item of report.values()) {
            if (item.type==='transport' && item.selectedCandidatePairId) {
                const pair=report.get(item.selectedCandidatePairId);
                const local=report.get(pair.localCandidateId);
                const {iceTransportPolicy}=pc.getConfiguration();
                routes.push({candidate:local.candidateType,relay:local.relayProtocol,
                    scheme:local.url?.split(':')[0],policy:iceTransportPolicy});
            }
            if (item.type==='inbound-rtp') {
                received+=item.packetsReceived || 0;
                lost+=Math.max(0,item.packetsLost || 0);
            }
        }
    }
    return {received,lost,routes};
}

export function close(chatId) {
    socket?.emit('leaveGroupCall',{chatId});
    clearInterval(timer);
    room?.close();
    state().endCall();
    context?.close();
    socket?.disconnect();
}
