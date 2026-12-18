// server/src/middleware/rateLimiter.js
// Rate limiting for API endpoints

const rateLimit = require('express-rate-limit');

const { limiterStore } = require('../services/infrastructure');

// General IP burst limit. Recovery and login have separate strict budgets.
const apiLimiter = rateLimit({
    ...limiterStore('api'),
    windowMs: 60 * 1000,
    max: 180,
    message: { error: 'Too many requests, please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Stricter limit for auth endpoints
const authLimiter = rateLimit({
    ...limiterStore('auth'),
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,
    message: { error: 'Too many auth attempts, please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Very strict limit for OTP sending
const otpLimiter = rateLimit({
    ...limiterStore('otp'),
    windowMs: 10 * 60 * 1000, // 10 minutes
    max: 5,
    message: { error: 'Too many OTP requests, please wait before trying again.' },
    standardHeaders: true,
    legacyHeaders: false,
});

module.exports = { apiLimiter, authLimiter, otpLimiter };
