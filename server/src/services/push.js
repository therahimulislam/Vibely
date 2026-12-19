const webpush = require('web-push');
const { Subscription, Job } = require('../models/Push');
const User = require('../models/User');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { visible } = require('./messageDelivery');

function vapid() {
    const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env;
    if (!publicKey || !privateKey || !subject) return null;
    return { publicKey, privateKey, subject };
}

// Never turn a browser-supplied endpoint into an arbitrary server-side request.
function subscriptionData(input = {}) {
    try {
        const url = new URL(input.endpoint);
        const allowed = ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'];
        if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
            !(allowed.includes(url.hostname) || /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)) ||
            url.href.length > 2048 || url.pathname.length < 2) return null;
        const { auth, p256dh } = input.keys;
        if (![auth,p256dh].every(key => typeof key === 'string' && /^[\w-]{20,92}={0,2}$/.test(key))) return null;
        const point = Buffer.from(p256dh,'base64url');
        if (Buffer.from(auth,'base64url').length !== 16 || point.length !== 65 || point[0] !== 4) return null;
        require('node:crypto').ECDH.convertKey(point, 'prime256v1');
        return { endpoint: url.href, keys: {auth,p256dh} };
    } catch { return null; }
}

async function enqueue(message) {
    if (!vapid()) return;
    await Job.updateOne({ message: message._id }, { $setOnInsert: {
        due: new Date(Date.now() + 3000), expiresAt: new Date(Date.now() + 5 * 60000),
    } }, { upsert: true });
}

async function deliver(job, send) {
    const message = await Message.findOne({ _id: job.message, isDeleted: false }).lean();
    if (!message) return;
    const chat = await Chat.findById(message.chatId).select('participants requestStatus').lean();
    if (!chat || chat.requestStatus !== 'accepted') return;
    const skip = new Set([message.senderId,...message.seenBy.map(item => item.userId), ...message.deletedFor].map(String));
    const targets = chat.participants.filter(id => !skip.has(String(id)));
    const subscriptions = await Subscription.find({user:{$in:targets},_id:{$nin:job.sent},expiresAt:{$gt:new Date()}}).lean();
    if (!subscriptions.length) return;
    const sender = await User.findById(message.senderId).select('blockedUsers').lean();
    if (!sender) return;
    let retry = false;
    for (const item of subscriptions) {
        const recipient = await User.findOne({ _id: item.user, 'sessions._id': item.session })
            .select('username blockedUsers preferences.chatNotifications').lean();
        if (!recipient) {
            await Subscription.deleteOne({_id:item._id,session:item.session});
            continue;
        }
        if (sender.blockedUsers.some(id => id.equals(item.user)) || recipient.blockedUsers.some(id => id.equals(message.senderId))) continue;
        const settings = recipient.preferences?.chatNotifications?.find(row => String(row.chatId) === String(chat._id));
        if (settings?.mutedUntil > new Date()) continue;
        if (settings?.mentionsOnly && (!recipient.username ||
            !message.text?.toLowerCase().match(/(?:^|[^\w@])@[\w.]+/g)?.some(m => m.trim().split('@').pop() === recipient.username))) continue;
        if (!await Message.exists({ _id:message._id, ...visible(item.user), 'seenBy.userId':{$ne:item.user} })) continue;
        try {
            await send({endpoint:item.endpoint,keys:item.keys}, JSON.stringify({ kind:'message', silent:settings?.sound === 'silent' }), {
                TTL: 60, timeout: 6000, vapidDetails: vapid(),
            });
            await Job.updateOne({_id:job._id},{$addToSet:{sent:item._id}});
        } catch (err) {
            if ([404,410].includes(err.statusCode)) await Subscription.deleteOne({_id:item._id,endpoint:item.endpoint});
            else retry = true;
        }
    }
    return retry;
}

async function drain(send = webpush.sendNotification.bind(webpush)) {
    if (!vapid()) return;
    for (let i = 0; i < 25; i++) {
        const job = await Job.findOneAndUpdate({ due:{$lte:new Date()}, expiresAt:{$gt:new Date()}, attempts:{$lt:3} },
            { $set:{due:new Date(Date.now()+60000)}, $inc:{attempts:1} }, {new:true, sort:{due:1}});
        if (!job) break;
        if (!await deliver(job,send)) await Job.deleteOne({_id:job._id});
    }
}

function startPush() {
    if (!vapid()) return;
    const {subject,publicKey,privateKey} = vapid();
    webpush.setVapidDetails(subject,publicKey,privateKey);
    let active = false;
    const worker = setInterval(async () => {
        if (active) return;
        active = true;
        try { await drain(); } catch { console.error('Push worker unavailable'); }
        finally { active = false; }
    }, 2000);
    worker.unref();
    return worker;
}

async function enqueueCall(call, send = webpush.sendNotification.bind(webpush)) {
    if (!vapid() || !call) return;
    const targets = call.to ? [call.to] : (call.invited || []);
    if (!targets.length) return;
    const subscriptions = await Subscription.find({ user: { $in: targets }, expiresAt: { $gt: new Date() } }).lean();
    if (!subscriptions.length) return;
    const caller = await User.findById(call.host).select('blockedUsers').lean();
    if (!caller) return;
    for (const item of subscriptions) {
        const recipient = await User.findOne({ _id: item.user, 'sessions._id': item.session })
            .select('blockedUsers disableCalls').lean();
        if (!recipient) {
            await Subscription.deleteOne({ _id: item._id, session: item.session });
            continue;
        }
        if (recipient.disableCalls) continue;
        if (caller.blockedUsers.some(id => id.equals(item.user)) || recipient.blockedUsers.some(id => id.equals(call.host))) continue;
        try {
            await send({ endpoint: item.endpoint, keys: item.keys }, JSON.stringify({ kind: 'call', silent: false }), {
                TTL: 45, timeout: 5000, vapidDetails: vapid(),
            });
        } catch (err) {
            if ([404, 410].includes(err.statusCode)) await Subscription.deleteOne({ _id: item._id, endpoint: item.endpoint });
        }
    }
}

module.exports = { subscriptionData, vapid, enqueue, enqueueCall, drain, startPush };
