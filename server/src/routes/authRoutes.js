// server/src/routes/authRoutes.js
// Authentication routes

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { validateSignup, validateLogin, validateOTP, validateResetPassword } = require('../middleware/validate');
const { authLimiter, otpLimiter } = require('../middleware/rateLimiter');

const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const emailInput = [
    body('email').isString().trim().isEmail().normalizeEmail(),
    (req, res, next) => validationResult(req).isEmpty() ? next() : res.status(400).json({ error: 'Invalid email' }),
];
const accountLimit = max => rateLimit({
    ...require('../services/infrastructure').limiterStore('account-'+max),
    windowMs: 10 * 60 * 1000, max,
    keyGenerator: req => req.body.email,
    message: { error: 'Too many code attempts. Try again later.' },
});
const requestLimit = accountLimit(5);
const verifyLimit = accountLimit(8);

router.post('/signup', authLimiter, validateSignup, authController.signup);
router.post('/send-otp', otpLimiter, emailInput, requestLimit, authController.sendOTP);
router.post('/forgot-password', otpLimiter, emailInput, requestLimit, authController.forgotPassword);
router.post('/verify-otp', authLimiter, validateOTP, verifyLimit, authController.verifyOTP);
router.post('/reset-password', authLimiter, validateResetPassword, verifyLimit, authController.resetPassword);
router.post('/login', authLimiter, validateLogin, authController.login);
router.post('/google', authLimiter, authController.googleAuth);
router.post('/refresh', authController.refreshToken);
router.get('/me', authenticate, authController.getMe);
router.get('/sessions', authenticate, authController.getSessions);
router.post('/logout', authenticate, authController.logout); // Updated to use POST and auth
router.delete('/sessions/:sessionId', authenticate, authController.revokeSession);
router.delete('/sessions', authenticate, authController.revokeAllOtherSessions);

module.exports = router;
