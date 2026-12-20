const { createHash } = require('node:crypto');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { sanitizeMessageForViewer } = require('../utils/messageVisibility');
const { ensureCanPostInGroup, getMessageExpiryForChat } = require('../utils/chatRules');
const { requireAccepted, senderOnly, canExchange } = require('./privacy');

const invalid = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const visible = userId => ({
    isDeleted: { $ne: true }, deletedFor: { $ne: userId },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
});

const populate = id => Message.findById(id)
    .populate('senderId', 'name username avatar')
    .populate('reactions.userId', 'name')
    .populate({
        path: 'replyTo',
        select: 'senderId text type inlineEncrypted fileUrl fileName publicId protectedMedia mediaFormat mediaResourceType createdAt isDeleted deletedFor expiresAt poll forwardedFrom viewOnce',
        populate: { path: 'senderId', select: 'name username avatar' },
    });

let transactions = false;
async function initializeDelivery() {
    // Wait for the unique index before accepting any transport retries.
    await Message.init();
    const hello = await Message.db.db.command({ hello: 1 });
    transactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
}

async function updateChatAfterMessage(chat, senderId, messageId, session = null) {
    const inc = {};
    for (const peer of chat.participants) {
        if (String(peer) !== String(senderId)) inc[`unreadCount.${peer}`] = 1;
    }
    const updated = await Chat.updateOne({
        _id: chat._id, participants: { $all: chat.participants, $size: chat.participants.length },
    }, {
        $inc: inc, $set: { deletedBy: [], archivedBy: [] },
        $max: { lastMessage: messageId },
    }, { session });
    if (!updated.matchedCount) throw invalid('Conversation changed. Please retry.', 409);
}

async function findCommitted(key, fingerprint) {
    const { senderId } = key;
    const previous = await Message.findOne(key).select('+intentHash');
    if (!previous) return null;
    if (previous.intentHash !== fingerprint) throw invalid('Message ID already used', 409);
    if (previous.deletedFor.includes(senderId) || (previous.expiresAt && previous.expiresAt <= new Date())) {
        throw invalid('Message is no longer available', 410);
    }
    return sanitizeMessageForViewer(await populate(previous._id), senderId);
}

// All transport retries share the same durable key. Old rows have no clientMessageId.
async function commit({ io, chat, senderId, payload, clientMessageId, fingerprint, scheduledMessageId, privateAtScheduling = false }) {
    const chatId = String(chat._id);
    const key = { senderId, chatId, clientMessageId };
    const saved = () => findCommitted(key, fingerprint);

    requireAccepted(chat);
    const existing = await saved();
    if (existing) return existing;
    if (chat.isGroup) await ensureCanPostInGroup(chat, senderId, {
        messageType: payload.type, skipSlowMode: !!scheduledMessageId,
    });
    if (payload.replyTo && !await Message.exists({ _id: payload.replyTo, chatId, ...visible(senderId) })) {
        throw invalid('Reply target is unavailable');
    }
    let message;
    const persist = async session => {
        const privateCopy = await senderOnly(chat, senderId, session) || privateAtScheduling;
        const excluded = privateCopy ? chat.participants.filter(id => String(id) !== String(senderId)) : [];
        message = new Message({
            ...payload, ...key, deletedFor: excluded, intentHash: fingerprint, expiresAt: getMessageExpiryForChat(chat),
        });
        if (privateCopy && payload.locationPoint) message.locationPoint.audience = [senderId];
        await message.save({ session });
        if (privateCopy) {
            // Never wake the other inbox, change its order, or restore an archived/deleted chat.
            await Chat.updateOne({ _id: chatId, participants: senderId }, {
                $max: { ['senderPreviews.' + senderId]: message._id },
                $pull: { deletedBy: senderId, archivedBy: senderId },
            }, { session, timestamps: false });
        } else {
            await updateChatAfterMessage(chat, senderId, message._id, session);
        }
    };
    try {
        if (transactions) await Message.db.transaction(persist);
        else await persist(null); // Local standalone MongoDB has no multi-document transactions.
    } catch (error) {
        if (error.code !== 11000) throw error;
        const duplicate = await saved();
        if (!duplicate) throw error;
        return duplicate;
    }
    if (!message.deletedFor.length) await require('./push').enqueue(message).catch(() => console.error('Push enqueue failed'));
    const hydrated = await populate(message._id);
    for (const peer of chat.participants) {
        if (message.deletedFor.includes(peer)) continue;
        const mine = String(peer) === String(senderId);
        io?.to(`user:${peer}`).emit(mine ? 'messageSent' : 'receiveMessage', {
            chatId, message: sanitizeMessageForViewer(hydrated, peer),
            ...(mine ? { tempId: clientMessageId, scheduledMessageId } : {}),
        });
    }
    return sanitizeMessageForViewer(hydrated, senderId);
}

function fingerprint(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function sendText(io, senderId, data) {
    const {chatId, clientMessageId} = data;
    if (typeof chatId !== 'string' || !/^[a-f0-9]{24}$/i.test(chatId)) throw invalid('Invalid conversation');
    const chat = await Chat.findOne({ _id: chatId, participants: senderId });
    if (!chat) throw invalid('Access denied', 403);
    requireAccepted(chat);
    if (!data.ciphertext || data.text !== undefined) throw invalid('Encrypted messages only');
    const payload = await require('./encryptedContent').messagePayload(chat, senderId, data);
    return commit({ io, chat, senderId, payload, clientMessageId, fingerprint: fingerprint(payload) });
}

async function confirmDelivery(io, readerId, chatId, messageIds) {
    if (typeof chatId !== 'string' || !Array.isArray(messageIds) || !messageIds.length || messageIds.length > 100 || messageIds.some(id => typeof id !== 'string')) return;
    const chat = await Chat.findOne({ _id: chatId, participants: readerId });
    if (!chat || !await canExchange(chat)) return;
    const conditions = {
        _id: { $in: messageIds }, chatId, senderId: { $ne: readerId }, ...visible(readerId),
        deliveredTo: { $ne: readerId },
    };
    const rows = await Message.find(conditions).select('senderId');
    if (!rows.length) return;
    await Message.updateMany({ ...conditions, _id: { $in: rows.map(row => row._id) } }, [
        { $set: {
            deliveredTo: { $setUnion: [{ $ifNull: ['$deliveredTo', []] }, [require('mongoose').Types.ObjectId.createFromHexString(String(readerId))]] },
            status: { $cond: [{ $eq: ['$status', 'sent'] }, 'delivered', '$status'] },
        } },
    ]);
    for (const row of rows) {
        io.to(`user:${row.senderId}`).emit('messageDelivered', { chatId, messageId: row._id, readerId });
    }
}

module.exports = { initializeDelivery, findCommitted, sendText, commit, updateChatAfterMessage, fingerprint, confirmDelivery, visible };
