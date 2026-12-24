// server/src/controllers/authController.js
// Authentication controller - handles HTTP auth requests

const authService = require('../services/authService');
const deviceLocation = require('../services/deviceLocation');
const clearPush = async filter => {
    // Delivery also requires a live session if cleanup races a worker.
    await require('../models/Push').Subscription.deleteMany(filter)
        .catch(()=>console.error('Push subscription cleanup failed'));
};
const endSessions = (req, target) => {
    const io = req.app.get('io');
    if (!io) return;
    const rooms = target(io);
    rooms.emit('sessionRevoked');
    rooms.disconnectSockets(true);
};
const revokeEvicted = async (req, userId, evictedSessionIds) => {
    for (const sessionId of evictedSessionIds || []) {
        endSessions(req, io => io.in(`session:${userId}:${sessionId}`));
        await clearPush({ user: userId, session: sessionId });
    }
};

// POST /api/auth/signup
exports.signup = async (req, res) => {
    try {
        const result = await authService.signup(req.body);
        res.status(201).json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/send-otp
exports.sendOTP = async (req, res) => {
    try {
        const result = await authService.sendOTP(req.body.email);
        res.json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/forgot-password
exports.forgotPassword = async (req, res) => {
    try {
        const result = await authService.requestPasswordReset(req.body.email);
        res.json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/verify-otp
exports.verifyOTP = async (req, res) => {
    try {
        const { email, otp, deviceId, deviceInfo } = req.body;
        const ip = deviceLocation.resolveClientIp(req);
        const userAgent = req.headers['user-agent'];
        const { evictedSessionIds, ...result } = await authService.verifyOTP(email, otp, ip, userAgent, deviceId, deviceInfo);
        await revokeEvicted(req, result.user._id, evictedSessionIds);
        res.json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/reset-password
exports.resetPassword = async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;
        const { userId, message } = await authService.resetPasswordWithOTP(email, otp, newPassword);
        endSessions(req, io => io.in(`user:${userId}`));
        await clearPush({user:userId});
        res.json({ message });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/login
exports.login = async (req, res) => {
    try {
        const { email, password, deviceId, deviceInfo } = req.body;
        const ip = deviceLocation.resolveClientIp(req);
        const userAgent = req.headers['user-agent'];
        const { evictedSessionIds, ...result } = await authService.login(email, password, ip, userAgent, deviceId, deviceInfo);
        await revokeEvicted(req, result.user._id, evictedSessionIds);
        res.json(result);
    } catch (error) {
        const response = { error: error.message };
        if (error.needsVerification) response.needsVerification = true;
        res.status(error.statusCode || 500).json(response);
    }
};

// POST /api/auth/google
exports.googleAuth = async (req, res) => {
    try {
        const { credential, deviceId, deviceInfo } = req.body;
        const ip = deviceLocation.resolveClientIp(req);
        const userAgent = req.headers['user-agent'];
        const { evictedSessionIds, ...result } = await authService.googleAuth(credential, ip, userAgent, deviceId, deviceInfo, req.body.termsAccepted);
        await revokeEvicted(req, result.user._id, evictedSessionIds);
        res.json(result);
    } catch (error) {
        if (error.code === 'TERMS_REQUIRED') {
            return res.status(400).json({ error: error.message, code: error.code });
        }
        res.status(error.statusCode || 500).json({ error: error.message });
    }
};

// POST /api/auth/refresh
exports.refreshToken = async (req, res) => {
    try {
        const { refreshToken } = req.body;
        const result = await authService.refreshAccessToken(refreshToken);
        res.json(result);
    } catch (error) {
        if (error.statusCode === 401 || ['TokenExpiredError','JsonWebTokenError'].includes(error.name)) {
            return res.status(401).json({ error: 'Invalid refresh token' });
        }
        res.status(503).json({ error: 'Session service unavailable' });
    }
};

// GET /api/auth/me
exports.getMe = async (req, res) => {
    try {
        await authService.ensureUsername(req.user);
        res.set('Cache-Control', 'private, no-store');
        res.json({ user: req.user });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// GET /api/auth/sessions
exports.getSessions = async (req, res) => {
    try {
        const sessions = await authService.getSessions(req.user._id, req.sessionId);
        res.json({ sessions });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// POST /api/auth/logout
exports.logout = async (req, res) => {
    try {
        await authService.logout(req.userId, req.sessionId);
        endSessions(req, io => io.in(`session:${req.userId}:${req.sessionId}`));
        await clearPush({user:req.userId,session:req.sessionId});
        res.json({ message: 'Logged out' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// DELETE /api/auth/sessions/:sessionId
exports.revokeSession = async (req, res) => {
    try {
        const { sessionId } = req.params;
        await authService.revokeSession(req.user._id, sessionId);
        endSessions(req, io => io.in(`session:${req.userId}:${sessionId}`));
        await clearPush({user:req.userId,session:sessionId});
        res.json({ message: 'Session revoked' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// DELETE /api/auth/sessions
exports.revokeAllOtherSessions = async (req, res) => {
    try {
        await authService.revokeAllOtherSessions(req.userId, req.sessionId);
        endSessions(req, io => io.in(`user:${req.userId}`).except(`session:${req.userId}:${req.sessionId}`));
        await clearPush({user:req.userId,session:{$ne:req.sessionId}});
        res.json({ message: 'All other sessions revoked' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
