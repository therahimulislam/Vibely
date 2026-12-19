const User = require('../models/User');
const Chat = require('../models/Chat');

async function isBlocked(a, b) {
    return !!(await User.exists({ $or: [
        { _id: a, blockedUsers: b },
        { _id: b, blockedUsers: a },
    ] }));
}

function requireAccepted(chat) {
    if (!chat.isGroup && !chat.isSavedMessages && chat.requestStatus !== 'accepted') {
        throw Object.assign(new Error('Wait for this chat request to be accepted'), {statusCode:403});
    }
}

async function canExchange(chat) {
    requireAccepted(chat);
    return chat.isGroup || chat.isSavedMessages || chat.participants.length !== 2 || !await isBlocked(...chat.participants);
}

async function assertDirectAccess(chat) {
    if (!await canExchange(chat)) {
        throw Object.assign(new Error('Direct messaging is unavailable'), { statusCode: 403 });
    }
}

// Only the person who chose Block must unblock before sending. For the
// other direction, keep the normal encrypted send acknowledgement private.
async function senderOnly(chat, senderId, session = null) {
    requireAccepted(chat);
    if (chat.isGroup || chat.isSavedMessages || chat.participants.length !== 2) return false;
    const peer = chat.participants.find(id => String(id) !== String(senderId));
    const blocks = await User.find({ $or: [
        { _id: senderId, blockedUsers: peer },
        { _id: peer, blockedUsers: senderId },
    ] }).select('_id').session(session).lean();
    if (blocks.some(row => String(row._id) === String(senderId))) {
        throw Object.assign(Error('Unblock this contact to send a message.'), { statusCode: 403 });
    }
    return blocks.length > 0;
}

// Presence is reciprocal, limited to accepted conversations, and opt-out.
async function audience(id) {
    const self = await User.findById(id).select('blockedUsers hidePresence').lean();
    if (!self || self.hidePresence) return [];
    const peers = await Chat.distinct('participants', {
        participants: id, isGroup: false, requestStatus: 'accepted',
    });
    const ids = await User.distinct('_id', {
        _id: { $in: peers, $nin: [id, ...(self.blockedUsers || [])] },
        blockedUsers: { $ne: id }, hidePresence: { $ne: true },
    });
    return ids.map(String);
}

module.exports = { requireAccepted, isBlocked, canExchange, assertDirectAccess, senderOnly, audience };
