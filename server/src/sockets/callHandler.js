// WebRTC signaling for direct and group audio/video calls

const Chat = require('../models/Chat');

const activeGroupCalls = new Map();

const getCallRoom = (chatId) => `call:${chatId}`;

const serializeUser = (user) => ({
    _id: user._id.toString(),
    name: user.name,
    username: user.username,
    avatar: user.avatar || '',
});

const getSocketIdsForUser = (onlineUsers, userId) => {
    const socketIds = onlineUsers.get(userId?.toString?.() || userId);
    return socketIds ? [...socketIds] : [];
};

const getGroupChat = async (chatId, userId) => Chat.findOne({
    _id: chatId,
    isGroup: true,
    participants: userId,
}).populate('participants', 'name username avatar');

const trackSocketCall = (socket, chatId) => {
    if (!socket.data.groupCalls) {
        socket.data.groupCalls = new Set();
    }
    socket.data.groupCalls.add(chatId.toString());
};

const untrackSocketCall = (socket, chatId) => {
    socket.data.groupCalls?.delete(chatId.toString());
};

const emitToUser = (io, onlineUsers, userId, eventName, payload) => {
    getSocketIdsForUser(onlineUsers, userId).forEach((socketId) => {
        io.to(socketId).emit(eventName, payload);
    });
};

const getActiveGroupCall = (chatId) => activeGroupCalls.get(chatId?.toString?.() || chatId);

const isCallParticipant = (call, userId) => !!call?.participants?.has(userId?.toString?.() || userId);

const leaveGroupCall = ({ io, socket, chatId, endedByHost = false }) => {
    const normalizedChatId = chatId?.toString?.() || chatId;
    if (!normalizedChatId) return;

    const call = activeGroupCalls.get(normalizedChatId);
    if (call && call.devices.get(socket.userId) !== socket.id) return;
    socket.leave(getCallRoom(normalizedChatId));
    untrackSocketCall(socket, normalizedChatId);

    if (!call) return;

    call.participants.delete(socket.userId);
    call.devices.delete(socket.userId);

    if (endedByHost || call.hostId === socket.userId || call.participants.size === 0) {
        for (const id of call.invited || []) {
            io.to('user:' + id).emit('groupCallEnded', { chatId: normalizedChatId, endedBy: socket.userId });
        }
        io.to(getCallRoom(normalizedChatId)).emit('groupCallEnded', {
            chatId: normalizedChatId,
            endedBy: socket.userId,
        });
        io.in(getCallRoom(normalizedChatId)).socketsLeave(getCallRoom(normalizedChatId));
        activeGroupCalls.delete(normalizedChatId);
        return;
    }

    io.to(getCallRoom(normalizedChatId)).emit('groupParticipantLeft', {
        chatId: normalizedChatId,
        userId: socket.userId,
    });
};

module.exports = (io, socket, onlineUsers) => {
    require('./directCalls').bindDirectCalls(io, socket, onlineUsers, serializeUser);

    socket.on('startGroupCall', async ({ chatId, callType = 'video' }) => {
        try {
            const normalizedChatId = chatId?.toString?.() || chatId;
            const chat = await getGroupChat(normalizedChatId, socket.userId);

            if (!chat) {
                socket.emit('callError', { error: 'Group chat not found' });
                return;
            }

            const existingCall = activeGroupCalls.get(normalizedChatId);
            if (existingCall) {
                if (existingCall.callType !== callType) {
                    return socket.emit('callError', { error: 'A group ' + existingCall.callType + ' call is already running' });
                }
                if (existingCall.devices.has(socket.userId) && existingCall.devices.get(socket.userId) !== socket.id) {
                    return socket.emit('callError', { error: 'Already joined on another device' });
                }
                existingCall.devices.set(socket.userId, socket.id);
                const wasParticipant = isCallParticipant(existingCall, socket.userId);
                const participantInfo = serializeUser(socket.user);
                existingCall.participants.set(socket.userId, serializeUser(socket.user));
                socket.join(getCallRoom(normalizedChatId));
                trackSocketCall(socket, normalizedChatId);
                socket.emit('groupCallJoined', {
                    chatId: normalizedChatId,
                    chatName: chat.groupName,
                    chatAvatar: chat.groupAvatar || '',
                    callType: existingCall.callType,
                    hostId: existingCall.hostId,
                    participants: [...existingCall.participants.values()],
                });

                if (!wasParticipant) {
                    socket.to(getCallRoom(normalizedChatId)).emit('groupParticipantJoined', {
                        chatId: normalizedChatId,
                        participant: participantInfo,
                        callType: existingCall.callType,
                    });
                }
                return;
            }

            const hostInfo = serializeUser(socket.user);
            const invited = new Set();
            activeGroupCalls.set(normalizedChatId, {
                invited,
                hostId: socket.userId,
                callType,
                participants: new Map([[socket.userId, hostInfo]]),
                devices: new Map([[socket.userId, socket.id]]),
            });

            socket.join(getCallRoom(normalizedChatId));
            trackSocketCall(socket, normalizedChatId);

            socket.emit('groupCallJoined', {
                chatId: normalizedChatId,
                chatName: chat.groupName,
                chatAvatar: chat.groupAvatar || '',
                callType,
                hostId: socket.userId,
                participants: [hostInfo],
            });

            const { blockedUsers } = await require('../models/User').findById(socket.userId).select('blockedUsers');
            const blocking = await require('../models/User').distinct('_id', { blockedUsers: socket.userId });
            if (activeGroupCalls.get(normalizedChatId)?.invited !== invited) return;
            const excluded = new Set([...blocking, ...blockedUsers, socket.userId].map(String));
            chat.participants
                .filter(participant => !excluded.has(String(participant._id)))
                .filter((participant) => participant._id.toString() !== socket.userId)
                .forEach((participant) => {
                    invited.add(String(participant._id));
                    emitToUser(io, onlineUsers, participant._id.toString(), 'incomingCall', {
                        callerId: socket.userId,
                        callerInfo: hostInfo,
                        callType,
                        isGroupCall: true,
                        chatId: normalizedChatId,
                        chatName: chat.groupName,
                        chatAvatar: chat.groupAvatar || '',
                    });
                });
        } catch (error) {
            console.error('Start group call error:', error);
            socket.emit('callError', { error: 'Failed to start group call' });
        }
    });

    socket.on('joinGroupCall', async ({ chatId }) => {
        try {
            const normalizedChatId = chatId?.toString?.() || chatId;
            const call = activeGroupCalls.get(normalizedChatId);
            if (!call) {
                socket.emit('callError', { error: 'This group call has already ended' });
                return;
            }

            const chat = await getGroupChat(normalizedChatId, socket.userId);
            if (!chat) {
                socket.emit('callError', { error: 'Group chat not found' });
                return;
            }

            const participantInfo = serializeUser(socket.user);
            if (activeGroupCalls.get(normalizedChatId) !== call || call.devices.has(socket.userId)) {
                return socket.emit('callError', { error: 'Call unavailable on this device' });
            }
            call.invited?.delete(socket.userId);
            socket.to('user:' + socket.userId).emit('groupCallEnded', { chatId: normalizedChatId });
            call.devices.set(socket.userId, socket.id);
            call.participants.set(socket.userId, participantInfo);
            socket.join(getCallRoom(normalizedChatId));
            trackSocketCall(socket, normalizedChatId);

            socket.emit('groupCallJoined', {
                chatId: normalizedChatId,
                chatName: chat.groupName,
                chatAvatar: chat.groupAvatar || '',
                callType: call.callType,
                hostId: call.hostId,
                participants: [...call.participants.values()],
            });

            socket.to(getCallRoom(normalizedChatId)).emit('groupParticipantJoined', {
                chatId: normalizedChatId,
                participant: participantInfo,
                callType: call.callType,
            });
        } catch (error) {
            console.error('Join group call error:', error);
            socket.emit('callError', { error: 'Failed to join group call' });
        }
    });

    socket.on('groupCallOffer', ({ chatId, targetUserId, offer }) => {
        const call = getActiveGroupCall(chatId);
        if (!call || call.devices.get(socket.userId) !== socket.id || !isCallParticipant(call, targetUserId)) {
            socket.emit('callError', { error: 'Invalid group call signaling request' });
            return;
        }

        io.to(call.devices.get(String(targetUserId))).emit('groupCallOffer', {
            chatId,
            offer,
            senderId: socket.userId,
            senderInfo: serializeUser(socket.user),
        });
    });

    socket.on('groupCallAnswer', ({ chatId, targetUserId, answer }) => {
        const call = getActiveGroupCall(chatId);
        if (!call || call.devices.get(socket.userId) !== socket.id || !isCallParticipant(call, targetUserId)) {
            socket.emit('callError', { error: 'Invalid group call signaling request' });
            return;
        }

        io.to(call.devices.get(String(targetUserId))).emit('groupCallAnswer', {
            chatId,
            answer,
            senderId: socket.userId,
            senderInfo: serializeUser(socket.user),
        });
    });

    socket.on('groupCallIceCandidate', ({ chatId, targetUserId, candidate }) => {
        const call = getActiveGroupCall(chatId);
        if (!call || call.devices.get(socket.userId) !== socket.id || !isCallParticipant(call, targetUserId)) {
            socket.emit('callError', { error: 'Invalid group call signaling request' });
            return;
        }

        io.to(call.devices.get(String(targetUserId))).emit('groupCallIceCandidate', {
            chatId,
            candidate,
            senderId: socket.userId,
        });
    });

    socket.on('leaveGroupCall', ({ chatId }) => {
        const call = getActiveGroupCall(chatId);
        if (call && !isCallParticipant(call, socket.userId)) {
            return;
        }
        leaveGroupCall({ io, socket, chatId });
    });

    socket.on('toggleMedia', ({ recipientId, chatId, type, enabled }) => {
        if (chatId) {
            const call = getActiveGroupCall(chatId);
            if (!call || call.devices.get(socket.userId) !== socket.id) {
                socket.emit('callError', { error: 'Invalid group call state' });
                return;
            }

            socket.to(getCallRoom(chatId)).emit('mediaToggled', {
                chatId,
                userId: socket.userId,
                type,
                enabled,
            });
            return;
        }

    });

    socket.on('disconnect', () => {
        if (!socket.data.groupCalls?.size) return;

        [...socket.data.groupCalls].forEach((chatId) => {
            leaveGroupCall({ io, socket, chatId });
        });
    });
};

module.exports.removeMember = (io, chatId, userId) => {
    const call = activeGroupCalls.get(chatId);
    if (!call) return;
    const socket = io.sockets.sockets.get(call.devices.get(userId));
    if (!socket) return;
    socket.emit('groupCallEnded', { chatId });
    leaveGroupCall({ io, socket, chatId });
};
