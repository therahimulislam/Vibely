// server/src/services/authService.js
// Business logic for authentication operations

const { createHash, createHmac, randomInt } = require('node:crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { generateAccessToken, generateRefreshToken, verifyRefreshToken } = require('./tokenService');
const { sendOTPEmail } = require('./emailService');
const { OAuth2Client } = require('google-auth-library');
const UAParser = require('ua-parser-js');
const geoip = require('geoip-lite');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const OTP_EXPIRY_MS = 10 * 60 * 1000;
const GENERIC_VERIFICATION_MESSAGE = 'If an account needs verification, a code has been sent to the email provided.';
const PASSWORD_RESET_MESSAGE = 'If the address is registered, we will send a reset code.';
const digestToken = token => createHash('sha256').update(token).digest('hex');

const slugifyUsername = (value = '') => value
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 20);

const generateUniqueUsername = async (name, email) => {
    const emailPrefix = email?.split('@')[0] || '';
    const base = slugifyUsername(name) || slugifyUsername(emailPrefix) || `user${Date.now().toString().slice(-6)}`;

    let candidate = base;
    let counter = 0;

    while (await User.exists({ username: candidate })) {
        counter += 1;
        candidate = `${base.slice(0, Math.max(3, 20 - `${counter}`.length))}${counter}`;
    }

    return candidate;
};

const ensureUsername = async (user) => {
    if (user.username) return user.username;
    user.username = await generateUniqueUsername(user.name, user.email);
    await user.save();
    return user.username;
};

// Helper: Create and add session
const createSession = async (user, refreshToken, ip, userAgent, clientDeviceInfo = {}) => {
    const parser = new UAParser(userAgent);
    const result = parser.getResult();
    const geo = geoip.lookup(ip);

    // Prefer client device info if available
    const browserName = clientDeviceInfo.browserName || result.browser.name || 'Unknown';
    const browserVersion = clientDeviceInfo.browserVersion || result.browser.version || '';
    const osName = clientDeviceInfo.platformName || result.os.name || 'Unknown';
    const osVersion = clientDeviceInfo.osVersion || result.os.version || '';
    const deviceModel = clientDeviceInfo.model || (result.device.model ? `${result.device.vendor || ''} ${result.device.model}` : 'Desktop');

    const sessionPayload = {
        refreshToken: digestToken(refreshToken),
        browser: `${browserName} ${browserVersion}`.trim(),
        os: `${osName} ${osVersion}`.trim(),
        device: deviceModel.trim(),
        ip: ip || 'Unknown',
        location: geo ? `${geo.city || ''}, ${geo.country || ''}`.trim() : 'Unknown',
        lastActive: new Date(),
        deviceId: clientDeviceInfo.deviceId, // Persist device ID if sent
    };

    const existingSession = clientDeviceInfo.deviceId
        ? user.sessions.find((session) => session.deviceId && session.deviceId === clientDeviceInfo.deviceId)
        : null;

    if (existingSession) {
        Object.assign(existingSession, sessionPayload);
        await user.save();
        return existingSession;
    }

    user.sessions.push(sessionPayload);
    await user.save();
    return user.sessions[user.sessions.length - 1];
};

const generateOTP = () => String(randomInt(100000, 1000000));
const digestCode = (purpose, email, otp) => createHmac('sha256', process.env.JWT_SECRET)
    .update(JSON.stringify([purpose, email.toLowerCase(), String(otp)])).digest('hex');
const getOTPExpiry = () => new Date(Date.now() + OTP_EXPIRY_MS);

const setVerificationOTP = (user, otp) => {
    user.verificationOtp = digestCode('verify', user.email, otp);
    user.verificationOtpExpiry = getOTPExpiry();
    user.otp = user.otpExpiry = undefined;
};

// Register a new user
const signup = async ({ name, email, password }) => {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
        throw Object.assign(new Error('Email already registered'), { statusCode: 400 });
    }

    const username = await generateUniqueUsername(name, email);

    const otp = generateOTP();

    const user = await User.create({
        name,
        username,
        email,
        password,
        verificationOtp: digestCode('verify', email, otp),
        verificationOtpExpiry: getOTPExpiry(),
        isVerified: false,
    });

    // Send OTP email
    await sendOTPEmail(email, otp);

    return { message: 'Account created. Please verify your email with the OTP sent.', userId: user._id, username };
};

// Decouple account lookup and the mail relay from the public response.
const requestCode = (email, reset) => {
    const otp = generateOTP();
    const field = reset ? 'resetOtp' : 'verificationOtp';
    const query = reset ? { email } : { email, isVerified: false };
    User.updateOne(query, {
        $set: {
            [field]: digestCode(reset ? 'reset' : 'verify', email, otp),
            [field + 'Expiry']: getOTPExpiry(),
        },
        $unset: { otp: 1, otpExpiry: 1 },
    }).then(result => result.matchedCount && sendOTPEmail(email, otp))
        .catch(() => console.error('Code dispatch failed'));
    return { message: reset ? PASSWORD_RESET_MESSAGE : GENERIC_VERIFICATION_MESSAGE };
};

const sendOTP = email => requestCode(email, false);
const requestPasswordReset = email => requestCode(email, true);

const invalidCode = () => Object.assign(new Error('Invalid or expired code'), { statusCode: 400 });
const clearCodes = { verificationOtp: 1, verificationOtpExpiry: 1, otp: 1, otpExpiry: 1 };

const verifyOTP = async (email, otp, ip, userAgent, deviceId, deviceInfo) => {
    const clientDeviceInfo = { ...deviceInfo, deviceId };
    const user = await User.findOneAndUpdate({
        email, isVerified: false,
        verificationOtp: digestCode('verify', email, otp),
        verificationOtpExpiry: { $gt: new Date() },
    }, { $unset: clearCodes, $set: { isVerified: true } }, { new: true }).select('+sessions');
    if (!user) throw invalidCode();
    await ensureUsername(user);

    const refreshToken = generateRefreshToken(user._id);
    const session = await createSession(user, refreshToken, ip, userAgent, clientDeviceInfo);
    const accessToken = generateAccessToken(user._id, session._id);

    return { user: user.toJSON(), accessToken, refreshToken };
};

// Reset password with OTP
const resetPasswordWithOTP = async (email, otp, newPassword) => {
    // Query updates bypass the model's password pre-save hook.
    const password = await bcrypt.hash(newPassword, 12);
    const user = await User.findOneAndUpdate({
        email, resetOtp: digestCode('reset', email, otp), resetOtpExpiry: { $gt: new Date() },
    }, {
        $set: { password, isVerified: true, sessions: [] },
        $unset: { ...clearCodes, resetOtp: 1, resetOtpExpiry: 1 },
        $inc: { __v: 1 },
    }).select('_id');
    if (!user) throw invalidCode();
    return { userId: user._id, message: 'Password reset successful. You can now sign in.' };
};

// Login with email and password
const login = async (email, password, ip, userAgent, deviceId, deviceInfo) => {
    const clientDeviceInfo = { ...deviceInfo, deviceId };
    const user = await User.findOne({ email }).select('+password +sessions');
    if (!user) {
        throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 });
    }

    if (!user.password) {
        throw Object.assign(new Error('Please login with Google'), { statusCode: 401 });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
        throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 });
    }

    if (!user.isVerified) {
        const otp = generateOTP();
        setVerificationOTP(user, otp);
        await user.save();
        await sendOTPEmail(email, otp);
        throw Object.assign(new Error('Email not verified. New OTP sent.'), { statusCode: 403, needsVerification: true });
    }

    await ensureUsername(user);
    const refreshToken = generateRefreshToken(user._id);
    const session = await createSession(user, refreshToken, ip, userAgent, clientDeviceInfo);
    const accessToken = generateAccessToken(user._id, session._id);

    return { user: user.toJSON(), accessToken, refreshToken };
};

// Google OAuth
const googleAuth = async (credential, ip, userAgent, deviceId, deviceInfo) => {
    if (!process.env.GOOGLE_CLIENT_ID) {
        throw Object.assign(new Error('Google sign-in is not configured on the server'), { statusCode: 500 });
    }

    const clientDeviceInfo = { ...deviceInfo, deviceId };
    // ... (google verify)
    const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
    });

    const { sub: googleId, name, email, picture } = ticket.getPayload();

    let user = await User.findOne({ $or: [{ googleId }, { email }] }).select('+sessions');

    if (user) {
        if (!user.googleId) {
            user.googleId = googleId;
            user.avatar = user.avatar || picture;
        }
        user.isVerified = true;
    } else {
        const username = await generateUniqueUsername(name, email);
        user = new User({
            name,
            username,
            email,
            googleId,
            avatar: picture,
            isVerified: true,
        });
    }

    await ensureUsername(user);
    await user.save();

    const refreshToken = generateRefreshToken(user._id);
    const session = await createSession(user, refreshToken, ip, userAgent, clientDeviceInfo);
    const accessToken = generateAccessToken(user._id, session._id);

    return { user: user.toJSON(), accessToken, refreshToken };
};

// Refresh access token
const refreshAccessToken = async (refreshToken) => {
    const decoded = verifyRefreshToken(refreshToken);
    const user = await User.findById(decoded.userId).select('+sessions');

    if (!user) {
        throw Object.assign(new Error('User not found'), { statusCode: 401 });
    }

    const hash = digestToken(refreshToken);
    // Accept legacy tokens until their existing seven-day expiry.
    const session = user.sessions.find(s => s.refreshToken === hash || s.refreshToken === refreshToken);
    if (!session) {
        throw Object.assign(new Error('Invalid refresh token'), { statusCode: 401 });
    }

    const active = await User.updateOne({
        _id: user._id, sessions: { $elemMatch: { _id: session._id, refreshToken: session.refreshToken } },
    }, { $set: { 'sessions.$.lastActive': new Date() } });
    if (!active.matchedCount) throw Object.assign(new Error('Session revoked'), { statusCode: 401 });

    const accessToken = generateAccessToken(user._id, session._id);
    return { accessToken };
};

// Get active sessions
const getSessions = async (userId, currentSessionId) => {
    const user = await User.findById(userId).select('+sessions');
    return user.sessions.map(s => ({
        _id: s._id,
        device: s.device,
        browser: s.browser,
        os: s.os,
        ip: s.ip,
        location: s.location,
        lastActive: s.lastActive,
        isCurrent: currentSessionId ? s._id.toString() === currentSessionId.toString() : false
    }));
};

const revokeSession = (userId, sessionId) => User.updateOne(
    { _id: userId }, { $pull: { sessions: { _id: sessionId } }, $inc: { __v: 1 } }
);
const revokeAllOtherSessions = (userId, sessionId) => User.updateOne(
    { _id: userId, 'sessions._id': sessionId },
    { $pull: { sessions: { _id: { $ne: sessionId } } }, $inc: { __v: 1 } }
);

module.exports = {
    signup,
    sendOTP,
    requestPasswordReset,
    verifyOTP,
    resetPasswordWithOTP,
    login,
    googleAuth,
    refreshAccessToken,
    getSessions,
    logout: revokeSession,
    revokeSession,
    revokeAllOtherSessions
};
