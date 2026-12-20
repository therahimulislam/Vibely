// server/src/routes/userRoutes.js
// User routes

const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');
const upload = require('../middleware/upload');

const privacy = require('../controllers/privacyController');
const rateLimit = require('express-rate-limit');
router.use(authenticate);
router.use('/wallpapers', require('./wallpapers'));
router.put('/privacy/presence', privacy.presence);
router.put('/:id/block', privacy.setBlock);
router.delete('/:id/block', privacy.setBlock);
router.post('/:id/report', rateLimit({ windowMs: 60000, max: 5 }), privacy.report);
router.get('/moderation/reports', privacy.reviewAccess, privacy.queue);
router.patch('/moderation/reports/:id', privacy.reviewAccess, privacy.review);

router.get('/', userController.getUsers);
router.get('/contacts/list', userController.getContacts);
router.post('/contacts/:id', userController.addContact);
router.delete('/contacts/:id', userController.removeContact);
router.put('/chat-folders', userController.updateChatFolders);
router.put('/chat-notifications', userController.updateChatNotifications);
router.put('/chat-draft', (_req,res) => res.status(400).json({error:'Keep drafts on this device.'}));
router.get('/:id', userController.getUserById);
router.put('/profile', upload.single('avatar'), userController.updateProfile);

module.exports = router;
