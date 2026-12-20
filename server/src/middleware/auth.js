// server/src/middleware/auth.js
// JWT authentication middleware

const { verifyAccessToken } = require('../services/tokenService');
const deviceLocation = require('../services/deviceLocation');
const User = require('../models/User');

const authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Access denied. No token provided.' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = verifyAccessToken(token);

        const user = await User.findById(decoded.userId).select('+sessions');
        if (!user) {
            return res.status(401).json({ error: 'User not found.' });
        }

        if (!decoded.sessionId) return res.status(401).json({ code: 'SESSION_REVOKED', error: 'Please sign in again' });
        if (decoded.sessionId) {
            const activeSession = user.sessions?.find((session) => session._id.toString() === decoded.sessionId.toString());
            if (!activeSession) {
                return res.status(401).json({ error: 'Session has been revoked.', code: 'SESSION_REVOKED' });
            }

            const isStale = Date.now() - (activeSession.lastActive?.getTime() || 0) > 60_000;
            const loc = deviceLocation(deviceLocation.resolveClientIp(req));
            const isLocalOrPrivate = loc.location === 'Local device' || loc.location === 'Private network';
            const storedIpMissing = !activeSession.ip;
            const storedIsLocal = storedIpMissing || deviceLocation.isNonPublicIp(activeSession.ip);
            const shouldUpdateIp = Boolean(
                loc.ip && (
                    storedIpMissing
                    || (!isLocalOrPrivate && (storedIsLocal || loc.ip !== activeSession.ip || activeSession.location !== loc.location))
                )
            );
            if (isStale || shouldUpdateIp) {
                const updates = { 'sessions.$.lastActive': new Date() };
                if (shouldUpdateIp) {
                    updates['sessions.$.ip'] = loc.ip;
                    updates['sessions.$.location'] = loc.location;
                }
                await User.updateOne({ _id: user._id, 'sessions._id': activeSession._id }, { $set: updates });
            }
        }

        req.user = user;
        req.userId = user._id;
        req.sessionId = decoded.sessionId;
        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: 'Token expired.', code: 'TOKEN_EXPIRED' });
        }
        if (error.name === 'JsonWebTokenError') return res.status(401).json({ error: 'Invalid token.' });
        return res.status(503).json({ error: 'Session service unavailable' });
    }
};

module.exports = { authenticate };
