const { randomUUID } = require('node:crypto');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { commit, fingerprint, visible } = require('../services/messageDelivery');
const { assertDirectAccess, isBlocked, requireAccepted } = require('../services/privacy');

const durations = new Set([10, 30, 60, 480, 720, 1440]);
const leaseMs = 120000;
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };

function handler(action) {
    return async (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        try {
            if (req.params.id && !validId(req.params.id)) fail(404, 'Location unavailable');
            await action(req, res);
        } catch (error) {
            if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
            next(error);
        }
    };
}

async function coordinates(chat, body) {
    const {validEnvelope, directory, envelopeFields} = require('../services/encryptedContent');
    if (!validEnvelope(body.envelope, await directory(chat), 6 * 1024 ** 2)) fail(400, 'Encrypted coordinates required');
    return {envelope:envelopeFields(body.envelope), sampledAt:new Date()};
}

function validUntil(end) {
    return new Date(Math.min(end.getTime(), Date.now() + leaseMs));
}

exports.share = handler(async (req, res) => {
    const { chatId, minutes } = req.body;
    if (!validId(chatId) || (minutes !== 0 && !durations.has(minutes))) fail(400, 'Invalid sharing options');
    const chat = await Chat.findOne({ _id: chatId, participants: req.userId });
    if (!chat) fail(403, 'Conversation unavailable');
    if (chat.isGroup) await require('../utils/chatRules').ensureCanPostInGroup(chat,req.userId,{messageType:'location'});
    else requireAccepted(chat);
    const locationPoint = { ...await coordinates(chat, req.body), audience: chat.participants };
    const liveUntil = minutes ? new Date(Date.now() + minutes * 60000) : undefined;
    if (liveUntil) locationPoint.validUntil = validUntil(liveUntil);
    const payload = { type: 'location', text: minutes ? 'Live location' : 'Shared location', liveUntil, locationPoint };
    const message = await commit({
        io: req.app.get('io'), chat, senderId: req.userId, payload, clientMessageId: randomUUID(),
        fingerprint: fingerprint({ chatId, minutes }),
    });
    res.status(201).json({ message });
});

async function access(req) {
    const message = await Message.findOne({ _id: req.params.id, type: 'location', ...visible(req.userId) })
        .select('chatId senderId liveUntil deletedFor +locationPoint');
    if (!message) fail(404, 'Location unavailable');
    const chat = await Chat.findOne({ _id: message.chatId, participants: req.userId });
    if (!chat) fail(403, 'Location unavailable');
    if (String(message.senderId) !== String(req.userId)) await assertDirectAccess(chat);
    // A new group member cannot read a point shared before they joined.
    if (message.locationPoint && !message.locationPoint.audience.includes(req.userId)) fail(403, 'Location unavailable');
    if (chat.isGroup && (!chat.participants.includes(message.senderId) ||
        (String(message.senderId) !== String(req.userId) && await isBlocked(req.userId, message.senderId)))) {
        fail(403, 'Location unavailable');
    }
    return { chat, message };
}

exports.read = handler(async (req, res) => {
    const { message } = await access(req);
    const point = message.locationPoint;
    const now = new Date();
    if (!point || (message.liveUntil && (message.liveUntil <= now || !(point.validUntil > now) ||
        message.deletedFor.includes(message.senderId)))) {
        return res.json({ ended: true });
    }
    const { latitude, longitude, accuracy, sampledAt, validUntil } = point;
    res.json({ envelope:point.envelope, latitude, longitude, accuracy, sampledAt, validUntil, liveUntil: message.liveUntil });
});

// The event is just an invalidation. Every reader must still pass access() on refresh.
function changed(req, chat, message, ended = false) {
    const io = req.app.get('io');
    for (const id of chat?.participants || []) {
        if (message.locationPoint?.audience.includes(id) && !message.deletedFor?.includes(id)) {
            io?.to('user:' + id).emit('locationChanged', { messageId: String(message._id), ended });
        }
    }
}

exports.update = handler(async (req, res) => {
    const { chat, message } = await access(req);
    if (String(message.senderId) !== String(req.userId)) fail(403, 'Only the sender can update a location');
    if (!message.liveUntil) fail(400, 'A fixed location cannot be changed');
    if (!(message.locationPoint?.validUntil > new Date()) || !(message.liveUntil > new Date())) fail(410, 'Location sharing ended');
    if (chat.isGroup && chat.participants.some(id => !message.locationPoint.audience.includes(id))) fail(409, 'The location audience changed.');
    if (!chat.isGroup && message.locationPoint.audience.length > 1) await assertDirectAccess(chat);
    const point = { ...await coordinates(chat, req.body), audience: message.locationPoint?.audience,
        validUntil: validUntil(message.liveUntil) };
    const now = new Date();
    // Compare at write time as a stop or deletion can race the last GPS fix.
    const result = await Message.updateOne({
        _id: message._id, senderId: req.userId, ...visible(req.userId),
        liveUntil: { $gt: now }, 'locationPoint.validUntil': { $gt: now },
    }, { $set: { locationPoint: point } }, { timestamps: false });
    if (!result.matchedCount) fail(410, 'Location sharing ended');
    changed(req, chat, message);
    res.json({ validUntil: point.validUntil });
});

exports.stop = handler(async (req, res) => {
    // The sender can revoke access even after leaving, blocking or clearing a chat.
    const message = await Message.findOneAndUpdate({
        _id: req.params.id, type: 'location', senderId: req.userId, liveUntil: { $exists: true },
    }, { $unset: { locationPoint: 1 } }, { timestamps: false }).select('chatId +locationPoint');
    if (!message) fail(404, 'Live location unavailable');
    changed(req, await Chat.findById(message.chatId).select('participants'), message, true);
    res.json({ ended: true });
});
