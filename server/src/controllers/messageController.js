// server/src/controllers/messageController.js
// Message controller - send, retrieve, edit, delete, react

const Message = require('../models/Message');
const ScheduledMessage = require('../models/ScheduledMessage');
const Chat = require('../models/Chat');
const { uploadFile, deleteImage } = require('../services/cloudinaryService');
const fs = require('fs');
const { randomUUID, createHash } = require('crypto');
const {
    sanitizeMessageForViewer,
    sanitizeMessagesForViewer,
    sameId,
} = require('../utils/messageVisibility');
const {
    ensureCanPostInGroup,
    getMessageExpiryForChat,
    isGroupAdmin,
} = require('../utils/chatRules');
const {
    EDIT_WINDOW_MS,
    canEditMessage,
    markMessagesAsSeenForReader,
} = require('../utils/messageReadState');

const MESSAGE_SENDER_FIELDS = 'name avatar username';
const REPLY_PREVIEW_FIELDS = 'text type inlineEncrypted fileUrl fileName publicId protectedMedia mediaFormat mediaResourceType createdAt isDeleted poll forwardedFrom viewOnce expiresAt deletedFor';
const URL_PATTERN = /(https?:\/\/|www\.)/i;
const cleanupTempFile = (filePath) => {
    if (filePath) {
        fs.unlink(filePath, () => { });
    }
};
const escapeRegExp = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const getMediaResourceType = (messageType = 'image') => {
    if (messageType === 'document') return 'raw';
    if (messageType === 'video' || messageType === 'audio') return 'video';
    return 'image';
};
const getExpiryVisibilityCondition = (now = new Date()) => ({
    $or: [
        { expiresAt: null },
        { expiresAt: { $gt: now } },
    ],
});
const getVisibleMessageConditions = (userId, now = new Date()) => ({
    deletedFor: { $ne: userId },
    ...getExpiryVisibilityCondition(now),
});
const getIncomingMessageType = (body = {}, file = null) => {
    if (!file) return 'text';
    if (body.type === 'document') return 'document';
    if (body.type === 'audio' || file.mimetype?.startsWith('audio/')) return 'audio';
    if (file.mimetype?.startsWith('image/')) return 'image';
    if (file.mimetype?.startsWith('video/')) return 'video';
    return 'document';
};
const ensureMessageNotExpired = (message) => {
    if (message?.expiresAt && new Date(message.expiresAt).getTime() <= Date.now()) {
        throw Object.assign(new Error('Message not found'), { statusCode: 404 });
    }
};
const parseViewOncePayload = (body = {}, messageType = '') => {
    const requested = body.viewOnce === true || `${body.viewOnce}` === 'true';
    const duration = Math.min(Math.max(parseInt(body.viewOnceDuration, 10) || 10, 3), 30);

    return {
        requested,
        config: {
            enabled: requested && ['image', 'video'].includes(messageType),
            durationSeconds: duration,
            views: [],
        },
    };
};

const populateMessage = (messageId) => Message.findById(messageId)
    .populate('senderId', MESSAGE_SENDER_FIELDS)
    .populate('reactions.userId', 'name')
    .populate({
        path: 'replyTo',
        select: `${REPLY_PREVIEW_FIELDS} senderId`,
        populate: {
            path: 'senderId',
            select: MESSAGE_SENDER_FIELDS,
        },
    });

const populateScheduledMessage = (scheduledMessageId) => ScheduledMessage.findById(scheduledMessageId)
    .populate('senderId', MESSAGE_SENDER_FIELDS)
    .populate({
        path: 'replyTo',
        select: `${REPLY_PREVIEW_FIELDS} senderId`,
        populate: {
            path: 'senderId',
            select: MESSAGE_SENDER_FIELDS,
        },
    });

const { assertDirectAccess, canExchange } = require('../services/privacy');
const { updateChatAfterMessage, sendText, commit, fingerprint, findCommitted } = require('../services/messageDelivery');

const emitToChatParticipants = (reqOrIo, chat, eventName, payload, senderId) => {
    const io = typeof reqOrIo?.to === 'function' ? reqOrIo : reqOrIo?.app?.get('io');
    if (!io) return;

    chat.participants.forEach((participantId) => {
        const userId = participantId.toString();
        if (senderId && userId === senderId.toString()) return;
        const data = typeof payload === 'function' ? payload(userId) : payload;
        if (data.message?.isDeleted) return;
        io.to(`user:${userId}`).emit(eventName, data);
    });
};

const { requireAccepted: ensureDirectChatCanSend } = require('../services/privacy');

const getReplyMessage = async (chatId, replyTo) => {
    if (!replyTo) return null;

    const replyMessage = await Message.findOne({ _id: replyTo, chatId, isDeleted: false, ...getExpiryVisibilityCondition() });
    if (!replyMessage) {
        throw Object.assign(new Error('Reply target not found in this chat'), { statusCode: 400 });
    }

    return replyMessage;
};

const ensureChatParticipant = async (chatId, userId) => {
    const chat = await Chat.findOne({
        _id: chatId,
        participants: userId,
    });

    if (!chat) {
        throw Object.assign(new Error('Access denied'), { statusCode: 403 });
    }

    return chat;
};

const ensureChatAccessForMessages = async (chatId, userId) => {
    const chat = await ensureChatParticipant(chatId, userId);
    ensureDirectChatCanSend(chat, userId);
    return chat;
};
const ensureChatCanCreateMessage = async (chat, userId, { messageType = 'text', skipSlowMode = false } = {}) => {
    ensureDirectChatCanSend(chat, userId);
    await ensureCanPostInGroup(chat, userId, { messageType, skipSlowMode });
    return chat;
};

const ensureCanPinMessage = (chat, userId) => {
    if (!chat.isGroup) return;

    if (!isGroupAdmin(chat, userId)) {
        throw Object.assign(new Error('Only group admins can pin messages'), { statusCode: 403 });
    }
};

const populateMessageInfo = (messageId) => Message.findById(messageId).select('+deliveryTimes')
    .populate('senderId', MESSAGE_SENDER_FIELDS)
    .populate('seenBy.userId', MESSAGE_SENDER_FIELDS)
    .populate('pinnedBy', MESSAGE_SENDER_FIELDS);

// GET /api/messages/:chatId - Get messages with pagination
exports.getMessages = async (req, res) => {
    try {
        const { chatId } = req.params;
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 30));
        const skip = (page - 1) * limit;

        // Verify user is participant of this chat
        await ensureChatParticipant(chatId, req.userId);

        const messages = await Message.find({
            chatId,
            ...getVisibleMessageConditions(req.userId), // Exclude deleted-for-me and expired messages
        })
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .populate('senderId', MESSAGE_SENDER_FIELDS)
            .populate('reactions.userId', 'name')
            .populate({
                path: 'replyTo',
                select: `${REPLY_PREVIEW_FIELDS} senderId`,
                populate: {
                    path: 'senderId',
                    select: MESSAGE_SENDER_FIELDS,
                },
            });

        const visibleTotal = await Message.countDocuments({
            chatId,
            ...getVisibleMessageConditions(req.userId),
        });

        // Compare only the viewer's sanitized rows. Always return the authorized
        // order so missing/deleted messages cannot be kept by a stale client.
        const rows = sanitizeMessagesForViewer(messages.reverse(), req.userId);
        const known = new Set((req.get('X-Vibely-History') || '').split(',').slice(0, limit));
        const revisions = rows.map(row => createHash('sha256').update(JSON.stringify(row)).digest('base64url').slice(0, 22));
        res.set('Cache-Control', 'private, no-store');
        res.json({
            messages: rows.filter((_, i) => !known.has(revisions[i])),
            order: rows.map(row => row._id),
            revisions,
            pagination: {
                page,
                limit,
                total: visibleTotal,
                pages: Math.ceil(visibleTotal / limit),
                hasMore: skip + limit < visibleTotal,
            },
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// Break ties with _id so a batch sent in the same millisecond can be paged safely.
function relativeTo(row, operator) {
    return { $or: [
        { createdAt: { [operator]: row.createdAt } },
        { createdAt: row.createdAt, _id: { [operator]: row._id } },
    ] };
}

exports.messageContext = async (req, res) => {
    try {
        const { chatId, id } = req.params;
        await ensureChatParticipant(chatId, req.userId);
        const visible = { chatId, isDeleted: { $ne: true }, ...getVisibleMessageConditions(req.userId) };
        const target = await Message.findOne({ ...visible, _id: id }).populate('senderId', MESSAGE_SENDER_FIELDS);
        if (!target) return res.status(404).json({ error: 'Message no longer available' });
        const neighbors = (direction) => Message.find({
            ...visible, $and: [relativeTo(target, direction === 1 ? '$gt' : '$lt')],
        }).sort({ createdAt: direction, _id: direction }).limit(6).populate('senderId', MESSAGE_SENDER_FIELDS);
        const [before, after] = await Promise.all([neighbors(-1), neighbors(1)]);
        res.json({ messages: sanitizeMessagesForViewer([...before.reverse(), target, ...after], req.userId) });
    } catch (error) {
        res.status(error.statusCode || 400).json({ error: 'Cannot open this message' });
    }
};

// GET /api/messages/:chatId/search - Search messages with filters
exports.searchMessages = async (req, res) => {
    try {
        const { chatId } = req.params;
        const {
            query = '',
            filter = 'all',
            senderId,
            dateFrom,
            dateTo,
            limit = 50, before,
        } = req.query;
        if ([query, senderId, dateFrom, dateTo, before].some(value => value != null && typeof value !== 'string') ||
            query.length > 256 || [dateFrom, dateTo].some(value => value && !Number.isFinite(Date.parse(value)))) {
            return res.status(400).json({ error: 'Invalid search' });
        }

        const chat = await ensureChatParticipant(chatId, req.userId);
        const normalizedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
        const conditions = {
            chatId,
            deletedFor: { $ne: req.userId },
        };
        conditions.isDeleted = { $ne: true };
        const andConditions = [getExpiryVisibilityCondition()];
        if (before) {
            if (!/^[a-f0-9]{24}$/i.test(before)) return res.status(400).json({ error: 'Invalid cursor' });
            const cursor = await Message.findOne({ _id: before, chatId, ...getVisibleMessageConditions(req.userId) }).select('createdAt');
            if (!cursor) return res.status(400).json({ error: 'Search again to refresh results' });
            andConditions.push(relativeTo(cursor, '$lt'));
        }

        if (chat.isGroup && senderId) {
            const senderIsParticipant = chat.participants.some((participantId) => participantId.toString() === senderId.toString());
            if (senderIsParticipant) {
                conditions.senderId = senderId;
            }
        }

        if (dateFrom || dateTo) {
            conditions.createdAt = {};
            if (dateFrom) {
                conditions.createdAt.$gte = new Date(dateFrom);
            }
            if (dateTo) {
                const inclusiveEnd = new Date(dateTo);
                if (dateTo.length === 10) inclusiveEnd.setUTCHours(23, 59, 59, 999);
                conditions.createdAt.$lte = inclusiveEnd;
            }
        }

        const normalizedQuery = query.trim();
        if (normalizedQuery) {
            const regex = new RegExp(escapeRegExp(normalizedQuery), 'i');
            andConditions.push({
                $or: [
                { text: regex },
                { fileName: regex, 'viewOnce.enabled': { $ne: true } },
                { 'poll.question': regex },
                { 'forwardedFrom.senderName': regex },
                ],
            });
        }

        switch (filter) {
            case 'media':
                conditions.type = { $in: ['image', 'video'] };
                break;
            case 'documents':
                conditions.type = 'document';
                break;
            case 'audio':
                conditions.type = 'audio';
                break;
            case 'polls':
                conditions.type = 'poll';
                break;
            case 'links':
                conditions.text = URL_PATTERN;
                break;
            case 'photos':
                conditions.type = 'image';
                break;
            case 'videos':
                conditions.type = 'video';
                break;
            default:
                break;
        }

        if (andConditions.length > 0) {
            conditions.$and = andConditions;
        }

        const results = await Message.find(conditions)
            .sort({ createdAt: -1, _id: -1 })
            .limit(normalizedLimit + 1)
            .populate('senderId', MESSAGE_SENDER_FIELDS)
            .populate('reactions.userId', 'name')
            .populate({
                path: 'replyTo',
                select: `${REPLY_PREVIEW_FIELDS} senderId`,
                populate: {
                    path: 'senderId',
                    select: MESSAGE_SENDER_FIELDS,
                },
            });

        const more = results.length > normalizedLimit;
        if (more) results.pop();
        res.json({ results: sanitizeMessagesForViewer(results, req.userId), next: more ? results.at(-1)._id : null });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// Hash the original bytes, not a provider-generated URL that changes on retry.
async function uploadIntent(file, fields) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file.path)) hash.update(chunk);
    return fingerprint({ ...fields, name: file.originalname, mime: file.mimetype, digest: hash.digest('hex') });
}

function voiceMetadata(body, type) {
    if (type !== 'audio' || !body.voice) return undefined;
    try {
        const { duration, peaks } = JSON.parse(body.voice);
        if (Number.isFinite(duration) && duration > 0 && duration <= 3600 &&
            Array.isArray(peaks) && peaks.length <= 64 &&
            peaks.every(n => Number.isInteger(n) && n >= 0 && n <= 100)) {
            return { duration, peaks };
        }
    } catch { /* Metadata is optional for older recorders. */ }
}

// Direct and scheduled delivery must agree on mode even when a document has a media MIME type.
async function storeAttachment(file, type) {
    if (!file) return { type };
    const resource = type === 'document' ? 'raw' : type === 'audio' ? 'video' : 'auto';
    const uploaded = await uploadFile(file.path, 'vibely/messages', resource, file.mimetype);
    return {
        type, fileUrl: uploaded.url, protectedMedia: true, mediaFormat: uploaded.format,
        fileName: file.originalname, fileSize: uploaded.bytes || file.size,
        publicId: uploaded.publicId,
        mediaResourceType: uploaded.resourceType || getMediaResourceType(type),
    };
}

// POST /api/messages/send - Send a message
exports.sendMessage = async (req, res) => {
    try {
        const { chatId, text, replyTo } = req.body;
        if (!req.file) {
            const message = await sendText(req.app.get('io'), req.userId, {
                ...req.body, clientMessageId: req.body.clientMessageId || randomUUID(),
            });
            return res.status(201).json({ message });
        }
        if (typeof chatId !== 'string' || !/^[a-f0-9]{24}$/i.test(chatId)) {
            return res.status(400).json({ error: 'Invalid conversation' });
        }
        const normalizedText = typeof text === 'string' ? text.trim() : '';
        const chat = await ensureChatParticipant(chatId, req.userId);
        const incomingMessageType = getIncomingMessageType(req.body, req.file);
        const clientMessageId = req.body.clientMessageId ?? randomUUID();
        if (typeof clientMessageId !== 'string' || !/^[a-z0-9_-]{8,96}$/i.test(clientMessageId) ||
            normalizedText.length > 16000 || !req.file.size ||
            (replyTo && (typeof replyTo !== 'string' || !/^[a-f0-9]{24}$/i.test(replyTo)))) {
            return res.status(400).json({ error: 'Invalid attachment or message' });
        }
        ensureDirectChatCanSend(chat, req.userId);
        await assertDirectAccess(chat);
        const viewOnce = parseViewOncePayload(req.body, incomingMessageType);
        if (viewOnce.requested && !viewOnce.config.enabled) {
            return res.status(400).json({ error: 'View-once is only available for photos and videos' });
        }
        const voice = voiceMetadata(req.body, incomingMessageType);
        const intent = await uploadIntent(req.file, {
            text: normalizedText, type: incomingMessageType, replyTo: replyTo || null, viewOnce, voice,
        });
        const saved = await findCommitted({ senderId: req.userId, chatId, clientMessageId }, intent);
        if (saved) return res.status(201).json({ message: saved });
        const replyMessage = await getReplyMessage(chatId, replyTo);
        await ensureChatCanCreateMessage(chat, req.userId, { messageType: incomingMessageType });

        const fileData = await storeAttachment(req.file, incomingMessageType);
        const payload = {
            text: normalizedText,
            replyTo: replyMessage?._id || null,
            ...fileData, voice,
            viewOnce: viewOnce.config,
        };
        const message = await commit({
            io: req.app.get('io'), chat, senderId: req.userId, payload,
            clientMessageId, fingerprint: intent,
        });
        // A concurrent retry can finish a second provider upload before the unique insert.
        if (message.publicId && message.publicId !== fileData.publicId) {
            await deleteImage(fileData.publicId, fileData.mediaResourceType, true);
        }
        res.status(201).json({ message });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    } finally {
        cleanupTempFile(req.file?.path);
    }
};

// POST /api/messages/scheduled - Schedule a message for later delivery
exports.scheduleMessage = async (req, res) => {
    try {
        const { chatId, text, replyTo, scheduledFor } = req.body;
        const normalizedText = typeof text === 'string' ? text.trim() : '';
        const chat = await ensureChatParticipant(chatId, req.userId);
        const incomingMessageType = getIncomingMessageType(req.body, req.file);
        const replyMessage = await getReplyMessage(chatId, replyTo);
        const deliveryAt = new Date(scheduledFor);

        if (Number.isNaN(deliveryAt.getTime())) {
            return res.status(400).json({ error: 'Choose a valid delivery time' });
        }

        if (deliveryAt.getTime() <= Date.now() + 15000) {
            return res.status(400).json({ error: 'Scheduled time must be in the future' });
        }

        if (normalizedText.length > 16000 || (req.file && !req.file.size)) {
            return res.status(400).json({error:'Invalid attachment or message'});
        }
        if (!normalizedText && !req.file) {
            return res.status(400).json({ error: 'Message must have text or media' });
        }

        await ensureChatCanCreateMessage(chat, req.userId, {
            messageType: incomingMessageType,
            skipSlowMode: true,
        });

        const viewOnce = parseViewOncePayload(req.body, incomingMessageType);
        if (viewOnce.requested && !viewOnce.config.enabled) {
            return res.status(400).json({ error: 'View-once is only available for photos and videos' });
        }

        const fileData = await storeAttachment(req.file, incomingMessageType);
        const scheduledMessage = await ScheduledMessage.create({
            chatId,
            senderId: req.userId,
            text: normalizedText,
            replyTo: replyMessage?._id || null,
            ...fileData,
            viewOnce: {
                enabled: viewOnce.config.enabled,
                durationSeconds: viewOnce.config.durationSeconds,
            },
            voice: voiceMetadata(req.body, fileData.type),
            scheduledFor: deliveryAt,
        });

        const populatedScheduledMessage = await populateScheduledMessage(scheduledMessage._id);
        res.status(201).json({ scheduledMessage: sanitizeMessageForViewer(populatedScheduledMessage, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    } finally {
        cleanupTempFile(req.file?.path);
    }
};

// GET /api/messages/scheduled/:chatId - Get scheduled messages for current user in a chat
exports.getScheduledMessages = async (req, res) => {
    try {
        const { chatId } = req.params;
        await ensureChatParticipant(chatId, req.userId);

        const scheduledMessages = await ScheduledMessage.find({
            chatId,
            senderId: req.userId,
        })
            .sort({ scheduledFor: 1, createdAt: 1 })
            .populate('senderId', MESSAGE_SENDER_FIELDS)
            .populate({
                path: 'replyTo',
                select: `${REPLY_PREVIEW_FIELDS} senderId`,
                populate: {
                    path: 'senderId',
                    select: MESSAGE_SENDER_FIELDS,
                },
            });

        res.json({ scheduledMessages: scheduledMessages.map((message) => sanitizeMessageForViewer(message, req.userId)) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// DELETE /api/messages/scheduled/:id - Delete a scheduled message
exports.deleteScheduledMessage = async (req, res) => {
    try {
        const scheduledMessage = await ScheduledMessage.findOneAndDelete({
            _id: req.params.id,
            senderId: req.userId, leaseUntil: null,
        });

        if (!scheduledMessage) {
            return res.status(404).json({ error: 'Scheduled message not found' });
        }

        if (scheduledMessage.publicId) {
            await deleteImage(
                scheduledMessage.publicId,
                scheduledMessage.mediaResourceType || getMediaResourceType(scheduledMessage.type), scheduledMessage.protectedMedia
            );
        }


        res.json({ success: true, scheduledMessageId: scheduledMessage._id, chatId: scheduledMessage.chatId });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// PATCH /api/messages/scheduled/:id - Update text and delivery time for a scheduled message
exports.updateScheduledMessage = async (req, res) => {
    try {
        const scheduledMessage = await ScheduledMessage.findOne({
            _id: req.params.id,
            senderId: req.userId, leaseUntil: null,
        });

        if (!scheduledMessage) {
            return res.status(404).json({ error: 'Scheduled message not found' });
        }

        await ensureChatAccessForMessages(scheduledMessage.chatId, req.userId);
        const chat = await ensureChatParticipant(scheduledMessage.chatId, req.userId);
        await ensureChatCanCreateMessage(chat, req.userId, {
            messageType: scheduledMessage.type || 'text',
            skipSlowMode: true,
        });

        if (typeof req.body.text === 'string') {
            scheduledMessage.text = req.body.text.trim();
        }

        if (req.body.scheduledFor) {
            const deliveryAt = new Date(req.body.scheduledFor);
            if (Number.isNaN(deliveryAt.getTime())) {
                return res.status(400).json({ error: 'Choose a valid delivery time' });
            }
            if (deliveryAt.getTime() <= Date.now() + 15000) {
                return res.status(400).json({ error: 'Scheduled time must be in the future' });
            }
            scheduledMessage.scheduledFor = deliveryAt;
        }

        if (!scheduledMessage.text && !scheduledMessage.fileUrl) {
            return res.status(400).json({ error: 'Message must have text or media' });
        }

        scheduledMessage.$where = { leaseUntil: null };
        await scheduledMessage.save();
        const populatedScheduledMessage = await populateScheduledMessage(scheduledMessage._id);
        res.json({ scheduledMessage: sanitizeMessageForViewer(populatedScheduledMessage, req.userId) });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// GET /api/messages/pins/:chatId - Get pinned messages for a chat
exports.getPinnedMessages = async (req, res) => {
    try {
        const { chatId } = req.params;
        await ensureChatParticipant(chatId, req.userId);

        const pinnedMessages = await Message.find({
            chatId,
            isPinned: true,
            isDeleted: { $ne: true },
            ...getVisibleMessageConditions(req.userId),
        })
            .sort({ pinnedAt: -1, createdAt: -1 })
            .populate('senderId', MESSAGE_SENDER_FIELDS)
            .populate('reactions.userId', 'name')
            .populate({
                path: 'replyTo',
                select: `${REPLY_PREVIEW_FIELDS} senderId`,
                populate: {
                    path: 'senderId',
                    select: MESSAGE_SENDER_FIELDS,
                },
            });

        res.json({ pinnedMessages: sanitizeMessagesForViewer(pinnedMessages, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// PATCH /api/messages/seen - Mark messages as seen
exports.markAsSeen = async (req, res) => {
    try {
        const { chatId } = req.body;
        const chat = await Chat.findOne({
            _id: chatId,
            participants: req.userId,
        });

        if (!chat) {
            return res.status(403).json({ error: 'Access denied' });
        }

        // Suppress receipts in either direction without disclosing a block.
        if (!await canExchange(chat)) return res.json({ success: true });
        const { through } = req.body;
        if (!through || typeof through !== 'string') return res.sendStatus(400);
        const last = await Message.findOne({ _id: through, chatId, ...getVisibleMessageConditions(req.userId) }).select('createdAt');
        if (!last) return res.sendStatus(404);
        const changed = await markMessagesAsSeenForReader({ chatId, readerId: req.userId, last });
        const io = req.app.get('io');
        const bySender = new Map();
        for (const row of changed) {
            const sender = String(row.senderId);
            if (!bySender.has(sender)) bySender.set(sender, []);
            bySender.get(sender).push(row._id);
        }
        for (const [sender, ids] of bySender) {
            io?.to(`user:${sender}`).emit('messagesSeen', { chatId, ids, seenBy: req.userId });
        }
        const reset = await Chat.updateOne({ _id: chatId, lastMessage: through },
            { $set: { [`unreadCount.${req.userId}`]: 0 } }, { timestamps: false });
        if (reset.matchedCount) io?.to(`user:${req.userId}`).emit('readSync', { chatId, through });

        res.json({ success: true });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: 'Server error' });
    }
};

// PATCH /api/messages/:id - Edit message
exports.editMessage = async (req, res) => {
    try {
        const message = await Message.findById(req.params.id);
        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        if (message.isDeleted || message.deletedFor.includes(req.userId)) return res.sendStatus(404);
        ensureMessageNotExpired(message);

        if (message.senderId.toString() !== req.userId.toString()) {
            return res.status(403).json({ error: 'Can only edit your own messages' });
        }

        await assertDirectAccess(await ensureChatParticipant(message.chatId, req.userId));
        if (!canEditMessage(message)) {
            return res.status(400).json({ error: 'Can only edit messages within 15 minutes' });
        }

        const nextText = typeof req.body.text === 'string' ? req.body.text.trim() : '';
        if (!nextText) {
            return res.status(400).json({ error: 'Edited message cannot be empty' });
        }

        message.text = nextText;
        message.isEdited = true;
        message.editedAt = new Date();
        await message.save();

        const populated = await populateMessage(message._id);
        res.json({ message: sanitizeMessageForViewer(populated, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// GET /api/messages/:id/info - Get detailed status/read info for a message
exports.getMessageInfo = async (req, res) => {
    try {
        res.set('Cache-Control','private, no-store');
        const message = await Message.findById(req.params.id).select('senderId chatId isDeleted deletedFor expiresAt');
        if (message && !sameId(message.senderId, req.userId)) return res.status(403).json({error:'Only the sender can view message details'});
        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        if (message.isDeleted || message.deletedFor.includes(req.userId)) return res.sendStatus(404);
        ensureMessageNotExpired(message);

        const chat = await Chat.findOne({
            _id: message.chatId,
            participants: req.userId,
        }).populate('participants', MESSAGE_SENDER_FIELDS);

        if (!chat) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const populatedMessage = await populateMessageInfo(message._id);
        const readEntries = (populatedMessage.seenBy || [])
            .filter((entry) => !sameId(entry?.userId?._id || entry?.userId, populatedMessage.senderId?._id || populatedMessage.senderId));
        const readerIds = new Set(readEntries.map(entry => String(entry.userId?._id || entry.userId)));
        const pendingReaders = chat.participants.filter(person => person &&
            !sameId(person._id, req.userId) && !readerIds.has(String(person._id)));

        res.json({
            messageInfo: {
                _id: populatedMessage._id,
                text: populatedMessage.text || '',
                type: populatedMessage.type,
                createdAt: populatedMessage.createdAt,
                updatedAt: populatedMessage.updatedAt,
                isEdited: !!populatedMessage.isEdited,
                editedAt: populatedMessage.editedAt,
                status: populatedMessage.status,
                pinnedBy: populatedMessage.pinnedBy,
                pinnedAt: populatedMessage.pinnedAt,
                sender: populatedMessage.senderId,
                delivered: populatedMessage.deliveredTo?.map(String),
                deliveryTimes: populatedMessage.deliveryTimes || {},
                opened: (populatedMessage.viewOnce?.views || []).filter(view=>view.viewedAt),
                canEdit: canEditMessage(populatedMessage),
                editableUntil: new Date(new Date(populatedMessage.createdAt).getTime() + EDIT_WINDOW_MS),
                readBy: readEntries.map((entry) => ({
                    user: entry.userId,
                    seenAt: entry.seenAt,
                })),
                pendingReaders: pendingReaders.map((participant) => ({
                    _id: participant._id,
                    name: participant.name,
                    username: participant.username,
                    avatar: participant.avatar,
                })),
            },
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// DELETE /api/messages/:id - Delete message
exports.deleteMessage = async (req, res) => {
    try {
        const { type } = req.query; // 'me' or 'everyone'
        const message = await Message.findById(req.params.id);

        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        ensureMessageNotExpired(message);

        const chat = await ensureChatParticipant(message.chatId, req.userId);
        if (type === 'everyone') {
            if (message.senderId.toString() !== req.userId.toString()) {
                return res.status(403).json({ error: 'Can only delete your own messages for everyone' });
            }
            message.isDeleted = true;
            if (message.type === 'location') message.set('locationPoint', undefined).markModified('locationPoint');
            if (message.type === 'sealed' || message.inlineEncrypted) message.set('privateEnvelope', undefined).markModified('privateEnvelope');
            message.text = '';
            message.fileUrl = '';
            message.fileName = '';
            message.fileSize = 0;
            message.publicId = '';
            message.mediaResourceType = '';
            message.poll = { question: '', options: [] };
            message.viewOnce = { enabled: false, durationSeconds: 10, views: [] };
            message.isPinned = false;
            message.pinnedAt = null;
            message.pinnedBy = null;
            await message.save();
        } else {
            // Delete for me (default)
            if (!message.deletedFor.includes(req.userId)) {
                message.deletedFor.push(req.userId);
                await message.save();
            }
        }

        if (chat.isGroup) {
            const everyone = type === 'everyone';
            await require('../services/planning').unlinkSource(chat._id, message._id, everyone ? null : req.userId);
            for (const uid of everyone ? chat.participants : [req.userId]) {
                req.app.get('io')?.to('user:' + uid).emit('messageDeleted', {
                    chatId: String(chat._id), messageId: String(message._id), type: everyone ? 'everyone' : 'me',
                });
            }
        }
        res.json({ success: true, messageId: message._id, type: type || 'me' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.openViewOnceMessage = async (req, res) => {
    try {
        const message = await Message.findById(req.params.id);
        if (!message || message.isDeleted || message.deletedFor?.some((entry) => sameId(entry, req.userId))) {
            return res.status(404).json({ error: 'Message not found' });
        }
        ensureMessageNotExpired(message);

        if (!message.viewOnce?.enabled || !['image', 'video'].includes(message.type)) {
            return res.status(400).json({ error: 'This message is not protected media' });
        }

        const chat = await ensureChatParticipant(message.chatId, req.userId);
        const isSender = sameId(message.senderId, req.userId);

        await assertDirectAccess(chat);
        if (isSender) return res.status(403).json({error:'The sender cannot reopen view-once media'});
        {
            const claim = await Message.updateOne({
                _id: message._id,
                ...require('../services/messageDelivery').visible(req.userId),
                'viewOnce.enabled': true,
                'viewOnce.views.userId': { $ne: req.userId },
            }, { $push: { 'viewOnce.views': { userId: req.userId, viewedAt: null } } });
            if (!claim.modifiedCount) return res.status(410).json({ error: 'This media is no longer available' });
        }
        res.set('Cache-Control', 'private, no-store');

        const populatedMessage = await populateMessage(message._id);
        emitToChatParticipants(req, chat, 'messageUpdated', (viewerId) => ({
            message: sanitizeMessageForViewer(populatedMessage, viewerId),
        }), null);

        const mediaUrl = require('../services/cloudinaryService').mediaGrant(message, message.viewOnce.durationSeconds || 10);
        res.json({
            mediaUrl,
            type: message.type,
            durationSeconds: message.viewOnce?.durationSeconds || 10,
            message: sanitizeMessageForViewer(populatedMessage, req.userId),
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// Access is consumed before decryption. Only confirm an opening after the
// viewer reports a decoded photo or the first playable video frame.
exports.confirmViewOnce = async (req,res) => {
    try {
        const filter = { _id:req.params.id, 'viewOnce.enabled':true, senderId:{$ne:req.userId},
            ...require('../services/messageDelivery').visible(req.userId) };
        const row = await Message.findOne(filter).select('chatId senderId').lean();
        if (!row) return res.sendStatus(404);
        const chat = await ensureChatParticipant(row.chatId,req.userId);
        await assertDirectAccess(chat);
        const view = {userId:req.userId, viewedAt:new Date()};
        const result = await Message.updateOne({
            ...filter, 'viewOnce.views':{$elemMatch:{userId:req.userId, viewedAt:null}},
        }, {$set:{'viewOnce.views.$.viewedAt':view.viewedAt}});
        if (result.modifiedCount && chat.participants.some(id=>sameId(id,row.senderId))) {
            req.app.get('io')?.to('user:'+row.senderId).emit('viewOnceOpened',{
                chatId:row.chatId, messageId:row._id, view,
            });
        }
        res.sendStatus(204);
    } catch (error) {
        res.status(error.statusCode || 500).json({error:error.message || 'Server error'});
    }
};

// POST /api/messages/:id/react - Add reaction
exports.addReaction = async (req, res) => {
    try {
        const { emoji } = req.body;
        const message = await Message.findById(req.params.id);

        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        if (message.isDeleted || message.deletedFor.includes(req.userId)) return res.sendStatus(404);
        ensureMessageNotExpired(message);

        const chat = await Chat.findOne({
            _id: message.chatId,
            participants: req.userId,
        });

        if (!chat) {
            return res.status(403).json({ error: 'Access denied' });
        }

        await assertDirectAccess(chat);
        await require('../services/reactions').toggleReaction(message._id,req.userId,emoji);
        const populated = await populateMessage(message._id);
        emitToChatParticipants(req,chat,'messageUpdated',viewerId=>({
            message:sanitizeMessageForViewer(populated,viewerId),
        }));
        res.json({message:sanitizeMessageForViewer(populated,req.userId)});
    } catch (error) {
        res.status(error.statusCode || 500).json({error:error.statusCode ? error.message : 'Could not save reaction'});
    }
};

// POST /api/messages/:id/star - Toggle starred message for current user
exports.toggleStar = async (req, res) => {
    try {
        const message = await Message.findOne({ _id:req.params.id, deletedFor:{$ne:req.userId} });
        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        ensureMessageNotExpired(message);

        const chat = await Chat.findOne({
            _id: message.chatId,
            participants: req.userId,
        });

        if (!chat) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const isStarred = message.starredBy?.some((id) => id.toString() === req.userId.toString());
        if (isStarred) {
            message.starredBy = message.starredBy.filter((id) => id.toString() !== req.userId.toString());
        } else {
            message.starredBy.push(req.userId);
        }

        await message.save();
        const populatedMessage = await populateMessage(message._id);

        res.json({ message: sanitizeMessageForViewer(populatedMessage, req.userId), starred: !isStarred });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// POST /api/messages/:id/pin - Toggle pinned state for a message
exports.togglePinMessage = async (req, res) => {
    try {
        const message = await Message.findById(req.params.id);
        if (!message) {
            return res.status(404).json({ error: 'Message not found' });
        }
        if (message.isDeleted || message.deletedFor.includes(req.userId)) return res.sendStatus(404);
        ensureMessageNotExpired(message);
        if (message.isDeleted || message.deletedFor?.some((entry) => entry.toString() === req.userId.toString())) {
            return res.status(400).json({ error: 'Deleted messages cannot be pinned' });
        }
        if (message.viewOnce?.enabled) {
            return res.status(400).json({ error: 'View-once media cannot be pinned' });
        }

        const chat = await ensureChatParticipant(message.chatId, req.userId);
        await assertDirectAccess(chat);
        ensureCanPinMessage(chat, req.userId);

        const nextPinnedState = !message.isPinned;
        message.isPinned = nextPinnedState;
        message.pinnedAt = nextPinnedState ? new Date() : null;
        message.pinnedBy = nextPinnedState ? req.userId : null;
        await message.save();

        const populatedMessage = await populateMessage(message._id);
        const io = req.app.get('io');

        if (io) {
            emitToChatParticipants(io, chat, 'messageUpdated', (viewerId) => ({
                message: sanitizeMessageForViewer(populatedMessage, viewerId),
            }), null);
        }

        res.json({ message: sanitizeMessageForViewer(populatedMessage, req.userId), pinned: nextPinnedState });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// POST /api/messages/:id/forward - Forward a message to another chat
exports.forwardMessage = async (req, res) => {
    try {
        const { chatId } = req.body;
        const originalMessage = await Message.findById(req.params.id).populate('senderId', MESSAGE_SENDER_FIELDS);

        if (!originalMessage || originalMessage.isDeleted || originalMessage.deletedFor.includes(req.userId)) {
            return res.status(404).json({ error: 'Message not found' });
        }
        ensureMessageNotExpired(originalMessage);

        const sourceChat = await Chat.findOne({
            _id: originalMessage.chatId,
            participants: req.userId,
        });

        if (!sourceChat) {
            return res.status(403).json({ error: 'Access denied' });
        }
        if (originalMessage.type === 'location') return res.status(400).json({error:'Locations cannot be forwarded.'});
        if (originalMessage.type === 'sealed') return res.status(400).json({error:'Encrypted messages cannot be forwarded.'});
        if (originalMessage.viewOnce?.enabled) {
            return res.status(400).json({ error: 'View-once media cannot be forwarded' });
        }

        const targetChat = await Chat.findOne({
            _id: chatId,
            participants: req.userId,
        });

        if (!targetChat) {
            return res.status(403).json({ error: 'Cannot forward to this chat' });
        }

        ensureDirectChatCanSend(targetChat, req.userId);
        await ensureCanPostInGroup(targetChat, req.userId, { messageType: originalMessage.type || 'text' });

        const message = await Message.create({
            chatId,
            senderId: req.userId,
            text: originalMessage.text,
            type: originalMessage.type,
            fileUrl: originalMessage.fileUrl,
            protectedMedia: originalMessage.protectedMedia,
            mediaFormat: originalMessage.mediaFormat,
            fileName: originalMessage.fileName,
            fileSize: originalMessage.fileSize,
            voice: originalMessage.voice,
            publicId: originalMessage.publicId,
            mediaResourceType: originalMessage.mediaResourceType || (originalMessage.publicId ? getMediaResourceType(originalMessage.type) : ''),
            poll: originalMessage.type === 'poll'
                ? {
                    question: originalMessage.poll?.question || '',
                    options: (originalMessage.poll?.options || []).map((option) => ({
                        optionId: randomUUID(),
                        text: option.text,
                        votes: [],
                    })),
                }
                : { question: '', options: [] },
            forwardedFrom: {
                messageId: originalMessage._id,
                senderName: originalMessage.forwardedFrom?.senderName || originalMessage.senderId?.name || 'Unknown',
            },
            expiresAt: getMessageExpiryForChat(targetChat),
            status: 'sent',
        });

        await updateChatAfterMessage(targetChat, req.userId, message._id);
        const populatedMessage = await populateMessage(message._id);

        emitToChatParticipants(req, targetChat, 'receiveMessage', (viewerId) => ({
            message: sanitizeMessageForViewer(populatedMessage, viewerId),
            chatId,
        }), req.userId);

        res.status(201).json({ message: sanitizeMessageForViewer(populatedMessage, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// POST /api/messages/poll - Create a poll in a group chat
exports.createPoll = async (req, res) => {
    try {
        const { chatId, question, options = [] } = req.body;

        const chat = await Chat.findOne({
            _id: chatId,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(403).json({ error: 'Only group members can create polls' });
        }
        await ensureCanPostInGroup(chat, req.userId, { messageType: 'poll' });

        const normalizedQuestion = question?.trim();
        const normalizedOptions = options
            .map((option) => option?.trim())
            .filter(Boolean)
            .slice(0, 10);

        if (!normalizedQuestion) {
            return res.status(400).json({ error: 'Poll question is required' });
        }

        if (normalizedOptions.length < 2) {
            return res.status(400).json({ error: 'Add at least two poll options' });
        }

        const message = await Message.create({
            chatId,
            senderId: req.userId,
            type: 'poll',
            expiresAt: getMessageExpiryForChat(chat),
            poll: {
                question: normalizedQuestion,
                options: normalizedOptions.map((option) => ({
                    optionId: randomUUID(),
                    text: option,
                    votes: [],
                })),
            },
            status: 'sent',
        });

        await updateChatAfterMessage(chat, req.userId, message._id);
        const populatedMessage = await populateMessage(message._id);

        emitToChatParticipants(req, chat, 'receiveMessage', (viewerId) => ({
            message: sanitizeMessageForViewer(populatedMessage, viewerId),
            chatId,
        }), req.userId);

        res.status(201).json({ message: sanitizeMessageForViewer(populatedMessage, req.userId) });
    } catch (error) {
        console.error('Create poll error:', error);
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// POST /api/messages/poll/:id/vote - Vote on a poll
exports.votePoll = async (req, res) => {
    try {
        const { optionId } = req.body;
        const message = await Message.findById(req.params.id);

        if (!message || message.type !== 'poll') {
            return res.status(404).json({ error: 'Poll not found' });
        }
        if (message.isDeleted || message.deletedFor.includes(req.userId)) return res.sendStatus(404);
        ensureMessageNotExpired(message);

        const chat = await Chat.findOne({
            _id: message.chatId,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const selectedOption = message.poll.options.find((option) => option.optionId === optionId);
        if (!selectedOption) {
            return res.status(400).json({ error: 'Invalid poll option' });
        }

        message.poll.options.forEach((option) => {
            option.votes = option.votes.filter((vote) => vote.toString() !== req.userId.toString());
        });
        selectedOption.votes.push(req.userId);

        await message.save();

        const populatedMessage = await populateMessage(message._id);
        emitToChatParticipants(req, chat, 'messageUpdated', (viewerId) => ({
            message: sanitizeMessageForViewer(populatedMessage, viewerId),
        }), null);

        res.json({ message: sanitizeMessageForViewer(populatedMessage, req.userId) });
    } catch (error) {
        console.error('Vote poll error:', error);
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};
