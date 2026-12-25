const mongoose = require('mongoose');

// Only the requesting session can fetch the sealed reply. Also check expiry on read.
module.exports = mongoose.model('HistoryLink', new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    session: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    keyId: { type: String, required: true },
    reply: String,
    expiresAt: { type: Date, required: true, expires: 0 },
}));
