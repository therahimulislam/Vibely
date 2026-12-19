const parts = require('./cipherParts');
const MAX_MEMBERS = 11000;
const User = require('../models/User');

function check(ok, statusCode, message) {
    if (!ok) throw Object.assign(Error(message), {statusCode});
}

function memberKeys(user) {
    const keys = [];
    if (user?.encryptionKey?.keyId && user?.encryptionKey?.publicKey) {
        keys.push({keyId:user.encryptionKey.keyId, publicKey:user.encryptionKey.publicKey});
    }
    for (const row of user?.deviceKeys || []) {
        if (row?.keyId && row?.publicKey && !keys.some(k => k.keyId === row.keyId)) {
            keys.push({keyId:row.keyId, publicKey:row.publicKey});
        }
    }
    return keys;
}

function expectedRecipients(members) {
    const pairs = [];
    for (const row of members) {
        if (row.keyId) pairs.push([row.id, row.keyId]);
        for (const extra of row.deviceKeys || []) {
            if (extra.keyId) pairs.push([row.id, extra.keyId]);
        }
    }
    return pairs;
}

function authorKeyFor(member, authorKeyId) {
    if (!member) return null;
    if (!authorKeyId || authorKeyId === member.keyId) {
        return member.keyId && member.publicKey ? {keyId:member.keyId, publicKey:member.publicKey} : null;
    }
    return (member.deviceKeys || []).find(row => row.keyId === authorKeyId) || null;
}

async function directory(chat) {
    const users = await User.find({_id:{$in:chat.participants}}).select('name username +encryptionKey +deviceKeys').lean();
    check(users.length === chat.participants.length,409,'Participants changed. Reopen the conversation.');
    return users.map(user => {
        const keys = memberKeys(user);
        const primary = keys[0] || null;
        const extraKeys = keys.slice(1);
        return {
            id:String(user._id), name:user.name, username:user.username,
            keyId:primary?.keyId || null, publicKey:primary?.publicKey || null,
            ...(extraKeys.length ? {deviceKeys:extraKeys} : {}),
        };
    }).sort((a,b)=>a.id.localeCompare(b.id));
}

function validEnvelope(value, members, max = 48 * 1024 ** 2) {
    return typeof value?.clientMessageId === 'string' && /^[a-f0-9-]{36}$/.test(value.clientMessageId) &&
        typeof value.ciphertext === 'string' && value.ciphertext.length >= 160 && value.ciphertext.length <= max &&
        /^[a-zA-Z0-9+/]+={0,2}$/.test(value.ciphertext) &&
        members.length > 0 && members.length <= MAX_MEMBERS && members.every(row => row.keyId) &&
        JSON.stringify(value.recipients) === JSON.stringify(expectedRecipients(members));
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
        const author = members.find(row => row.id === String(uid));
        const hasValidKey = !data.authorKeyId || !!authorKeyFor(author, data.authorKeyId);
        const canonical = {
            ciphertext:data.ciphertext, recipients:data.recipients,
            clientMessageId:data.clientMessageId, sender:data.sender,
            ...(data.authorKeyId ? {authorKeyId:data.authorKeyId} : {}),
        };
        check(validEnvelope(data,members,6 * 1024 ** 2) && data.sender === String(uid) && hasValidKey &&
            raw === prefix + JSON.stringify(canonical), 400,error);
        result[field] = await parts.store(chat._id,'plan',raw);
    }
    return result;
}
function envelopeFields(value) {
    const {clientMessageId, recipients, ciphertext, authorKeyId} = value;
    return {clientMessageId, recipients, ciphertext, ...(authorKeyId ? {authorKeyId} : {})};
}

async function messagePayload(chat, sender, body) {
    const members = await directory(chat);
    check(validEnvelope(body, members),409,'Invalid envelope or changed keys. Verify recipients again.');
    const author = members.find(row => row.id === String(sender));
    const authorKeyId = typeof body.authorKeyId === 'string' ? body.authorKeyId : undefined;
    check(!authorKeyId || !!authorKeyFor(author, authorKeyId),409,'Your key is no longer current.');
    const {replyTo = null, ciphertext, recipients} = body;
    check(replyTo === null || (typeof replyTo === 'string' && /^[a-f0-9]{24}$/i.test(replyTo)),400,'Invalid reply.');
    // The service cannot distinguish a file from encrypted text.
    if (chat.isGroup) await require('../utils/chatRules').ensureCanPostInGroup(chat,sender,{messageType:'document'});
    const privateEnvelope = {
        ciphertext, recipients,
        ...(authorKeyId && authorKeyId !== author.keyId ? {authorKeyId} : {}),
    };
    const payload = {type:'sealed', inlineEncrypted:body.inline === true, replyTo, privateEnvelope};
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
module.exports = {MAX_MEMBERS, memberKeys, directory, validEnvelope, validatePlan, messagePayload, envelopeFields};
