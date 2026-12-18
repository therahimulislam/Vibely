// client/src/hooks/useWebRTC.js
// WebRTC hook for direct and group audio/video calls

import { useCallback, useEffect, useState } from 'react';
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
let facingModeState = 'user';
let screenStream = null;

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

const cleanupAllConnections = () => {
    [...peerConnections.keys()].forEach((userId) => closeConnection(userId, true));
    peerConnections = new Map();
};

const stopScreenShareStream = () => {
    stopTracks(screenStream);
    screenStream = null;
};

const resetCall = () => {
    iceConfig = null;
    cleanupAllConnections();
    stopScreenShareStream();
    useCallStore.getState().endCall();
    facingModeState = 'user';
};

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
    const [facingMode, setFacingMode] = useState(facingModeState);

    const getMedia = useCallback(async (mode = 'user', requestedType = 'video') => navigator.mediaDevices.getUserMedia({
        video: requestedType === 'video' ? { facingMode: mode } : false,
        audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
        },
    }), []);

    const ensureLocalStream = useCallback(async (requestedType = 'video') => {
        const initial = useCallStore.getState();
        const existing = useCallStore.getState().localStream;
        const hasVideoTrack = existing?.getVideoTracks?.().length > 0;

        if (existing && (requestedType === 'audio' || hasVideoTrack)) {
            return existing;
        }

        stopTracks(existing);
        const nextStream = await getMedia(facingModeState, requestedType);
        const current = useCallStore.getState();
        if (initial.callId !== current.callId || initial.chatId !== current.chatId ||
            !(current.isReceivingCall || current.isCalling)) {
            stopTracks(nextStream);
            throw new DOMException('Call ended', 'AbortError');
        }
        current.setLocalStream(nextStream);
        return nextStream;
    }, [getMedia]);

    const createPeerConnection = useCallback((userId, { isGroup = false, chatId = null } = {}) => {
        closeConnection(userId, true);

        const stream = useCallStore.getState().localStream;
        if (!stream) {
            throw new Error('Local stream is not ready');
        }

        if (!iceConfig) throw Error('Call configuration unavailable.');
        const pc = new RTCPeerConnection(iceConfig);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.ontrack = (event) => {
            const [remoteStream] = event.streams;
            if (remoteStream) {
                useCallStore.getState().setParticipantStream(userId, remoteStream);
            }
        };

        pc.onicecandidate = (event) => {
            if (!event.candidate) return;

            if (isGroup && chatId) {
                getSocket()?.emit('groupCallIceCandidate', {
                    chatId,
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

        const lost = () => {
            if (peerConnections.get(userId) !== pc) return;
            closeConnection(userId);
            if (!isGroup) {
                getSocket()?.emit('endCall', { callId: useCallStore.getState().callId, recipientId: userId });
                resetCall();
                toast.error('Connection lost. Try calling again.');
            }
        };
        pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') {
                clearTimeout(graceTimers.get(pc));
                clearTimeout(restartTimers.get(pc));
                clearInterval(networkTimers.get(pc));
                connectionStats(pc,userId);
                networkTimers.set(pc,setInterval(()=>connectionStats(pc,userId),5000));
                const state = useCallStore.getState();
                state.upsertRemoteParticipant({ userId, isConnected: true, reconnecting: false });
                state.callConnected();
                const peer = isGroup ? { chatId } : { callId: state.callId, recipientId: userId };
                for (const track of stream.getTracks()) {
                    getSocket()?.emit('toggleMedia', { ...peer, type: track.kind, enabled: track.enabled });
                }
            } else if (['disconnected','failed'].includes(pc.connectionState)) {
                // Brief Wi-Fi changes can heal without tearing down the peer or mic.
                useCallStore.getState().upsertRemoteParticipant({ userId, reconnecting: true });
                clearTimeout(graceTimers.get(pc));
                clearTimeout(restartTimers.get(pc));
                if (!isGroup) restartTimers.set(pc,setTimeout(()=>restartDirect(userId),1800));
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
        const pc = createPeerConnection(userId, { isGroup: true, chatId });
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

        const handleGroupCallJoined = ({ chatId, chatName, chatAvatar, callType, participants = [] }) => {
            const remoteParticipants = participants.filter((participant) => participant._id !== user?._id);

            useCallStore.setState({
                chatId,
                chatName,
                chatAvatar,
                callType,
                callMode: 'group',
                callerInfo: { name: chatName || 'Group Call', avatar: chatAvatar || '' },
                isCalling: false,
                isReceivingCall: false,
                isInCall: true,
                callStartedAt: Date.now(),
            });
            useCallStore.getState().syncRemoteParticipants(remoteParticipants);
        };

        const handleGroupParticipantJoined = async ({ chatId, participant }) => {
            if (!participant || participant._id === user?._id) return;

            useCallStore.getState().upsertRemoteParticipant(participant);

            try {
                await createGroupOffer(participant, chatId);
            } catch (error) {
                console.error('Failed to create group call offer:', error);
            }
        };

        const handleGroupCallOffer = async ({ chatId, senderId, senderInfo, offer }) => {
            if (!offer || senderId === user?._id) return;

            try {
                useCallStore.getState().upsertRemoteParticipant(buildParticipant(senderId, senderInfo));
                const pc = createPeerConnection(senderId, { isGroup: true, chatId });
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
            closeConnection(userId);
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
            if (current.callMode === 'group' && current.chatId === payload.chatId) handler(payload);
        };
        socket.on('disconnect', () => {
            if (useCallStore.getState().isInCall) toast('Disconnected. Start a new call when you’re back online.');
            resetCall();
        });
        socket.on('callError', resetCall);
        socket.on('restartRequest',forCurrentCall(({senderId})=>restartDirect(senderId)));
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
        socket.on('callAnswered', forCurrentCall(handleCallAnswered));
        socket.on('callRejected', forCurrentCall(handleCallRejected));
        socket.on('iceCandidate', forCurrentCall(handleIceCandidate));
        socket.on('callEnded', forCurrentCall(handleCallEnded));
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

    useEffect(() => {
        setFacingMode(facingModeState);
    }, []);

    const startCall = useCallback(async (target, requestedType = 'video', targetInfo = null, prepared = null, config = null) => {
        const current = useCallStore.getState();
        if (!getSocket()?.connected || current.isInCall || current.isCalling || current.isReceivingCall) {
            stopTracks(prepared);
            return toast.error('Call unavailable');
        }
        const adopt = () => {
            if (prepared) useCallStore.setState({ localStream: prepared, isAudioMuted: !prepared.getAudioTracks()[0]?.enabled });
        };
        bindSocketListeners();
        try {
            iceConfig = config || await fetchIce();
            stopScreenShareStream();
            if (typeof target === 'object' && target?.chatId) {
                useCallStore.getState().startGroupCall({
                    chatId: target.chatId,
                    chatName: target.chatName,
                    chatAvatar: target.chatAvatar,
                    callType: requestedType,
                });

                adopt();
                await ensureLocalStream(requestedType);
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
            toast.error('Could not start the call. Check your connection and devices.');
            resetCall();
        }
    }, [bindSocketListeners, createPeerConnection, ensureLocalStream]);

    const answerCall = useCallback(async () => {
        const state = useCallStore.getState();

        if (!state.isReceivingCall || state.answering) return;
        bindSocketListeners();
        useCallStore.setState({ answering: true });
        try {
            const config = await fetchIce();
            const active = useCallStore.getState();
            if (!active.isReceivingCall || active.callId !== state.callId || active.chatId !== state.chatId) return;
            iceConfig = config;
            if (state.callMode === 'group') {
                await ensureLocalStream(state.callType);
                useCallStore.setState({ isCalling: true, isReceivingCall: false, isInCall: true });
                getSocket()?.emit('joinGroupCall', { chatId: state.chatId });
                return;
            }

            const stream = await ensureLocalStream(state.callType);
            const pc = createPeerConnection(state.callerId);
            await applyRemoteDescription(pc, state.offer);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            if (peerConnections.get(state.callerId) !== pc) return;
            getSocket()?.emit('answerCall', {
                callId: state.callId,
                callerId: state.callerId,
                answer,
            });

            useCallStore.getState().upsertRemoteParticipant(buildParticipant(state.callerId, state.callerInfo));
            useCallStore.setState({ localStream: stream, isReceivingCall: false, isCalling: true, answering: false });
            if (pc.connectionState === 'connected') useCallStore.getState().callConnected();
        } catch (error) {
            const now = useCallStore.getState();
            if (!now.isReceivingCall || now.callId !== state.callId || now.chatId !== state.chatId) return;
            if (state.callMode === 'direct') closeConnection(state.callerId);
            stopTracks(useCallStore.getState().localStream);
            useCallStore.setState({ answering: false, localStream: null });
            toast.error(error.response?.data?.error || 'Check your connection and device permissions, then try accepting again.');
        }
    }, [bindSocketListeners, createPeerConnection, ensureLocalStream]);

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

    const toggleAudio = useCallback(() => {
        const state = useCallStore.getState();
        const stream = state.localStream;
        if (!stream) return;

        stream.getAudioTracks().forEach((track) => {
            track.enabled = !track.enabled;
        });
        state.toggleAudio();

        const enabled = stream.getAudioTracks()[0]?.enabled ?? true;
        if (state.callMode === 'group' && state.chatId) {
            getSocket()?.emit('toggleMedia', {
                chatId: state.chatId,
                type: 'audio',
                enabled,
            });
            return;
        }

        const targetId = state.recipientId || state.callerId;
        if (targetId) {
            getSocket()?.emit('toggleMedia', {
                callId: state.callId,
                recipientId: targetId,
                type: 'audio',
                enabled,
            });
        }
    }, []);

    const toggleVideo = useCallback(() => {
        const state = useCallStore.getState();
        const stream = state.localStream;
        if (!stream || state.callType !== 'video') return;

        stream.getVideoTracks().forEach((track) => {
            track.enabled = !track.enabled;
        });
        state.toggleVideo();

        const enabled = stream.getVideoTracks()[0]?.enabled ?? true;
        if (state.callMode === 'group' && state.chatId) {
            getSocket()?.emit('toggleMedia', {
                chatId: state.chatId,
                type: 'video',
                enabled,
            });
            return;
        }

        const targetId = state.recipientId || state.callerId;
        if (targetId) {
            getSocket()?.emit('toggleMedia', {
                callId: state.callId,
                recipientId: targetId,
                type: 'video',
                enabled,
            });
        }
    }, []);

    const switchCamera = useCallback(async () => {
        const state = useCallStore.getState();
        const currentStream = state.localStream;
        if (!currentStream || state.callType !== 'video' || state.isScreenSharing) return;

        const nextFacingMode = facingModeState === 'user' ? 'environment' : 'user';

        try {
            const nextStream = await getMedia(nextFacingMode, 'video');
            const newVideoTrack = nextStream.getVideoTracks()[0];
            const currentAudioTrack = currentStream.getAudioTracks()[0];

            if (newVideoTrack) newVideoTrack.enabled = !state.isVideoOff;
            if (!newVideoTrack || useCallStore.getState().localStream !== currentStream) {
                stopTracks(nextStream);
                return;
            }

            await Promise.all(
                [...peerConnections.values()].map(async (pc) => {
                    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
                    if (sender) {
                        await sender.replaceTrack(newVideoTrack);
                    }
                })
            );

            const mergedStream = new MediaStream([
                ...(currentAudioTrack ? [currentAudioTrack] : []),
                newVideoTrack,
            ]);

            useCallStore.getState().setLocalStream(mergedStream);
            currentStream.getVideoTracks().forEach((track) => track.stop());
            nextStream.getAudioTracks().forEach((track) => track.stop());

            facingModeState = nextFacingMode;
            setFacingMode(nextFacingMode);
        } catch (error) {
            console.error('Failed to switch camera:', error);
        }
    }, [getMedia]);

    const stopScreenShare = useCallback(async () => {
        const state = useCallStore.getState();
        if (!state.isScreenSharing || state.callType !== 'video') return;

        try {
            const cameraStream = await getMedia(facingModeState, 'video');
            const cameraTrack = cameraStream.getVideoTracks()[0];
            const currentAudioTrack = state.localStream?.getAudioTracks?.()[0];

            if (cameraTrack) cameraTrack.enabled = !state.isVideoOff;
            if (!cameraTrack || useCallStore.getState().localStream !== state.localStream) {
                stopTracks(cameraStream);
                return;
            }

            await Promise.all(
                [...peerConnections.values()].map(async (pc) => {
                    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
                    if (sender) {
                        await sender.replaceTrack(cameraTrack);
                    }
                })
            );

            const mergedStream = new MediaStream([
                ...(currentAudioTrack ? [currentAudioTrack] : []),
                cameraTrack,
            ]);

            useCallStore.getState().setLocalStream(mergedStream);
            useCallStore.getState().setScreenSharing(false);
            stopScreenShareStream();
            state.localStream?.getVideoTracks?.().forEach((track) => track.stop());
            cameraStream.getAudioTracks().forEach((track) => track.stop());
        } catch (error) {
            console.error('Failed to stop screen share:', error);
        }
    }, [getMedia]);

    const toggleScreenShare = useCallback(async () => {
        const state = useCallStore.getState();
        if (state.callType !== 'video' || !state.localStream) return;

        if (state.isScreenSharing) {
            await stopScreenShare();
            return;
        }

        try {
            if (!navigator.mediaDevices?.getDisplayMedia) {
                toast.error('Screen sharing is not supported in this browser');
                return;
            }

            const displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
            });
            const screenTrack = displayStream.getVideoTracks()[0];
            const currentAudioTrack = state.localStream.getAudioTracks()[0];

            if (!screenTrack || useCallStore.getState().localStream !== state.localStream) {
                stopTracks(displayStream);
                return;
            }

            screenStream = displayStream;

            screenTrack.onended = () => {
                if (useCallStore.getState().isScreenSharing) {
                    stopScreenShare();
                }
            };

            await Promise.all(
                [...peerConnections.values()].map(async (pc) => {
                    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
                    if (sender) {
                        await sender.replaceTrack(screenTrack);
                    }
                })
            );

            const mergedStream = new MediaStream([
                ...(currentAudioTrack ? [currentAudioTrack] : []),
                screenTrack,
            ]);

            useCallStore.getState().setLocalStream(mergedStream);
            useCallStore.getState().setScreenSharing(true);

            state.localStream.getVideoTracks().forEach((track) => track.stop());
        } catch (error) {
            if (error?.name !== 'NotAllowedError') {
                console.error('Failed to start screen share:', error);
                toast.error('Failed to share your screen');
            }
        }
    }, [stopScreenShare]);

    return {
        startCall,
        answerCall,
        rejectCall,
        endCall,
        toggleAudio,
        toggleVideo,
        toggleScreenShare,
        switchCamera,
        facingMode,
    };
};

export default useWebRTC;
