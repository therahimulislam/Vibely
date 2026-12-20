// server/src/utils/messageVisibility.js
// Helpers for hiding sensitive message data based on the current viewer

const sameId = (left, right) => String(left || '') === String(right || '');

const hidden = (message, id) => message.isDeleted ||
    message.deletedFor?.some(viewer => sameId(viewer, id)) ||
    (message.expiresAt && new Date(message.expiresAt).getTime() <= Date.now());

const canViewReference = (message, id) => !!message && !hidden(message, id) &&
    message.chatId?.participants?.some(p => sameId(p?._id || p, id));

const isViewOnceMedia = (message = {}) =>
    !!message?.viewOnce?.enabled && ['image', 'video', 'sealed'].includes(message.type);

const hasViewedViewOnce = (message = {}, userId) =>
    (message?.viewOnce?.views || []).some((entry) =>
        sameId(entry?.userId?._id || entry?.userId, userId)
    );

const toPlainObject = (value) => {
    if (!value) return value;
    if (typeof value.toObject === 'function') {
        return value.toObject({ depopulate: false });
    }

    return JSON.parse(JSON.stringify(value));
};

const sanitizeViewOnceState = (viewOnce = {}, { hasViewed = false, preserveViews = false } = {}) => ({
    enabled: !!viewOnce.enabled,
    durationSeconds: Number(viewOnce.durationSeconds) || 10,
    hasViewed,
    views: preserveViews ? (viewOnce.views || []).filter(view=>view.viewedAt) : [],
});

const sanitizeMessageForViewer = (message, userId, options = {}) => {
    if (!message) return message;

    const { includeMediaUrl = false } = options;
    const plain = toPlainObject(message);

    if (typeof plain !== 'object') return plain;
    delete plain.intentHash;
    delete plain.privateEnvelope;
    delete plain.locationPoint;
    if (plain.starredBy) plain.starredBy = plain.starredBy.filter(id => sameId(id, userId));
    if (hidden(plain, userId)) {
        return { _id: plain._id, chatId: plain.chatId, senderId: plain.senderId, createdAt: plain.createdAt, isDeleted: true };
    }
    delete plain.deletedFor;
    if (!sameId(plain.senderId?._id || plain.senderId,userId)) {
        if (plain.seenBy) plain.seenBy=plain.seenBy.filter(entry=>sameId(entry.userId?._id||entry.userId,userId));
        if (plain.deliveredTo) plain.deliveredTo=plain.deliveredTo.filter(id=>sameId(id,userId));
    }
    if (plain.replyTo && typeof plain.replyTo === 'object') {
        plain.replyTo = plain.replyTo.deletedFor?.some(id => sameId(id, userId))
            ? null : sanitizeMessageForViewer(plain.replyTo, userId);
    }

    if (plain.protectedMedia && !isViewOnceMedia(plain)) {
        plain.fileUrl = require('../services/cloudinaryService').mediaGrant(plain);
    }
    if (!isViewOnceMedia(plain)) {
        return plain;
    }

    const isSender = sameId(plain.senderId?._id || plain.senderId, userId);
    const hasViewed = hasViewedViewOnce(plain, userId);

    plain.viewOnce = sanitizeViewOnceState(plain.viewOnce, {
        hasViewed,
        preserveViews: isSender,
    });

    if (!includeMediaUrl) {
        plain.fileUrl = '';
        plain.fileName = '';
        plain.fileSize = 0;
        plain.publicId = '';
        plain.mediaResourceType = '';
    }

    return plain;
};

const sanitizeMessagesForViewer = (messages = [], userId, options = {}) =>
    (messages || []).map((message) => sanitizeMessageForViewer(message, userId, options));

module.exports = {
    sameId,
    canViewReference,
    isViewOnceMedia,
    hasViewedViewOnce,
    sanitizeMessageForViewer,
    sanitizeMessagesForViewer,
};
