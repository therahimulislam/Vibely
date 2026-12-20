const { Types } = require('mongoose');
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

// A read can be the first delivery confirmation. Keep earlier acknowledgements
// intact, including legacy deliveries whose exact time was never recorded.
function deliveryFields(readerId, at) {
    const id = new Types.ObjectId(String(readerId));
    const prior = { $ifNull: ['$deliveredTo', []] };
    const path = 'deliveryTimes.' + id;
    return {
        deliveredTo: { $setUnion: [prior, [id]] },
        [path]: { $cond: [{ $in: [id, prior] }, '$' + path, at] },
    };
}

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
        await Message.updateMany({ ...filter, _id: { $in: rows.map(m => m._id) } }, [
            { $set: {
                status: 'seen',
                ...deliveryFields(readerId, seenAt),
                seenBy: { $concatArrays: [{ $ifNull: ['$seenBy', []] }, [{
                    userId: new Types.ObjectId(String(readerId)), seenAt,
                }]] },
            } },
        ]);
    }
    return rows;
};

module.exports = {
    deliveryFields,
    EDIT_WINDOW_MS,
    canEditMessage,
    markMessagesAsSeenForReader,
};
