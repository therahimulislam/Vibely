// server/src/routes/messageRoutes.js
// Message routes

const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { authenticate } = require('../middleware/auth');
const encryptedOnly = (_req,res) => res.status(400).json({error:'An encrypted message is required. Update Vibely.'});

const location = require('../controllers/locationController');

router.use(authenticate);

router.post('/location', location.share);
router.get('/:id/location', location.read);
router.patch('/:id/location', location.update);
router.delete('/:id/location', location.stop);

router.post('/scheduled', encryptedOnly);
router.get('/scheduled/:chatId', messageController.getScheduledMessages);
router.delete('/scheduled/:id', messageController.deleteScheduledMessage);
router.patch('/scheduled/:id', encryptedOnly);
router.get('/pins/:chatId', messageController.getPinnedMessages);
router.get('/:id/info', messageController.getMessageInfo);
router.get('/:chatId/context/:id', messageController.messageContext);
router.get('/:chatId/search', messageController.searchMessages);
router.get('/:chatId', messageController.getMessages);
router.post('/poll', encryptedOnly);
router.post('/poll/:id/vote', messageController.votePoll);
router.post('/send', encryptedOnly);
router.post('/:id/view-once/open', messageController.openViewOnceMessage);
router.post('/:id/view-once/displayed', messageController.confirmViewOnce);
router.post('/:id/forward', encryptedOnly);
router.post('/:id/pin', messageController.togglePinMessage);
router.post('/:id/star', messageController.toggleStar);
router.patch('/seen', messageController.markAsSeen);
router.patch('/:id', encryptedOnly);
router.delete('/:id', messageController.deleteMessage);
router.post('/:id/react', messageController.addReaction);

module.exports = router;
