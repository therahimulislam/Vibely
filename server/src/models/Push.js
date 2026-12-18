const mongoose = require('mongoose');
const { Schema } = mongoose;
const subscription = new Schema({
    user: { type: Schema.Types.ObjectId, required: true, index: true },
    session: { type: Schema.Types.ObjectId, required: true, unique: true },
    endpoint: { type: String, required: true, unique: true },
    keys: { auth: String, p256dh: String },
    expiresAt: { type: Date, expires: 0 },
});
const job = new Schema({
    message: { type: Schema.Types.ObjectId, required: true, unique: true },
    due: { type: Date, required: true, index: true },
    expiresAt: { type: Date, expires: 0 },
    attempts: { type: Number, default: 0 },
    sent: [Schema.Types.ObjectId],
});
module.exports = {
    Subscription: mongoose.model('PushSubscription', subscription),
    Job: mongoose.model('PushJob', job),
};
