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

async function assertDirectAccess(chat) {
    requireAccepted(chat);
    if (!chat.isGroup && chat.participants.length === 2 && await isBlocked(...chat.participants)) {
        throw Object.assign(new Error('Direct messaging is unavailable'), { statusCode: 403 });
    }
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

module.exports = { requireAccepted, isBlocked, assertDirectAccess, audience };
