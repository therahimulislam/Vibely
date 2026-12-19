const parts = require('./cipherParts');
const MAX_MEMBERS = 11000;
const User = require('../models/User');
function check(ok, statusCode, message) {
    if (!ok) throw Object.assign(Error(message), {statusCode});
}
async function directory(chat) {
    const users = await User.find({_id:{$in:chat.participants}}).select('name username +encryptionKey').lean();
    check(users.length === chat.participants.length,409,'Participants changed. Reopen the conversation.');
    return users.map(user => ({id:String(user._id), name:user.name, username:user.username,
        keyId:user.encryptionKey?.keyId || null, publicKey:user.encryptionKey?.publicKey || null}))
        .sort((a,b)=>a.id.localeCompare(b.id));
}

function validEnvelope(value, members, max = 48 * 1024 ** 2) {
    return typeof value?.clientMessageId === 'string' && /^[a-f0-9-]{36}$/.test(value.clientMessageId) &&
        typeof value.ciphertext === 'string' && value.ciphertext.length >= 160 && value.ciphertext.length <= max &&
        /^[a-zA-Z0-9+/]+={0,2}$/.test(value.ciphertext) &&
        members.length > 0 && members.length <= MAX_MEMBERS && members.every(row => row.keyId) &&
        JSON.stringify(value.recipients) === JSON.stringify(members.map(row => [row.id,row.keyId]));
}

const prefix = 'vibely-plan-v1:';
async function validatePlan(chat, uid, input) {
    if (!['create','edit','decide','revise'].includes(input.action)) return input;
    const result = {...input};
    const members = await directory(chat);
    for (const field of ['title','location']) {
        const raw = input[field];
        if (field === 'location' && !raw) continue;
        const error = 'An encrypted plan for the current members is required.';
        check(typeof raw === 'string' && raw.startsWith(prefix) && raw.length <= 7 * 1024 ** 2,400,error);
        let data;
        try { data = JSON.parse(raw.slice(prefix.length)); } catch { check(false,400,error); }
        check(validEnvelope(data,members,6 * 1024 ** 2) && data.sender === String(uid) &&
            raw === prefix + JSON.stringify({ciphertext:data.ciphertext, recipients:data.recipients,
                clientMessageId:data.clientMessageId, sender:data.sender}), 400,error);
        result[field] = await parts.store(chat._id,'plan',raw);
    }
    return result;
}
function envelopeFields(value) {
    const {clientMessageId, recipients, ciphertext} = value;
    return {clientMessageId, recipients, ciphertext};
}

async function messagePayload(chat, sender, body) {
    const members = await directory(chat);
    check(validEnvelope(body, members),409,'Invalid envelope or changed keys. Verify recipients again.');
    const {replyTo = null, ciphertext, recipients} = body;
    check(replyTo === null || (typeof replyTo === 'string' && /^[a-f0-9]{24}$/i.test(replyTo)),400,'Invalid reply.');
    // The service cannot distinguish a file from encrypted text.
    if (chat.isGroup) await require('../utils/chatRules').ensureCanPostInGroup(chat,sender,{messageType:'document'});
    const payload = {type:'sealed', inlineEncrypted:body.inline === true, replyTo, privateEnvelope:{ciphertext,recipients}};
    if (body.once) {
        check(body.inline === true,400,'Invalid view-once attachment.');
        payload.viewOnce = {enabled:true, durationSeconds:10};
    }
    if (body.pollIds) {
        const ids = body.pollIds;
        check(chat.isGroup && body.inline === true && !body.once && !body.scheduledFor &&
            Array.isArray(ids) && ids.length >= 2 && ids.length <= 10 && new Set(ids).size === ids.length &&
            ids.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)),400,'Invalid poll.');
        payload.type = 'poll';
        payload.poll = {question:'Encrypted poll', options:ids.map(optionId => ({optionId,text:'Encrypted choice',votes:[]}))};
    }
    payload.privateEnvelope.ciphertext = await parts.store(chat._id,'message',ciphertext);
    return payload;
}
module.exports = {MAX_MEMBERS, directory, validEnvelope, validatePlan, messagePayload, envelopeFields};
