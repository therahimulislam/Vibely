// server/src/middleware/validate.js
// Request validation middleware using express-validator

const { body, validationResult } = require('express-validator');

// Check for validation errors
const handleValidation = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array().map((e) => e.msg) });
    }
    next();
};

// Validation rules
const newPassword = field => body(field)
    .isString().withMessage('Password is required').bail()
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters').bail()
    .matches(/[0-9]/).withMessage('Password must include at least one number');

const validateSignup = [
    body('name').trim().notEmpty().withMessage('Name is required').isLength({ min: 2, max: 50 }).withMessage('Name must be 2-50 characters'),
    body('email').isString().trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    newPassword('password'),
    handleValidation,
];

const validateLogin = [
    body('email').isString().trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    body('password').isString().notEmpty().withMessage('Password is required'),
    handleValidation,
];

const validateOTP = [
    body('email').isString().trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    body('otp').isString().matches(/^\d{6}$/).withMessage('OTP must be 6 digits'),
    handleValidation,
];

const validateResetPassword = [
    body('email').isString().trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    body('otp').isString().matches(/^\d{6}$/).withMessage('OTP must be 6 digits'),
    newPassword('newPassword'),
    handleValidation,
];

const validateMessage = [
    body('chatId').notEmpty().withMessage('Chat ID is required'),
    handleValidation,
];

module.exports = { validateSignup, validateLogin, validateOTP, validateResetPassword, validateMessage };
