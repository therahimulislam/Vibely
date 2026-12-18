const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;
const reportSchema = new mongoose.Schema({
    reporter: { type: ObjectId, ref: 'User', required: true },
    subject: { type: ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, maxlength: 500 },
    status: { type: String, enum: ['open', 'reviewed'], default: 'open' },
    reviewer: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
reportSchema.index({ status: 1, createdAt: 1 });
module.exports = mongoose.model('Report', reportSchema);
