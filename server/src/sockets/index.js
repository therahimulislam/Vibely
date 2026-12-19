const { verifyAccessToken } = require('../services/tokenService');
const User = require('../models/User');
const { audience } = require('../services/privacy');
const chatHandler = require('./chatHandler');
const callHandler = require('./callHandler');

async function onlineSet(io, ids) {
    const found = new Set(ids.filter(id=>io.onlineUsers.has(id)));
    if (io.clustered) {
        const remote = await io.serverSideEmitWithAck('presenceQuery',ids);
        for (const matches of remote) for (const id of matches) found.add(id);
    }
    return found;
}

async function publishPresence(io, id, refresh = false) {
    const peers = await audience(id);
    const online = await onlineSet(io,[...peers,id]);
    if (online.has(id)) {
        io.to('user:'+id).emit('onlineUsers',{userIds:peers.filter(p=>online.has(p))});
    }
    if (!refresh) {
        for (const peer of peers) io.to('user:'+peer).emit(online.has(id)?'userOnline':'userOffline',{userId:id});
    }
}

function sessionError(code) {
    return Object.assign(new Error('Sign in again'), { data: { code } });
}

const initializeSocket = io => {
    const onlineUsers = new Map();
    io.onlineUsers = onlineUsers;
    io.hasUser = async id => (await onlineSet(io,[id])).has(id);
    if (io.clustered) io.on('presenceQuery',(ids,reply)=>reply(ids.filter(id=>onlineUsers.has(id))));
    const renewal = setInterval(()=>{
        if (io.closing) return clearInterval(renewal);
        callHandler.renew(io).catch(()=>console.error('Call lease renewal failed'));
    },30000);
    renewal.unref();
    io.use(async (socket, next) => {
        try {
            const claims = verifyAccessToken(socket.handshake.auth.token);
            delete socket.handshake.auth.token;
            const user = claims.sessionId && await User.findOne({
                _id: claims.userId, 'sessions._id': claims.sessionId,
            }).select('name username avatar');
            if (!user) return next(sessionError('SESSION_REVOKED'));
            socket.userId = String(user._id);
            socket.user = user;
            socket.data.sessionId = claims.sessionId;
            socket.data.exp = claims.exp;
            next();
        } catch (error) {
            if (error.name === 'TokenExpiredError') return next(sessionError('TOKEN_EXPIRED'));
            next(sessionError(error.name === 'JsonWebTokenError' ? 'INVALID_TOKEN' : 'SERVICE_UNAVAILABLE'));
        }
    });

    io.on('connection', socket => {
        const { userId, data } = socket;
        socket.join([`user:${userId}`, `session:${userId}:${data.sessionId}`]);
        let expiry;
        const scheduleExpiry = () => {
            clearTimeout(expiry);
            expiry = setTimeout(() => {
                socket.emit('tokenExpired');
                socket.disconnect(true);
            }, Math.max(0, data.exp * 1000 - Date.now()));
        };
        scheduleExpiry();
        let windowEnd = 0;
        let remaining = 0;
        socket.use(([event, payload], next) => {
            const now = Date.now();
            if (now >= data.exp * 1000) {
                socket.emit('tokenExpired');
                return socket.disconnect(true);
            }
            if (now >= windowEnd) {
                windowEnd = now + 10_000;
                remaining = 240;
            }
            if (--remaining < 0 || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
                return socket.disconnect(true);
            }
            next();
        });
        socket.on('renewSession', ({ token }) => {
            try {
                const next = verifyAccessToken(token);
                if (next.userId !== userId || next.sessionId !== data.sessionId) return;
                data.exp = next.exp;
                scheduleExpiry();
            } catch { /* The existing token still expires on schedule. */ }
        });

        const sockets = onlineUsers.get(userId) || new Set();
        sockets.add(socket.id);
        onlineUsers.set(userId, sockets);
        socket.on('disconnect', () => {
            clearTimeout(expiry);
            sockets.delete(socket.id);
            if (!sockets.size) {
                onlineUsers.delete(userId);
                if (!io.closing) publishPresence(io, userId).catch(() => {
                    if (!io.closing) console.error('Presence refresh failed');
                });
            }
        });
        chatHandler(io, socket, onlineUsers);
        callHandler(io, socket, onlineUsers);
        callHandler.deliverPendingCalls(io, socket).catch(() => console.error('Pending call delivery failed'));
        publishPresence(io, userId, sockets.size > 1).catch(() => console.error('Presence unavailable'));
    });
};

module.exports = { initializeSocket, publishPresence };
