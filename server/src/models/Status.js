// WhatsApp-style status model

const mongoose = require('mongoose');

const statusSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        text: {
            type: String,
            trim: true,
            default: '',
            maxlength: 500,
        },
        type: {
            type: String,
            enum: ['text', 'image', 'video'],
            default: 'text',
        },
        mediaUrl: {
            type: String,
            default: '',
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
        background: {
            type: String,
            default: '#7c5cfc',
        },
        appearance: {
            font: { type: String, enum: ['classic', 'editorial', 'mono', 'bold'] },
            alignment: { type: String, enum: ['left', 'center', 'right'] },
            look: { type: String, enum: ['original', 'glow', 'amber', 'arctic', 'noir'] },
            frame: { type: String, enum: ['fit', 'fill'] },
            sticker: { type: String, enum: ['heart', 'sparkles', 'fire', 'laugh', 'sun', 'party', 'flower', 'wave'] },
            x: { type: Number, min: 10, max: 90 },
            y: { type: Number, min: 14, max: 84 },
        },
        viewers: [
            {
                userId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'User',
                    required: true,
                },
                viewedAt: {
                    type: Date,
                    default: Date.now,
                },
            },
        ],
        expiresAt: {
            type: Date,
            required: true,
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

statusSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Status', statusSchema);
