import { hdVideo } from '../utils/cameraStudio';
import { createCallMedia } from '../utils/callMedia';
import { groupMedia, prepareGroupMedia } from '../utils/groupMedia';
import { getSharedAudioContext, stopRingtone } from '../utils/audio';
import { useCallback, useEffect } from 'react';
import toast from 'react-hot-toast';
import { getSocket } from './useSocket';
import useCallStore from '../store/useCallStore';
import useAuthStore from '../store/useAuthStore';
import useOutbox from '../store/useOutbox';
import api from '../api/axios';

let iceConfig;
export const fetchIce = async () => (await api.get('/security/ice',{timeout:8000})).data;
const networkTimers = new WeakMap();
const restartTimers = new WeakMap();
const retrying = new WeakSet();

async function connectionStats(peer, userId) {
    try {
        const stats = await peer.getStats();
        const selected = [...stats.values()].find(row => row.type==='transport' && row.selectedCandidatePairId);
        const pair = selected ? stats.get(selected.selectedCandidatePairId) :
            [...stats.values()].find(row=>row.type==='candidate-pair' && row.nominated && row.state==='succeeded');
        if (!pair || peerConnections.get(userId)!==peer) return;
        const relayed = [pair.localCandidateId,pair.remoteCandidateId].some(id=>stats.get(id)?.candidateType==='relay');
        const latency = Math.round(pair.currentRoundTripTime*1000);
        useCallStore.getState().upsertRemoteParticipant({userId,relayed,latency:Number.isFinite(latency)?latency:null});
    } catch { /* Optional diagnostics must never interrupt media. */ }
}

async function restartDirect(userId) {
    const peer = peerConnections.get(userId);
    const state = useCallStore.getState();
    if (!peer || retrying.has(peer) || !state.isInCall || state.callMode!=='direct') return;
    if (state.callerId) {
        getSocket()?.emit('restartRequest',{callId:state.callId});
        return;
    }
    retrying.add(peer);
    try {
        const config = await fetchIce();
        if (peerConnections.get(userId)!==peer || peer.signalingState!=='stable') return;
        peer.setConfiguration(config);
        const description = await peer.createOffer({iceRestart:true});
        await peer.setLocalDescription(description);
        if (peerConnections.get(userId)===peer) getSocket()?.emit('restartOffer',{callId:state.callId,description});
    } catch { /* The disconnect timeout still applies. */ }
    finally { retrying.delete(peer); }
}

let peerConnections = new Map();
let boundSocket = null;
const earlyCandidates = new WeakMap();
const graceTimers = new WeakMap();
const applyRemoteDescription = async (pc, description) => {
    await pc.setRemoteDescription(description);
    if (description.type==='offer' && !videoSenders.has(pc)) {
        // A transceiver created before an incoming offer may not be paired with
        // its video section. Reuse the negotiated receiver for presentations.
        const channel = pc.getTransceivers().find(t=>t.receiver.track.kind==='video');
        if (channel) {
            channel.direction = 'sendrecv';
            channel.sender.setStreams?.(useCallStore.getState().localStream);
            videoSenders.set(pc,channel.sender);
        }
    }
    const pending = earlyCandidates.get(pc) || [];
    earlyCandidates.delete(pc);
    await Promise.allSettled(pending.map(candidate => pc.addIceCandidate(candidate)));
};
const addCandidate = async (pc, candidate) => {
    if (!pc.remoteDescription) {
        const pending = earlyCandidates.get(pc) || [];
        if (pending.length < 80) pending.push(candidate);
        earlyCandidates.set(pc, pending);
    } else await pc.addIceCandidate(candidate);
};
let serverRoom;
let refreshTimer;
const offerers = new WeakSet();
const videoSenders = new WeakMap();
export const setVisiblePeers = ids => serverRoom?.visible(ids);

function notify(type,enabled) {
    const call = useCallStore.getState();
    const address = call.callMode === 'group' ? {chatId:call.chatId} : {callId:call.callId};
    getSocket()?.emit('toggleMedia',{...address,type,enabled});
}

// Peers start with the same defaults. Avoid rebroadcasting three state events
// to the entire room for every connection in a large call.
function announceMedia(state) {
    if (state.isAudioMuted) notify('audio',false);
    if (state.isScreenSharing) notify('screen',true);
    else if (state.isVideoOff) notify('video',false);
}

async function replace(kind, track) {
    if (serverRoom) return serverRoom.replace(kind,track);
    const senders = [...peerConnections.values()].map(pc=>kind === 'video' ? videoSenders.get(pc) :
        pc.getSenders().find(sender=>sender.track?.kind === kind)).filter(Boolean);
    const previous = senders.map(sender=>sender.track);
    const changes = await Promise.allSettled(senders.map(sender=>sender.replaceTrack(track)));
    if (changes.some(result=>result.status==='rejected')) {
        await Promise.allSettled(senders.map((sender,i)=>sender.replaceTrack(previous[i])));
        throw Error('Track change failed');
    }
}
const controls = createCallMedia(replace,(kind,enabled,replaced=false)=>{
    if (!replaced && (kind==='video' || (kind==='audio' && !controls.hasDisplayAudio()))) serverRoom?.toggle(kind,enabled);
    notify(kind,enabled);
});

async function verifyCode(pc,userId) {
    const prints = [pc.localDescription,pc.remoteDescription].map(desc=>
        desc?.sdp.match(/^a=fingerprint:sha-256 (.+)$/mi)?.[1]?.trim());
    if (!prints.every(Boolean)) return;
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(prints.sort().join('|')));
    const safetyCode = [...new Uint8Array(bytes).slice(0,8)].map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase().match(/.{4}/g).join(' ');
    if (peerConnections.get(userId)===pc) useCallStore.getState().upsertRemoteParticipant({userId,safetyCode});
}

async function restartGroup(pc,userId,chatId) {
    if (!offerers.has(pc) || pc.signalingState !== 'stable' || retrying.has(pc)) return;
    retrying.add(pc);
    try {
        const offer = await pc.createOffer({iceRestart:true});
        await pc.setLocalDescription(offer);
        if (peerConnections.get(userId)===pc) getSocket()?.emit('groupCallOffer',{chatId,targetUserId:userId,offer});
    } finally { retrying.delete(pc); }
}

function renewIce() {
    clearTimeout(refreshTimer);
    if (!iceConfig?.iceServers.some(row=>String(row.urls).includes('turn'))) return;
    const refresh = async () => {
        const before = iceConfig;
        try {
            const config = await fetchIce();
            if (iceConfig !== before || !before) return;
            iceConfig = config;
            const state = useCallStore.getState();
            for (const [id,pc] of peerConnections) {
                pc.setConfiguration(config);
                if (state.callMode==='group') restartGroup(pc,id,state.chatId).catch(()=>{});
                else if (!state.callerId) restartDirect(id);
            }
            renewIce();
        } catch {
            if (before && iceConfig===before) refreshTimer = setTimeout(refresh,30000);
        }
    };
    refreshTimer = setTimeout(refresh,Math.max(60000,iceConfig.expiresAt*1000-Date.now()-600000));
}

function balanceGroup() {
    const n = peerConnections.size;
    for (const pc of peerConnections.values()) {
        const sender = videoSenders.get(pc);
        if (!sender?.track || pc.signalingState !== 'stable') continue;
        const params = sender.getParameters();
        if (!params.encodings?.length) continue;
        Object.assign(params.encodings[0],{maxBitrate:Math.floor(Math.min(2500000,4500000/n)),
            scaleResolutionDownBy:n>12?4:n>4?2:1,maxFramerate:n>12?12:30});
        sender.setParameters(params).catch(()=>{});
    }
}

const stopTracks = (stream) => {
    stream?.getTracks?.().forEach((track) => track.stop());
};

const closeConnection = (userId, preserveParticipant = false) => {
    const connection = peerConnections.get(userId);
    if (!connection) return;

    clearTimeout(graceTimers.get(connection));
    clearTimeout(restartTimers.get(connection));
    clearInterval(networkTimers.get(connection));
    connection.ontrack = null;
    connection.onicecandidate = null;
    connection.onconnectionstatechange = null;
    connection.close();
    peerConnections.delete(userId);

    if (!preserveParticipant) {
        useCallStore.getState().removeRemoteParticipant(userId);
    }
};

const handlePeerLost = (userId, pc, isGroup = false) => {
    if (peerConnections.get(userId) !== pc) return;
    closeConnection(userId);
    if (!isGroup) {
        getSocket()?.emit('endCall', { callId: useCallStore.getState().callId, recipientId: userId });
        toast.error(iceConfig?.iceServers.some(s => String(s.urls).includes('turn'))
            ? 'Connection lost. Try calling again.'
            : 'Direct connection failed. This network may need a TURN relay.');
        resetCall();
    }
};

const cleanupAllConnections = () => {
    [...peerConnections.keys()].forEach((userId) => closeConnection(userId, true));
    peerConnections = new Map();
};

function releaseCall() {
    iceConfig = null;
    clearTimeout(refreshTimer);
    cleanupAllConnections();
    serverRoom?.close();
    serverRoom = null;
    controls.dispose();
}

const resetCall = () => {
    releaseCall();
    useCallStore.getState().endCall();
};
if (typeof window !== 'undefined') {
    window.addEventListener('vibely:logout',resetCall);
    window.addEventListener('pagehide',resetCall);
}

const buildParticipant = (userId, info = {}) => ({
    userId,
    _id: userId,
    name: info?.name || 'Unknown',
    avatar: info?.avatar || '',
    username: info?.username || '',
});

const useWebRTC = () => {
    const online = useOutbox(state => state.connected);
    const { user } = useAuthStore();


    const getMedia = useCallback(async (mode = 'user', requestedType = 'video') => {
        if (!navigator.mediaDevices?.getUserMedia) {
            throw Error('Camera and microphone need a secure HTTPS connection.');
        }
        const audio = {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
        };
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: requestedType === 'video' ? { ...hdVideo, facingMode: mode } : false,
                audio,
            });
        } catch (err) {
            if (['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(err?.name)) {
                return navigator.mediaDevices.getUserMedia({
                    video: requestedType === 'video' ? { facingMode: mode } : false,
                    audio: true,
                }).catch(fallbackErr => {
                    if (requestedType === 'video' && ['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotFoundError'].includes(fallbackErr?.name)) {
                        return navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                    }
                    throw fallbackErr;
                });
            }
            throw err;
        }
    }, []);

    const ensureLocalStream = useCallback(async (requestedType = 'video') => {
        const initial = useCallStore.getState();
        const existing = useCallStore.getState().localStream;
        const hasVideoTrack = existing?.getVideoTracks?.().length > 0;

        if (existing && (requestedType === 'audio' || hasVideoTrack)) {
            return existing;
        }

        stopTracks(existing);
        const nextStream = await getMedia('user', requestedType);
        const current = useCallStore.getState();
        if (initial.callId !== current.callId || initial.chatId !== current.chatId ||
            !(current.isReceivingCall || current.isCalling)) {
            stopTracks(nextStream);
            throw new DOMException('Call ended', 'AbortError');
        }
        current.setLocalStream(nextStream);
        return nextStream;
    }, [getMedia]);

    const createPeerConnection = useCallback((userId, { answering = false } = {}) => {
        closeConnection(userId, true);

        const stream = useCallStore.getState().localStream;
        if (!stream) {
            throw new Error('Local stream is not ready');
        }

        if (!iceConfig) throw Error('Call configuration unavailable.');
        const pc = new RTCPeerConnection(iceConfig);
        for (const track of stream.getTracks()) {
            const sender = pc.addTrack(track, stream);
            if (track.kind === 'video') videoSenders.set(pc,sender);
        }
        // Reserve a video sender so audio calls can present without renegotiation.
        if (!answering && !videoSenders.has(pc)) videoSenders.set(pc,
            pc.addTransceiver('video',{direction:'sendrecv',streams:[stream]}).sender);

        pc.ontrack = () => {
            const tracks = pc.getReceivers().map(r=>r.track).filter(t=>t.readyState==='live');
            useCallStore.getState().setParticipantStream(userId, new MediaStream(tracks));
        };

        pc.onicecandidate = (event) => {
            if (!event.candidate) return;

            const active = useCallStore.getState();
            if (active.callMode === 'group') {
                getSocket()?.emit('groupCallIceCandidate', {
                    chatId:active.chatId,
                    targetUserId: userId,
                    candidate: event.candidate,
                });
                return;
            }

            getSocket()?.emit('iceCandidate', {
                callId: useCallStore.getState().callId,
                recipientId: userId,
                candidate: event.candidate,
            });
        };

        // Bound initial connection attempts even if ICE stays in "checking".
        const lost = () => handlePeerLost(userId, pc, useCallStore.getState().callMode==='group');
        pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connecting') {
                clearTimeout(graceTimers.get(pc));
                graceTimers.set(pc,setTimeout(lost,30000));
            } else if (pc.connectionState === 'connected') {
                clearTimeout(graceTimers.get(pc));
                clearTimeout(restartTimers.get(pc));
                clearInterval(networkTimers.get(pc));
                connectionStats(pc,userId);
                verifyCode(pc,userId).catch(()=>{});
                if (useCallStore.getState().callMode==='group') balanceGroup();
                networkTimers.set(pc,setInterval(()=>connectionStats(pc,userId),5000));
                const state = useCallStore.getState();
                state.upsertRemoteParticipant({ userId, isConnected: true, reconnecting: false });
                state.callConnected();
                announceMedia(state);
            } else if (['disconnected','failed'].includes(pc.connectionState)) {
                // Brief Wi-Fi changes can heal without tearing down the peer or mic.
                useCallStore.getState().upsertRemoteParticipant({ userId, reconnecting: true });
                clearTimeout(graceTimers.get(pc));
                clearTimeout(restartTimers.get(pc));
                restartTimers.set(pc,setTimeout(()=>{
                    const active = useCallStore.getState();
                    if (active.callMode==='group') restartGroup(pc,userId,active.chatId).catch(()=>{});
                    else restartDirect(userId);
                },1800));
                graceTimers.set(pc, setTimeout(lost, 15000));
            } else if (pc.connectionState === 'closed') lost();
        };

        peerConnections.set(userId, pc);
        return pc;
    }, []);

    const createGroupOffer = useCallback(async (participant, chatId) => {
        const userId = participant?._id || participant?.userId;
        if (!userId || userId === user?._id || peerConnections.has(userId)) return;

        useCallStore.getState().upsertRemoteParticipant(participant);
        const pc = createPeerConnection(userId);
        offerers.add(pc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        if (peerConnections.get(userId) !== pc) return;
        getSocket()?.emit('groupCallOffer', {
            chatId,
            targetUserId: userId,
            offer,
        });
    }, [createPeerConnection, user?._id]);

    const bindSocketListeners = useCallback(() => {
        const socket = getSocket();
        if (!socket || boundSocket === socket) return;

        const handleCallAnswered = async ({ answer, responderId }) => {
            const userId = responderId || useCallStore.getState().recipientId;
            const pc = peerConnections.get(userId);
            if (!pc) return;

            try {
                await applyRemoteDescription(pc, answer);
                if (peerConnections.get(userId) !== pc) return;
                useCallStore.getState().upsertRemoteParticipant({
                    userId,
                    ...(useCallStore.getState().remoteParticipants[userId] || useCallStore.getState().callerInfo || {}),
                });
            } catch (error) {
                if (peerConnections.get(userId) !== pc) return;
                toast.error('Could not connect the call.');
                socket.emit('endCall', { callId: useCallStore.getState().callId, recipientId: userId });
                resetCall();
            }
        };

        const handleIceCandidate = async ({ candidate, senderId }) => {
            const userId = senderId || useCallStore.getState().recipientId || useCallStore.getState().callerId;
            const pc = peerConnections.get(userId);
            if (!pc || !candidate) return;

            try {
                await addCandidate(pc, candidate);
            } catch (error) {
                console.error('ICE candidate error:', error);
            }
        };

        const handleDirectRoom = payload => {
            const call = useCallStore.getState();
            const {room,server,callId,hostId,members} = payload;
            const peer = call.callerId || call.recipientId;
            const fail = message => {
                const active = useCallStore.getState();
                if (active.callMode==='group') socket.emit('leaveGroupCall',{chatId:active.chatId});
                else socket.emit('endCall',{callId});
                resetCall();
                toast.error(message);
            };
            if (!iceConfig?.directServer || !server || !room || hostId!==(call.callerId || user?._id) ||
                members.length!==2 || !members.some(m=>m.id===peer) || !members.some(m=>m.id===user?._id)) {
                return fail('Call participants changed. Start a new call.');
            }
            useCallStore.setState({groupRoom:room,mediaServer:true,securing:true,answering:false});
            call.callConnected();
            serverRoom = groupMedia(payload,socket,iceConfig,fail);
            serverRoom.roster(payload);
            announceMedia(call);
        };

        const handleGroupCallJoined = payload => {
            const {chatId,chatName,chatAvatar,callType,participants=[],server,room} = payload;
            const fail = message => {
                socket.emit('leaveGroupCall',{chatId});
                resetCall();
                toast.error(message);
            };
            if (iceConfig?.groupServer && !server) return fail('Encrypted group service unavailable.');
            const remoteParticipants = participants.filter((participant) => participant._id !== user?._id);

            useCallStore.setState({
                chatId,
                chatName,
                chatAvatar,
                groupRoom:room,
                mediaServer:!!server,
                securing:!!server,
                answering:false,
                callType,
                callMode: 'group',
                callerInfo: { name: chatName || 'Group Call', avatar: chatAvatar || '' },
                isCalling: false,
                isReceivingCall: false,
                isInCall: true,
                callStartedAt: Date.now(),
            });
            useCallStore.getState().syncRemoteParticipants(remoteParticipants);
            if (server) {
                serverRoom = groupMedia(payload,socket,iceConfig,fail);
                announceMedia(useCallStore.getState());
            }
        };

        const handleGroupParticipantJoined = async ({ chatId, participant }) => {
            if (!participant || participant._id === user?._id) return;

            useCallStore.getState().upsertRemoteParticipant(participant);

            if (serverRoom) {
                const state = useCallStore.getState();
                announceMedia(state);
                return;
            }
            try {
                await createGroupOffer(participant, chatId);
            } catch (error) {
                console.error('Failed to create group call offer:', error);
            }
        };

        const handleGroupCallOffer = async ({ chatId, senderId, senderInfo, offer }) => {
            if (serverRoom || iceConfig?.groupServer || !offer || senderId === user?._id) return;

            try {
                useCallStore.getState().upsertRemoteParticipant(buildParticipant(senderId, senderInfo));
                const pc = peerConnections.get(senderId) || createPeerConnection(senderId, { answering:true });
                await applyRemoteDescription(pc, offer);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);

                if (peerConnections.get(senderId) !== pc) return;
                getSocket()?.emit('groupCallAnswer', {
                    chatId,
                    targetUserId: senderId,
                    answer,
                });
            } catch (error) {
                console.error('Failed to answer group call offer:', error);
            }
        };

        const handleGroupCallAnswer = async ({ senderId, senderInfo, answer }) => {
            const pc = peerConnections.get(senderId);
            if (!pc || !answer) return;

            try {
                useCallStore.getState().upsertRemoteParticipant(buildParticipant(senderId, senderInfo));
                await applyRemoteDescription(pc, answer);
            } catch (error) {
                console.error('Failed to apply group call answer:', error);
            }
        };

        const handleGroupCallIceCandidate = async ({ senderId, candidate }) => {
            const pc = peerConnections.get(senderId);
            if (!pc || !candidate) return;

            try {
                await addCandidate(pc, candidate);
            } catch (error) {
                console.error('Group ICE candidate error:', error);
            }
        };

        const handleGroupParticipantLeft = ({ userId }) => {
            if (serverRoom) useCallStore.getState().removeRemoteParticipant(userId);
            else { closeConnection(userId); balanceGroup(); }
        };

        const handleGroupCallEnded = () => {
            toast('Group call ended');
            resetCall();
        };

        const handleCallRejected = () => {
            if (useCallStore.getState().isCalling) toast('Call declined');
            resetCall();
        };

        const handleCallEnded = () => {
            if (useCallStore.getState().isCalling) toast('Call ended');
            resetCall();
        };

        const forCurrentCall = handler => payload => {
            if (payload.callId && payload.callId === useCallStore.getState().callId) handler(payload);
        };
        const forCurrentGroup = handler => payload => {
            const current = useCallStore.getState();
            if (current.callMode === 'group' && current.chatId === payload.chatId &&
                (!current.groupRoom || !payload.room || current.groupRoom===payload.room)) handler(payload);
        };
        socket.on('disconnect', () => {
            if (useCallStore.getState().isInCall) toast('Disconnected. Start a new call when you’re back online.');
            resetCall();
        });
        socket.on('callError', () => {
            const state = useCallStore.getState();
            if (state.groupRoom && state.callMode==='direct') socket.emit('endCall',{callId:state.callId});
            else if (state.groupRoom) socket.emit('leaveGroupCall',{chatId:state.chatId});
            resetCall();
        });
        socket.on('restartRequest',forCurrentCall(({senderId})=>restartDirect(senderId)));
        socket.on('callModeChanged',forCurrentCall(async ({callId,stage,id})=>{
            const current=useCallStore.getState();
            if (current.callMode!=='direct') return;
            const respond=action=>socket.emit('switchCallMode',{callId,id,action});
            if (stage==='audio') {
                controls.discardCamera();
                await controls.switchToAudio();
                return;
            }
            if (stage==='incoming' || stage==='waiting') {
                if (current.isScreenSharing || current.mediaBusy || !current.isInCall) return respond('failed');
                useCallStore.setState({videoRequest:{stage,id},isMinimized:false});
                return;
            }
            if (current.videoRequest?.id!==id) return;
            if (current.videoRequest.cancelled && (stage==='preparing' || stage==='video')) {
                controls.discardCamera();
                if (stage==='video') respond('audio');
                return;
            }
            if (stage==='preparing') {
                useCallStore.setState({videoRequest:{stage,id}});
                const ready=await controls.prepareVideo(id).catch(()=>false);
                if (useCallStore.getState().videoRequest?.id===id) respond(ready?'ready':'failed');
            } else if (stage==='video') {
                if (!await controls.startVideo() && useCallStore.getState().callId===callId) respond('audio');
            } else {
                controls.discardCamera();
                useCallStore.setState({videoRequest:null});
                toast(stage==='failed'?'Camera unavailable. Staying on audio.':
                    stage==='expired'?'Video request timed out.':'Staying on audio.');
            }
        }));
        socket.on('restartOffer',forCurrentCall(async ({senderId,callId,description})=>{
            const pc = peerConnections.get(senderId);
            if (!pc || !useCallStore.getState().callerId) return;
            try {
                const config = await fetchIce();
                if (peerConnections.get(senderId)!==pc) return;
                pc.setConfiguration(config);
                await applyRemoteDescription(pc,description);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                if (peerConnections.get(senderId)===pc) socket.emit('restartAnswer',{callId,description:answer});
            } catch { /* Bound by the same grace period as the caller. */ }
        }));
        socket.on('restartAnswer',forCurrentCall(({senderId,description})=>{
            const pc = peerConnections.get(senderId);
            if (pc?.signalingState==='have-local-offer') applyRemoteDescription(pc,description).catch(()=>{});
        }));
        socket.on('callExpanded',forCurrentCall(({chatId,room})=>{
            const current = useCallStore.getState();
            if (current.callMode!=='direct' || (current.groupRoom && current.groupRoom!==room)) return;
            useCallStore.setState({callId:null,chatId,groupRoom:room,callMode:'group',chatName:'Group call'});
            announceMedia(useCallStore.getState());
        }));
        socket.on('directRoomJoined',forCurrentCall(handleDirectRoom));
        socket.on('callKey',forCurrentCall(data=>serverRoom?.accept(data)));
        socket.on('callAnswered', forCurrentCall(handleCallAnswered));
        socket.on('callRejected', forCurrentCall(handleCallRejected));
        socket.on('iceCandidate', forCurrentCall(handleIceCandidate));
        socket.on('callEnded', forCurrentCall(handleCallEnded));
        socket.on('callRoster',forCurrentGroup(data=>serverRoom?.roster(data)));
        socket.on('callKey',forCurrentGroup(data=>serverRoom?.accept(data)));
        socket.on('groupCallJoined', forCurrentGroup(handleGroupCallJoined));
        socket.on('groupParticipantJoined', forCurrentGroup(handleGroupParticipantJoined));
        socket.on('groupCallOffer', forCurrentGroup(handleGroupCallOffer));
        socket.on('groupCallAnswer', forCurrentGroup(handleGroupCallAnswer));
        socket.on('groupCallIceCandidate', forCurrentGroup(handleGroupCallIceCandidate));
        socket.on('groupParticipantLeft', forCurrentGroup(handleGroupParticipantLeft));
        socket.on('groupCallEnded', forCurrentGroup(handleGroupCallEnded));

        boundSocket = socket;
    }, [createGroupOffer, createPeerConnection, user?._id]);

    useEffect(() => {
        if (online) bindSocketListeners();
    }, [online, bindSocketListeners]);

    const startCall = useCallback(async (target, requestedType = 'video', targetInfo = null, prepared = null, config = null) => {
        const current = useCallStore.getState();
        if (!getSocket()?.connected || current.isInCall || current.isCalling || current.isReceivingCall) {
            stopTracks(prepared);
            return toast.error('Call unavailable');
        }
        const adopt = () => {
            if (prepared) useCallStore.setState({ localStream: prepared, cameraFacing:prepared.getVideoTracks()[0]?.getSettings().facingMode || 'user', isAudioMuted: !prepared.getAudioTracks()[0]?.enabled });
        };
        bindSocketListeners();
        try {
            iceConfig = config || await fetchIce();
            renewIce();
            if (typeof target === 'object' && target?.chatId) {
                useCallStore.getState().startGroupCall({
                    chatId: target.chatId,
                    chatName: target.chatName,
                    chatAvatar: target.chatAvatar,
                    callType: requestedType,
                });

                adopt();
                await ensureLocalStream(requestedType);
                if (iceConfig?.groupServer) await prepareGroupMedia();
                if (useCallStore.getState().chatId !== target.chatId) return;
                getSocket()?.emit('startGroupCall', {
                    chatId: target.chatId,
                    callType: requestedType,
                });
                return;
            }

            useCallStore.getState().startDirectCall({
                recipientId: target,
                recipientInfo: targetInfo,
                callType: requestedType,
            });

            adopt();
            const stream = await ensureLocalStream(requestedType);
            if (iceConfig?.directServer) {
                const {callId}=useCallStore.getState();
                await prepareGroupMedia();
                if (!callId || callId!==useCallStore.getState().callId) return;
                useCallStore.getState().upsertRemoteParticipant(buildParticipant(target,targetInfo));
                getSocket()?.emit('callUser',{callId,recipientId:target,managed:true,callType:requestedType});
                return;
            }
            const pc = createPeerConnection(target);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);

            if (peerConnections.get(target) !== pc) return;
            getSocket()?.emit('callUser', {
                callId: useCallStore.getState().callId,
                recipientId: target,
                offer,
                callType: requestedType,
            });

            useCallStore.getState().upsertRemoteParticipant(buildParticipant(target, targetInfo || {}));
            useCallStore.getState().setLocalStream(stream);
        } catch (error) {
            stopTracks(prepared);
            if (error.name === 'AbortError') return;
            toast.error(error.response?.data?.error || (iceConfig?.directServer || (iceConfig?.groupServer && target?.chatId) ?
                error.message : 'Could not start the call. Check your connection and devices.'));
            resetCall();
        }
    }, [bindSocketListeners, createPeerConnection, ensureLocalStream]);

    const answerCall = useCallback(async () => {
        const state = useCallStore.getState();

        if (!state.isReceivingCall || state.answering) return;
        // Stop ringtone and acquire media synchronously inside the user gesture
        // so mobile Safari/Chrome do not expire audio/capture permissions.
        stopRingtone();
        getSharedAudioContext();
        bindSocketListeners();
        useCallStore.setState({ answering: true });

        const matchesIncoming = () => {
            const now = useCallStore.getState();
            return now.isReceivingCall && now.callId === state.callId && now.chatId === state.chatId;
        };
        const releaseAnswering = () => {
            if (matchesIncoming()) useCallStore.setState({ answering: false });
        };

        const existing = state.localStream;
        const canReuse = existing && (state.callType === 'audio' || existing.getVideoTracks?.().length > 0);
        let ownedStream = null;
        let canceled = false;
        const streamPromise = canReuse
            ? Promise.resolve(existing)
            : getMedia('user', state.callType).then(stream => {
                if (canceled) {
                    stopTracks(stream);
                    return null;
                }
                ownedStream = stream;
                return stream;
            });

        const cleanupStream = () => {
            canceled = true;
            if (ownedStream) {
                stopTracks(ownedStream);
                if (useCallStore.getState().localStream === ownedStream) {
                    useCallStore.setState({ localStream: null });
                }
                ownedStream = null;
            } else if (!canReuse) {
                streamPromise.then(stream => {
                    if (stream && useCallStore.getState().localStream === stream) {
                        useCallStore.setState({ localStream: null });
                    }
                    stopTracks(stream);
                }).catch(() => {});
            }
        };

        try {
            const [config] = await Promise.all([
                fetchIce(),
                streamPromise.catch(err => { throw err; }),
            ]);
            if (!matchesIncoming()) {
                cleanupStream();
                return;
            }
            const stream = await streamPromise;
            if (!stream || !matchesIncoming()) {
                cleanupStream();
                return;
            }
            if (!canReuse) {
                stopTracks(existing);
                useCallStore.getState().setLocalStream(stream);
            }

            iceConfig = config;
            renewIce();
            if (state.callMode === 'group') {
                if (config.groupServer) {
                    await prepareGroupMedia();
                    if (!matchesIncoming()) {
                        cleanupStream();
                        return;
                    }
                }
                useCallStore.setState({ isCalling: true, isReceivingCall: false, isInCall: true, answering: false });
                getSocket()?.emit('joinGroupCall', { chatId: state.chatId });
                return;
            }

            if (!!config.directServer !== state.managed) {
                throw Error('Calling settings changed. Please call again.');
            }
            if (config.directServer) {
                await prepareGroupMedia();
                if (!matchesIncoming()) {
                    cleanupStream();
                    return;
                }
                useCallStore.getState().upsertRemoteParticipant(buildParticipant(state.callerId, state.callerInfo));
                useCallStore.setState({ isCalling: true, isReceivingCall: false, securing: true, answering: false });
                getSocket()?.emit('answerCall', { callId: state.callId, managed: true });
                return;
            }

            const pc = createPeerConnection(state.callerId, { answering: true });
            await applyRemoteDescription(pc, state.offer);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            if (peerConnections.get(state.callerId) !== pc || !matchesIncoming()) {
                closeConnection(state.callerId);
                cleanupStream();
                releaseAnswering();
                return;
            }
            getSocket()?.emit('answerCall', {
                callId: state.callId,
                callerId: state.callerId,
                answer,
            });

            useCallStore.getState().upsertRemoteParticipant(buildParticipant(state.callerId, state.callerInfo));
            useCallStore.setState({ localStream: stream, isReceivingCall: false, isCalling: true, answering: false });
            if (pc.connectionState === 'connecting') {
                clearTimeout(graceTimers.get(pc));
                graceTimers.set(pc, setTimeout(() => handlePeerLost(state.callerId, pc, false), 30000));
            } else if (pc.connectionState === 'connected') {
                useCallStore.getState().callConnected();
            }
        } catch (error) {
            cleanupStream();
            if (!matchesIncoming()) return;
            if (state.callMode === 'direct') closeConnection(state.callerId);
            useCallStore.setState({ answering: false });
            const msg = error?.name === 'NotAllowedError'
                ? 'Allow microphone or camera access in browser settings, then tap Accept again.'
                : error?.name === 'NotFoundError'
                ? 'No microphone or camera found on this device.'
                : error?.name === 'NotReadableError'
                ? 'Your microphone or camera is busy in another app.'
                : error?.response?.data?.error || (iceConfig?.directServer || (state.callMode === 'group' && iceConfig?.groupServer)
                    ? error.message
                    : error?.message && /HTTPS|Calling settings/i.test(error.message)
                        ? error.message
                        : 'Check your connection and device permissions, then try accepting again.');
            toast.error(msg);
        }
    }, [bindSocketListeners, createPeerConnection, getMedia]);

    const rejectCall = useCallback(() => {
        const state = useCallStore.getState();

        if (state.callMode === 'group') {
            getSocket()?.emit('declineGroupCall', { chatId: state.chatId });
            resetCall();
            return;
        }

        if (state.callerId) {
            getSocket()?.emit('rejectCall', { callId: state.callId, callerId: state.callerId });
        }

        resetCall();
    }, []);

    const endCall = useCallback(() => {
        const state = useCallStore.getState();

        if (state.callMode === 'group' && state.chatId) {
            getSocket()?.emit('leaveGroupCall', { chatId: state.chatId });
            resetCall();
            return;
        }

        const targetId = state.recipientId || state.callerId;
        if (targetId) {
            getSocket()?.emit('endCall', { callId: state.callId, recipientId: targetId });
        }
        resetCall();
    }, []);

    return {startCall,answerCall,rejectCall,endCall,...controls};
};

export default useWebRTC;
