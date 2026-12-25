const router = require('express').Router();
const { createHash } = require('node:crypto');
const { authenticate } = require('../middleware/auth');
const { Subscription } = require('../models/Push');
const { vapid, subscriptionData } = require('../services/push');
const { iceConfiguration, relayConfigured } = require('../services/relay');
const mediaRoom = require('../services/mediaRoom');
const User = require('../models/User');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { visible, commit, fingerprint } = require('../services/messageDelivery');
const { assertDirectAccess, senderOnly } = require('../services/privacy');


const check = (condition, statusCode, error) => {
    if (!condition) throw Object.assign(new Error(error), { statusCode });
};
const route = handler => async (req,res,next) => {
    try { await handler(req,res); }
    catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({error:err.message});
        if (err.code === 11000) return res.status(409).json({error:'Device settings changed. Refresh and retry.'});
        next(err);
    }
};
const owner = req => ({user:req.userId, session:req.sessionId});
const settings = user => ({
    hideTyping: !!user.hideTyping, hidePreviews: user.hidePreviews !== false,
    disableCalls: !!user.disableCalls, relayOnly: !!user.relayOnly,
});
const id = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);

router.use(authenticate);
const HistoryLink = require('../models/HistoryLink');

const notifyLinks = req => req.app.get('io')?.to('user:'+req.userId).emit('historyLinksChanged');
const linkUser = req => User.findById(req.userId).select('+encryptionKey +deviceKeys').lean();
router.post('/history-link', route(async (req,res) => {
    const {keyId} = req.body;
    const user = await linkUser(req);
    check(typeof keyId === 'string' && user.deviceKeys?.some(k=>k.keyId === keyId),400,'Unknown device.');
    const filter = {...owner(req), keyId, expiresAt:{$gt:new Date()}};
    if (!await HistoryLink.exists(filter)) {
        await HistoryLink.deleteOne({...owner(req),expiresAt:{$lte:new Date()}});
        await HistoryLink.create({...owner(req),keyId,expiresAt:new Date(Date.now()+300000)});
    }
    notifyLinks(req);
    res.sendStatus(204);
}));
router.get('/history-link', route(async (req,res) => {
    const user = await linkUser(req);
    const pending = [];
    let mine = null;
    const rows = await HistoryLink.find({user:req.userId,expiresAt:{$gt:new Date()}}).lean();
    for (const row of rows) {
        const session = req.user.sessions.id(row.session);
        const target = user.deviceKeys?.find(key=>key.keyId === row.keyId);
        if (!session || !target) continue;
        if (String(row.session) === String(req.sessionId)) {
            mine = {id:row._id,keyId:row.keyId,reply:row.reply,expiresAt:row.expiresAt};
        } else if (!row.reply) {
            pending.push({id:row._id,keyId:row.keyId,publicKey:target.publicKey,
                browser:session.browser,os:session.os,location:session.location,expiresAt:row.expiresAt});
        }
    }
    res.set('Cache-Control','private, no-store').json({pending,mine,primary:user.encryptionKey});
}));
router.post('/history-link/:requestId', route(async (req,res) => {
    const {requestId} = req.params;
    check(id(requestId),400,'Invalid request.');
    const filter = {user:req.userId,_id:requestId,expiresAt:{$gt:new Date()}};
    if (req.body.dismiss === true) {
        await HistoryLink.deleteOne({...filter,$or:[{session:req.sessionId},{reply:{$exists:false}}]});
    } else {
        const {reply,keyId} = req.body;
        check(typeof reply === 'string' && reply.length >= 200 && reply.length <= 24000 &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(reply) && typeof keyId === 'string',400,'Invalid transfer.');
        const sessions = req.user.sessions.filter(s=>String(s._id)!==String(req.sessionId)).map(s=>s._id);
        const result = await HistoryLink.updateOne({...filter,session:{$in:sessions},keyId,reply:{$exists:false}},
            {$set:{reply}});
        check(result.modifiedCount,409,'This request has expired or was already handled.');
    }
    notifyLinks(req);
    res.sendStatus(204);
}));
const history = require('../services/callHistory');
router.get('/calls', history.list);
router.delete('/calls/:id', history.remove);
router.get('/', route(async (req,res) => {
    const user = await User.findById(req.userId).select('+encryptionKey +deviceKeys');
    const subscription = await Subscription.exists({...owner(req),expiresAt:{$gt:new Date()}});
    const deviceKeyIds = [user.encryptionKey?.keyId, ...(user.deviceKeys || []).map(k => k?.keyId)].filter(Boolean);
    res.json({ ...settings(user), relayAvailable:mediaRoom.managedTurn() || !!relayConfigured(),
        forcedRelay:mediaRoom.managedTurn() || process.env.TURN_RELAY_ONLY === '1',
        keyId:user.encryptionKey?.keyId || null, deviceKeyIds, pushKey:vapid()?.publicKey || null, subscribed:!!subscription });
}));
router.patch('/', route(async (req,res) => {
    const changes = {};
    for (const key of Object.keys(settings(req.user))) {
        if (typeof req.body[key] === 'boolean') changes[key] = req.body[key];
    }
    check(Object.keys(changes).length,400,'Choose a privacy setting.');
    if (changes.relayOnly) check(mediaRoom.managedTurn() || relayConfigured(),503,'No private relay is configured.');
    const user = await User.findByIdAndUpdate(req.userId,{$set:changes},{new:true});
    req.app.get('io')?.to('user:'+req.userId).emit('privacyChanged',settings(user));
    res.json(settings(user));
}));
router.get('/ice', route(async (req,res) => {
    res.set('Cache-Control','private, no-store');
    res.json({...iceConfiguration(req.user.relayOnly),groupServer:mediaRoom.configured()});
}));
router.put('/push', route(async (req,res) => {
    check(vapid(),503,'Push notifications are not configured.');
    const data = subscriptionData(req.body);
    check(data,400,'Invalid or unsupported push subscription.');
    // Only one account and session may use a browser endpoint at once.
    await Subscription.deleteOne({ ...owner(req), endpoint:{$ne:data.endpoint} });
    await Subscription.updateOne({endpoint:data.endpoint}, {$set:{...owner(req),...data,
        expiresAt:new Date(Date.now()+7*86400000)}}, {upsert:true});
    res.sendStatus(204);
}));
router.delete('/push', route(async (req,res) => {
    await Subscription.deleteOne(owner(req));
    res.sendStatus(204);
}));

async function group(chatId,userId) {
    check(id(chatId),400,'Invalid conversation.');
    const chat = await Chat.findOne({_id:chatId,participants:userId,requestStatus:'accepted'});
    check(chat,404,'Conversation unavailable.');
    return chat;
}
const { MAX_MEMBERS, memberKeys, directory, messagePayload } = require('../services/encryptedContent');
router.post('/key', route(async (req,res) => {
    const { publicKey, addDevice } = req.body;
    check(typeof publicKey === 'string' && publicKey.length <= 8192 && /^[A-Za-z0-9+/]+={0,2}$/.test(publicKey),
        400,'Invalid public key.');
    const bytes = Buffer.from(publicKey,'base64');
    check(bytes[0] === 0xc6 && bytes.length >= 200 && bytes.toString('base64') === publicKey,400,'Invalid public key.');
    const keyId = createHash('sha256').update(bytes).digest('hex');
    if (addDevice === true) {
        let current = await linkUser(req);
        if (!current?.encryptionKey?.keyId) {
            const saved = await User.updateOne({_id:req.userId, encryptionKey:{$exists:false}}, {$set:{encryptionKey:{keyId,publicKey}}});
            if (saved.matchedCount) return res.json({keyId});
            current = await linkUser(req);
            check(current?.encryptionKey?.keyId,409,'Device setup interrupted. Try again.');
        }
        const existing = memberKeys(current);
        if (existing.some(k => k.keyId === keyId)) return res.json({keyId});
        await User.updateOne(
            {_id:req.userId, 'deviceKeys.keyId':{$ne:keyId}},
            {$push:{deviceKeys:{$each:[{keyId,publicKey}],$slice:-10}}}
        );
        return res.json({keyId});
    }
    const saved = await User.updateOne({_id:req.userId,$or:[
        {encryptionKey:{$exists:false}},{'encryptionKey.keyId':keyId},
    ]},{$set:{encryptionKey:{keyId,publicKey}}});
    check(saved.matchedCount,409,'An encryption key already exists. Restore it from your backup.');
    res.json({keyId});
}));
router.get('/keys/:chat', route(async (req,res) => {
    const chat = await group(req.params.chat,req.userId);
    check(chat.participants.length <= MAX_MEMBERS,400,'Encrypted messages support up to 11,000 members.');
    res.json({members:await directory(chat)});
}));
router.post('/letters/:chat', require('express').json({limit:'50mb'}), route(async (req,res) => {
    const chat = await group(req.params.chat,req.userId);
    const {clientMessageId, scheduledFor} = req.body;
    const payload = await messagePayload(chat, req.userId, req.body);
    if (scheduledFor !== undefined) {
        const at = new Date(scheduledFor);
        check(typeof scheduledFor === 'string' && at > new Date(),400,'Choose a future delivery time.');
        const ScheduledMessage = require('../models/ScheduledMessage');
        const row = await ScheduledMessage.create({...payload, chatId:chat._id, senderId:req.userId,
            senderOnly: await senderOnly(chat, req.userId),
            clientMessageId, scheduledFor:at});
        const scheduledMessage = row.toObject();
        delete scheduledMessage.privateEnvelope;
        delete scheduledMessage.senderOnly;
        return res.status(201).json({scheduledMessage});
    }
    const message = await commit({io:req.app.get('io'),chat,senderId:req.userId,payload,
        clientMessageId,fingerprint:fingerprint(payload)});
    res.status(201).json({message});
}));
function envelopeFor(row, author) {
    const keys = memberKeys(author);
    const key = keys.find(k => k.keyId === row.privateEnvelope.authorKeyId) || keys[0];
    if (!key) return null;
    return { ...row.privateEnvelope, chatId:row.chatId, clientMessageId:row.clientMessageId,
        author:{id:row.senderId,name:author.name,username:author.username,...key} };
}

// Keep envelopes out of normal history. Read a page of small inline messages
// with one access check and one sender lookup. Never claim a view-once here.
router.post('/letters/:chat/batch', route(async (req,res) => {
    const ids = req.body?.ids;
    check(Array.isArray(ids) && ids.length && ids.length <= 30 && ids.every(id),400,'Invalid messages.');
    const chat = await group(req.params.chat,req.userId);
    res.json(await readInlineLetters(req.userId, ids, [chat._id]));
}));

// The inbox needs only the visible last message from each accepted chat.
// Return the small envelopes together, without opening media or sending receipts.
router.post('/previews', route(async (req,res) => {
    const { ids, chatIds } = req.body || {};
    check(Array.isArray(ids) && ids.length && ids.length <= 30 && ids.every(id) &&
        Array.isArray(chatIds) && chatIds.length === ids.length && chatIds.every(id), 400, 'Invalid previews.');
    const chats = await Chat.find({
        _id: { $in: chatIds }, participants: req.userId, requestStatus: 'accepted',
    }).select('lastMessage senderPreviews.' + req.userId).lean();
    const latest = new Set(chats.flatMap(chat =>
        [chat.lastMessage, chat.senderPreviews?.[req.userId]].filter(Boolean).map(String)));
    res.set('Cache-Control', 'private, no-store');
    res.json(await readInlineLetters(req.userId, ids.filter(value => latest.has(value)), chats.map(chat => chat._id)));
}));

async function readInlineLetters(userId, ids, chatIds) {
    if (!ids.length) return { letters: {}, separate: [] };
    const { ObjectId } = require('mongoose').Types;
    const rows = await Message.aggregate([
        { $match: {
            _id:{$in:ids.map(value => new ObjectId(value))}, chatId:{$in:chatIds}, ...visible(userId),
            type:{$in:['sealed','poll']}, inlineEncrypted:true, 'viewOnce.enabled':{$ne:true},
            'privateEnvelope.recipients':{$elemMatch:{0:String(userId)}},
        } },
        // Bound the response before materializing it in Node. Chunk references
        // and larger files use the individual endpoint and load independently.
        { $project: { chatId:1, senderId:1, clientMessageId:1, privateEnvelope:{$cond:[
            {$lte:[{$bsonSize:'$privateEnvelope'}, 96 * 1024]}, '$privateEnvelope', null,
        ]} } },
    ]);
    const inline = [], separate = [];
    for (const row of rows) {
        if (!row.privateEnvelope || row.privateEnvelope.ciphertext.startsWith('message:')) separate.push(row._id);
        else inline.push(row);
    }
    const authors = await User.find({_id:{$in:inline.map(row => row.senderId)}})
        .select('name username +encryptionKey +deviceKeys').lean();
    const byId = new Map(authors.map(author => [String(author._id),author]));
    const letters = {};
    for (const row of inline) {
        const envelope = envelopeFor(row, byId.get(String(row.senderId)));
        if (envelope) letters[row._id] = envelope;
    }
    return {letters, separate};
}

const readLetter = route(async (req,res) => {
    check(id(req.params.message),400,'Invalid message.');
    const row = await Message.findOne({_id:req.params.message,type:{$in:['sealed','poll']},...visible(req.userId)})
        .select('chatId senderId clientMessageId viewOnce +privateEnvelope').lean();
    check(row?.privateEnvelope?.recipients?.some(([uid])=>uid === String(req.userId)),404,'Encrypted message unavailable.');
    const [chat,author] = await Promise.all([
        group(String(row.chatId),req.userId),
        User.findById(row.senderId).select('name username +encryptionKey +deviceKeys').lean(),
    ]);
    const envelope = envelopeFor(row, author);
    check(envelope,410,'Sender key unavailable.');
    if (row.viewOnce?.enabled) {
        await assertDirectAccess(chat);
        check(req.method === 'POST' && String(row.senderId) !== String(req.userId),403,'Open once as a recipient.');
        // Don't spend the recipient's only view while a new browser is waiting for history.
        if (Array.isArray(req.body?.keyIds)) {
            const keys = req.body.keyIds.slice(0, 2);
            check(envelope.recipients.some(([uid,kid]) => uid === String(req.userId) && keys.includes(kid)),
                409,'Approve this browser on your other device before opening.');
        }
    }
    else check(req.method === 'GET',400,'Invalid message.');
    envelope.ciphertext = await require('../services/cipherParts').load(row.chatId,envelope.ciphertext);
    if (row.viewOnce?.enabled) {
        const view = {userId:req.userId, viewedAt:null};
        const claimed = await Message.updateOne({_id:row._id, ...visible(req.userId), 'viewOnce.enabled':true,
            'viewOnce.views.userId':{$ne:req.userId}}, {$push:{'viewOnce.views':view}});
        check(claimed.modifiedCount,410,'Already viewed.');
        const io = req.app.get('io');
        const receipt = {chatId:row.chatId, messageId:row._id};
        io?.to('user:'+req.userId).emit('viewOnceOpened', receipt);

    }
    res.set('Cache-Control','private, no-store');
    res.json(envelope);
});
router.get('/letters/:message', readLetter);
router.post('/letters/:message/open', readLetter);
module.exports = router;
