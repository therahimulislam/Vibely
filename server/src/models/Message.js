// server/src/models/Message.js
// Message model with status tracking, reactions, and media support

const mongoose = require('mongoose');

const pollOptionSchema = new mongoose.Schema(
    {
        optionId: {
            type: String,
            required: true,
        },
        text: {
            type: String,
            required: true,
            trim: true,
        },
        votes: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User',
            },
        ],
    },
    { _id: false }
);

const seenBySchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        seenAt: {
            type: Date,
            default: Date.now,
        },
    },
    { _id: false }
);

const messageSchema = new mongoose.Schema(
    {
        chatId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Chat',
            required: true,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        clientMessageId: String,
        inlineEncrypted: Boolean,
        privateEnvelope: { type: new mongoose.Schema({ ciphertext:String, recipients:[[String]], authorKeyId:String }, { _id:false }), select:false },
        intentHash: { type: String, select: false },
        deliveredTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
        deliveryTimes: { type: Map, of: Date, select: false },
        text: {
            type: String,
            trim: true,
            default: '',
        },
        replyTo: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Message',
            default: null,
        },
        type: {
            type: String,
            enum: ['text', 'image', 'video', 'audio', 'document', 'poll', 'sealed', 'location'],
            default: 'text',
        },
        // The point is read only through the membership-checked location endpoint.
        liveUntil: Date,
        locationPoint: {
            select: false,
            type: new mongoose.Schema({
                envelope: {type:new mongoose.Schema({clientMessageId:String, recipients:[[String]], ciphertext:String}, {_id:false})},
                latitude: Number, longitude: Number, accuracy: Number, sampledAt: Date,
                audience: [mongoose.Schema.Types.ObjectId], validUntil: Date,
            }, { _id: false }),
        },
        fileUrl: {
            type: String,
            default: '',
        },
        fileName: {
            type: String,
            default: '',
        },
        voice: {
            duration: Number,
            peaks: { type: [Number], default: undefined },
        },
        fileSize: {
            type: Number,
            default: 0,
        },
        publicId: {
            type: String,
            default: '',
        },
        protectedMedia: Boolean,
        mediaFormat: String,
        mediaResourceType: {
            type: String,
            default: '',
        },
        deletedFor: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User',
            },
        ],
        status: {
            type: String,
            enum: ['sent', 'delivered', 'seen'],
            default: 'sent',
        },
        seenBy: {
            type: [seenBySchema],
            default: [],
        },
        starredBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User',
            },
        ],
        reactions: [
            {
                userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
                emoji: String,
            },
        ],
        isEdited: {
            type: Boolean,
            default: false,
        },
        editedAt: {
            type: Date,
            default: null,
        },
        isDeleted: {
            type: Boolean,
            default: false,
        },
        poll: {
            question: {
                type: String,
                trim: true,
                default: '',
            },
            options: {
                type: [pollOptionSchema],
                default: [],
            },
        },
        forwardedFrom: {
            messageId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Message',
                default: null,
            },
            senderName: {
                type: String,
                trim: true,
                default: '',
            },
        },
        viewOnce: {
            enabled: {
                type: Boolean,
                default: false,
            },
            durationSeconds: {
                type: Number,
                default: 10,
            },
            views: {
                type: [{
                    userId: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'User',
                    },
                    viewedAt: {
                        type: Date,
                        default: Date.now,
                    },
                }],
                default: [],
            },
        },
        expiresAt: {
            type: Date,
            default: null,
        },
        isPinned: {
            type: Boolean,
            default: false,
        },
        pinnedAt: {
            type: Date,
            default: null,
        },
        pinnedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

messageSchema.index({ senderId: 1, chatId: 1, clientMessageId: 1 }, {
    unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } },
});
messageSchema.index({ chatId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ chatId: 1, createdAt: -1 });
messageSchema.index({ chatId: 1, isPinned: 1, pinnedAt: -1 });
messageSchema.index({ expiresAt: 1 });
messageSchema.index({ senderId: 1 });
messageSchema.index({ 'locationPoint.validUntil': 1 }, { sparse: true });

module.exports = mongoose.model('Message', messageSchema);
