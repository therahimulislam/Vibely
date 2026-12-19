// server/src/services/cronService.js
// Cron jobs for retention policies

const cron = require('node-cron');
const Message = require('../models/Message');
const ScheduledMessage = require('../models/ScheduledMessage');
const Reminder = require('../models/Reminder');
const Chat = require('../models/Chat');
const Status = require('../models/Status');
const { deleteImage } = require('./cloudinaryService');
const { sanitizeMessageForViewer } = require('../utils/messageVisibility');
const { ensureCanPostInGroup } = require('../utils/chatRules');
const { senderOnly } = require('./privacy');
const { commit, fingerprint, visible } = require('./messageDelivery');

const MESSAGE_SENDER_FIELDS = 'name avatar username';
const getMediaResourceType = (messageType = 'image', explicitType = '') => {
    if (explicitType) return explicitType;
    if (messageType === 'document') return 'raw';
    if (messageType === 'video' || messageType === 'audio') return 'video';
    return 'image';
};

const populateReminder = (reminderId) => Reminder.findById(reminderId).populate({
    path: 'messageId',
    populate: [
        { path: 'senderId', select: MESSAGE_SENDER_FIELDS },
        {
            path: 'chatId',
            select: 'isGroup isSavedMessages groupName groupAvatar participants',
            populate: {
                path: 'participants',
                select: MESSAGE_SENDER_FIELDS,
            },
        },
    ],
});

const normalizeReminder = (reminder, userId) => {
    const plain = typeof reminder?.toObject === 'function'
        ? reminder.toObject({ depopulate: false })
        : reminder;

    return {
        ...plain,
        messageId: plain?.messageId ? sanitizeMessageForViewer(plain.messageId, userId) : null,
    };
};

const canDeliverScheduledMessage = async (chat, senderId, messageType = 'text') => {
    if (!chat || !chat.participants.some((participantId) => participantId.toString() === senderId.toString())) {
        return false;
    }

    try {
        if (chat.isGroup) {
            await ensureCanPostInGroup(chat, senderId, { messageType, skipSlowMode: true });
        } else {
            // A block by the recipient still permits a private copy at dispatch.
            await senderOnly(chat, senderId);
        }
        return true;
    } catch (error) {
        if (!error.statusCode) throw error;
        return false;
    }
};

const dispatchDueReminders = async (io) => {
    const now = new Date();
    const reminders = await Reminder.find({
        status: 'scheduled',
        remindAt: { $lte: now },
    })
        .sort({ remindAt: 1, createdAt: 1 })
        .limit(50);

    for (const reminder of reminders) {
        try {
            const claim = await Reminder.updateOne({ _id: reminder._id, status: 'scheduled' },
                { $set: { status: 'triggered', triggeredAt: now } });
            if (!claim.modifiedCount) continue;

            const populatedReminder = await populateReminder(reminder._id);
            if (!require('../utils/messageVisibility').canViewReference(populatedReminder?.messageId, reminder.userId)) {
                await Reminder.findByIdAndDelete(reminder._id);
                continue;
            }

            io?.to(`user:${reminder.userId}`).emit('reminderDue', {
                reminder: normalizeReminder(populatedReminder, reminder.userId),
            });
        } catch (error) {
            console.error('❌ Reminder delivery error:', error);
        }
    }
};

const dispatchDueScheduledMessages = async (io) => {
    const now = new Date();
    for (let batch = 0; batch < 50; batch++) {
        const scheduledMessage = await ScheduledMessage.findOneAndUpdate({
            type: 'sealed', scheduledFor: { $lte: now },
            $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
        }, { $set: { leaseUntil: new Date(Date.now() + 120000) }, $inc: { __v: 1 } },
        { sort: { scheduledFor: 1, createdAt: 1 }, new: true }).select('+privateEnvelope +senderOnly');
        if (!scheduledMessage) break;
        try {
            const chat = await Chat.findById(scheduledMessage.chatId);
            const replyValid = !scheduledMessage.replyTo || await Message.exists({
                _id: scheduledMessage.replyTo, chatId: scheduledMessage.chatId, ...visible(scheduledMessage.senderId),
            });
            const {directory, validEnvelope} = require('./encryptedContent');
            const current = chat && validEnvelope({
                ...scheduledMessage.privateEnvelope?.toObject(), clientMessageId:scheduledMessage.clientMessageId,
                ciphertext:await require('./cipherParts').load(chat._id,scheduledMessage.privateEnvelope?.ciphertext)
            }, await directory(chat));
            if (!current || !replyValid || !(await canDeliverScheduledMessage(chat, scheduledMessage.senderId, 'document'))) {
                if (scheduledMessage.publicId) {
                    await deleteImage(
                        scheduledMessage.publicId,
                        getMediaResourceType(scheduledMessage.type, scheduledMessage.mediaResourceType), scheduledMessage.protectedMedia
                    );
                }
                await ScheduledMessage.findByIdAndDelete(scheduledMessage._id);
                continue;
            }

            const scheduledMessageId = String(scheduledMessage._id);
            const { senderId, replyTo, privateEnvelope, inlineEncrypted, clientMessageId } = scheduledMessage;
            const payload = { type:'sealed', replyTo, inlineEncrypted, viewOnce:scheduledMessage.viewOnce, privateEnvelope:privateEnvelope.toObject() };
            await commit({ io, chat, senderId, payload, scheduledMessageId, privateAtScheduling:scheduledMessage.senderOnly,
                clientMessageId, fingerprint: fingerprint(payload) });
            await ScheduledMessage.findByIdAndDelete(scheduledMessage._id);
        } catch (error) {
            console.error('❌ Scheduled message delivery error:', error);
        }
    }
};

const initCronJobs = (io) => {
    cron.schedule('* * * * *', async () => {
        try {
            // Keep the conversation event after a live point expires, never its coordinates.
            await Message.updateMany({ 'locationPoint.validUntil': { $lte: new Date() } },
                { $unset: { locationPoint: 1 } }, { timestamps: false });
            await dispatchDueScheduledMessages(io);
            await dispatchDueReminders(io);
            await require('./planning').dispatchReminders(io);
        } catch (error) {
            console.error('❌ Scheduled delivery/reminder cron error:', error);
        }
    });

    // Run every hour
    cron.schedule('0 * * * *', async () => {
        console.log('⏳ Running retention cron job...');
        try {
            const now = new Date();

            const expiredStatuses = await Status.find({
                expiresAt: { $lt: now }
            });

            if (expiredStatuses.length > 0) {
                console.log(`Found ${expiredStatuses.length} expired statuses`);
                for (const status of expiredStatuses) {
                    if (status.publicId) {
                        await deleteImage(status.publicId, status.mediaResourceType || 'image', status.protectedMedia);
                    }
                    await Status.findByIdAndDelete(status._id);
                }
            }

            const expiredMessages = await Message.find({
                expiresAt: { $ne: null, $lte: now },
            });

            if (expiredMessages.length > 0) {
                console.log(`Found ${expiredMessages.length} expired disappearing messages`);
                for (const msg of expiredMessages) {
                    if (msg.publicId) {
                        await deleteImage(msg.publicId, getMediaResourceType(msg.type, msg.mediaResourceType), msg.protectedMedia);
                    }
                    await Message.findByIdAndDelete(msg._id);
                }
            }

        } catch (error) {
            console.error('❌ Retention cron job error:', error);
        }
    });

    console.log('✅ Retention, scheduled delivery, and reminder cron jobs initialized');
};

module.exports = { initCronJobs, dispatchDueScheduledMessages, dispatchDueReminders };
