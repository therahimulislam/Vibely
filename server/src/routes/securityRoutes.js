const router = require('express').Router();
const { createHash } = require('node:crypto');
const { authenticate } = require('../middleware/auth');
const { Subscription } = require('../models/Push');
const { vapid, subscriptionData } = require('../services/push');
const { iceConfiguration, relayConfigured } = require('../services/relay');
const User = require('../models/User');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { visible, commit, fingerprint } = require('../services/messageDelivery');
const { assertDirectAccess } = require('../services/privacy');
const { ensureCanPostInGroup } = require('../utils/chatRules');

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
const history = require('../services/callHistory');
router.get('/calls', history.list);
router.delete('/calls/:id', history.remove);
router.get('/', route(async (req,res) => {
    const user = await User.findById(req.userId).select('+encryptionKey');
    const subscription = await Subscription.exists({...owner(req),expiresAt:{$gt:new Date()}});
    res.json({ ...settings(user), relayAvailable:!!relayConfigured(), forcedRelay:process.env.TURN_RELAY_ONLY === '1',
        keyId:user.encryptionKey?.keyId || null, pushKey:vapid()?.publicKey || null, subscribed:!!subscription });
}));
router.patch('/', route(async (req,res) => {
    const changes = {};
    for (const key of Object.keys(settings(req.user))) {
        if (typeof req.body[key] === 'boolean') changes[key] = req.body[key];
    }
    check(Object.keys(changes).length,400,'Choose a privacy setting.');
    if (changes.relayOnly) check(relayConfigured(),503,'No private relay is configured.');
    const user = await User.findByIdAndUpdate(req.userId,{$set:changes},{new:true});
    req.app.get('io')?.to('user:'+req.userId).emit('privacyChanged',settings(user));
    res.json(settings(user));
}));
router.get('/ice', route(async (req,res) => res.json(iceConfiguration(req.user.relayOnly))));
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
    await assertDirectAccess(chat);
    return chat;
}
async function directory(chat) {
    const users = await User.find({_id:{$in:chat.participants}}).select('name username +encryptionKey').lean();
    check(users.length === chat.participants.length,409,'Participants changed. Reopen the conversation.');
    return users.map(user => ({id:String(user._id), name:user.name, username:user.username,
        keyId:user.encryptionKey?.keyId || null, publicKey:user.encryptionKey?.publicKey || null}))
        .sort((a,b)=>a.id.localeCompare(b.id));
}
router.post('/key', route(async (req,res) => {
    const { publicKey } = req.body;
    check(typeof publicKey === 'string' && publicKey.length <= 8192 && /^[A-Za-z0-9+/]+={0,2}$/.test(publicKey),
        400,'Invalid public key.');
    const bytes = Buffer.from(publicKey,'base64');
    check(bytes[0] === 0xc6 && bytes.length >= 200 && bytes.toString('base64') === publicKey,400,'Invalid public key.');
    const keyId = createHash('sha256').update(bytes).digest('hex');
    const saved = await User.updateOne({_id:req.userId,$or:[
        {encryptionKey:{$exists:false}},{'encryptionKey.keyId':keyId},
    ]},{$set:{encryptionKey:{keyId,publicKey}}});
    check(saved.matchedCount,409,'An encryption key already exists. Restore it from your backup.');
    res.json({keyId});
}));
router.get('/keys/:chat', route(async (req,res) => {
    const chat = await group(req.params.chat,req.userId);
    check(chat.participants.length <= 12,400,'Encrypted messages support up to 12 members.');
    res.json({members:await directory(chat)});
}));
router.post('/letters/:chat', route(async (req,res) => {
    const chat = await group(req.params.chat,req.userId);
    const { ciphertext, recipients, clientMessageId } = req.body;
    check(typeof clientMessageId === 'string' && /^[a-f0-9-]{36}$/.test(clientMessageId),400,'Invalid message ID.');
    check(typeof ciphertext === 'string' && ciphertext.length >= 160 && ciphertext.length <= 2200000 &&
        /^[a-zA-Z0-9+/]+={0,2}$/.test(ciphertext),400,'Invalid encrypted message.');
    const members = await directory(chat);
    check(members.length <= 12 && members.every(row => row.keyId) &&
        JSON.stringify(recipients) === JSON.stringify(members.map(row => [row.id,row.keyId])),
        409,'Members or keys changed. Verify recipients again.');
    // The server cannot inspect the attachment type, so honor restrictive media rules.
    if (chat.isGroup) await ensureCanPostInGroup(chat,req.userId,{messageType:'document'});
    const payload = { type:'sealed', privateEnvelope:{ciphertext,recipients} };
    const message = await commit({io:req.app.get('io'),chat,senderId:req.userId,payload,
        clientMessageId,fingerprint:fingerprint(payload)});
    res.status(201).json({message});
}));
router.get('/letters/:message', route(async (req,res) => {
    check(id(req.params.message),400,'Invalid message.');
    const row = await Message.findOne({_id:req.params.message,type:'sealed',...visible(req.userId)})
        .select('chatId senderId clientMessageId +privateEnvelope').lean();
    check(row?.privateEnvelope?.recipients?.some(([uid])=>uid === String(req.userId)),404,'Encrypted message unavailable.');
    await group(String(row.chatId),req.userId);
    const author = await User.findById(row.senderId).select('name username +encryptionKey').lean();
    check(author?.encryptionKey,410,'Sender key unavailable.');
    res.json({ ...row.privateEnvelope, chatId:row.chatId, clientMessageId:row.clientMessageId,
        author:{id:row.senderId,name:author.name,username:author.username,...author.encryptionKey} });
}));
module.exports = router;
