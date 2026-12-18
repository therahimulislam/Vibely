const Chat = require('../models/Chat');
const { isBlocked } = require('../services/privacy');

const calls = new Map();
function end(call, reason = 'callEnded') {
    clearTimeout(call.timer);
    calls.delete(call.id);
    call.io.to(call.socket).to(`user:${call.to}`).emit(reason, { callId: call.id });
}

function stopBetween(a, b) {
    for (const call of calls.values()) {
        if ([a,b].includes(call.from) && [a,b].includes(call.to)) end(call);
    }
}

function bindDirectCalls(io, socket, onlineUsers, profile) {
    const from = socket.userId;
    const unavailable = () => socket.emit('callError', { error: 'Call unavailable' });
    socket.on('callUser', async ({ callId, recipientId: to, offer, callType }) => {
        if (!/^[a-f0-9-]{36}$/i.test(callId) || !/^[a-f0-9]{24}$/i.test(to) || to === from ||
            !offer || calls.has(callId) || [...calls.values()].some(c => c.from === from)) return unavailable();
        const call = { id: callId, io, from, to, socket: socket.id, early: [] };
        calls.set(callId, call);
        try {
            const accepted = await Chat.exists({
                isGroup: false, requestStatus: 'accepted', participants: { $all: [from, to], $size: 2 },
            });
            if (!accepted || await isBlocked(from, to) || !onlineUsers.has(to)) {
                calls.delete(callId);
                return unavailable();
            }
            if (calls.get(callId) !== call || !socket.connected) return;
            call.timer = setTimeout(() => end(call), 45000);
            io.to(`user:${to}`).emit('incomingCall', {
                callerId: from, callerInfo: profile(socket.user), callId, offer,
                callType: callType === 'audio' ? 'audio' : 'video', isGroupCall: false,
            });
        } catch {
            calls.delete(callId);
            unavailable();
        }
    });
    socket.on('answerCall', ({ callId, answer }) => {
        const call = calls.get(callId);
        if (!call?.timer || call.to !== from || call.answerer) return;
        call.answerer = socket.id;
        clearTimeout(call.timer);
        socket.to(`user:${from}`).emit('callEnded', { callId });
        io.to(call.socket).emit('callAnswered', { callId, answer, responderId: from });
        for (const candidate of call.early) socket.emit('iceCandidate', { callId, candidate, senderId: call.from });
        call.early = [];
    });
    for (const event of ['rejectCall', 'endCall', 'iceCandidate', 'toggleMedia']) {
        socket.on(event, ({ callId, candidate, type, enabled, chatId }) => {
            if (chatId) return;
            const call = calls.get(callId);
            if (!call) return;
            const caller = call.socket === socket.id;
            if (!caller && (call.to !== from || (call.answerer && call.answerer !== socket.id))) return;
            if (event === 'endCall') return end(call);
            if (event === 'rejectCall') {
                if (!caller && !call.answerer) end(call, 'callRejected');
                return;
            }
            if (!call.answerer) {
                if (caller && event === 'iceCandidate' && call.early.length < 80) call.early.push(candidate);
                return;
            }
            const peer = caller ? call.answerer : call.socket;
            if (event === 'iceCandidate') io.to(peer).emit(event, { callId, candidate, senderId: from });
            else io.to(peer).emit('mediaToggled', { callId, type, enabled, userId: from });
        });
    }
    socket.on('disconnect', () => {
        for (const call of calls.values()) {
            if (call.socket === socket.id || call.answerer === socket.id) end(call);
        }
    });
}
module.exports = { bindDirectCalls, stopBetween };
