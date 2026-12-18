// server/src/services/tokenService.js
// JWT token generation and verification

const jwt = require('jsonwebtoken');

const { ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_EXPIRY } = require('../utils/constants');

const generateAccessToken = (userId, sessionId, sessionExpiry = Infinity) => {
    // A renewal in the last 15 minutes must not extend the signed-in window.
    const exp = Math.min(Math.floor(Date.now() / 1000) + ACCESS_TOKEN_SECONDS, sessionExpiry);
    return jwt.sign({ userId, sessionId, exp }, process.env.JWT_SECRET);
};

const generateRefreshToken = (userId) => {
    return jwt.sign({ userId }, process.env.REFRESH_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRY, jwtid: require('node:crypto').randomUUID() });
};

const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
};

const verifyRefreshToken = (token) => {
    return jwt.verify(token, process.env.REFRESH_SECRET, { algorithms: ['HS256'] });
};

module.exports = {
    generateAccessToken,
    generateRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
};
