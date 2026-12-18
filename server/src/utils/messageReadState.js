const Message = require('../models/Message');
const { sameId } = require('./messageVisibility');

const EDIT_WINDOW_MS = 15 * 60 * 1000;

const getVisibleUnreadConditions = (chatId, readerId, senderId = null, now = new Date()) => ({
    chatId,
    senderId: senderId ? senderId : { $ne: readerId },
    isDeleted: { $ne: true },
    deletedFor: { $ne: readerId },
    'seenBy.userId': { $ne: readerId },
    $or: [
        { expiresAt: null },
        { expiresAt: { $gt: now } },
    ],
});

const canEditMessage = (message) => {
    if (!message || message.isDeleted || message.type !== 'text') return false;
    const createdAt = new Date(message.createdAt).getTime();
    if (Number.isNaN(createdAt)) return false;
    return Date.now() - createdAt <= EDIT_WINDOW_MS;
};

const markMessagesAsSeenForReader = async ({ chatId, readerId, last }) => {
    const seenAt = new Date();
    const filter = {
        ...getVisibleUnreadConditions(chatId, readerId, null, seenAt),
        $and: [{ $or: [
            { createdAt: { $lt: last.createdAt } },
            { createdAt: last.createdAt, _id: { $lte: last._id } },
        ] }],
    };
    const rows = await Message.find(filter).select('senderId').lean();
    if (rows.length) {
        await Message.updateMany({ ...filter, _id: { $in: rows.map(m => m._id) } }, {
            $set: { status: 'seen' }, $addToSet: { deliveredTo: readerId },
            $push: { seenBy: { userId: readerId, seenAt } },
        });
    }
    return rows;
};

module.exports = {
    EDIT_WINDOW_MS,
    canEditMessage,
    markMessagesAsSeenForReader,
};
