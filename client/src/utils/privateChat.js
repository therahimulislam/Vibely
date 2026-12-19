import api from '../api/axios';
import useAuthStore from '../store/useAuthStore';
import usePrivacy from '../store/usePrivacy';
import { openDeviceIdentity } from './deviceIdentity';
import { seal, unseal } from './vault';

function current(identity) {
    const state = usePrivacy.getState();
    if (useAuthStore.getState().user?._id !== identity.uid || identity.keyId !== state.keyId ||
        (!identity.automatic && identity !== state.identity)) throw Error('Unlock your encryption key to continue.');
}

export async function device() {
    const uid = useAuthStore.getState().user?._id;
    if (!uid) throw Error('Sign in again.');
    if (['idle','loading','error'].includes(usePrivacy.getState().mode)) await usePrivacy.getState().prepare(uid);
    const { mode, identity, keyId } = usePrivacy.getState();
    const key = identity || (mode === 'ready' && await openDeviceIdentity(uid, keyId));
    if (!key) throw Error('Open Privacy & recovery to unlock or restore your encryption key.');
    current(key);
    return key;
}

export function checkPin(uid, member) {
    const pin = localStorage.getItem('vibely:verified:' + uid + ':' + member.id);
    if (pin && pin !== member.keyId) throw Error('A verified key changed. Check it before continuing.');
}

async function participants(chatId, identity) {
    const {data} = await api.get('/security/keys/' + chatId, {timeout:10000});
    for (const row of data.members) {
        if (!row.keyId || !row.publicKey) throw Error('Waiting for ' + row.name + ' to sign in and set up encryption. Retry after setup.');
        checkPin(identity.uid, row);
    }
    return data.members;
}

export async function encryptChat(chatId, text, file, clientMessageId, options = {}) {
    const key = await device();
    const members = await participants(chatId, key);
    const result = await seal(key, chatId, members, text, file, {clientMessageId, inline:true, ...options});
    current(key);
    return {...result, inline:true, once:options.once, pollIds:options.poll?.map(o=>o.optionId)};
}

export async function readChat(message, signal) {
    const key = await device();
    const url = '/security/letters/' + message._id;
    const {data} = message.viewOnce?.enabled ? await api.post(url + '/open', {}, {signal}) : await api.get(url, {signal});
    checkPin(key.uid, data.author);
    const body = await unseal(key, data, message);
    current(key);
    if (!body.inline || !!body.once !== !!message.viewOnce?.enabled) throw Error('Open privately');
    return body;
}

const prefix = 'vibely-plan-v1:';
export async function protectPlan(chatId, input, board) {
    const result = {...input};
    const fields = ['title','location'].filter(field => input[field]);
    if (!fields.length) return result;
    const key = await device();
    const members = await participants(chatId, key);
    for (const field of fields) {
        const value = input[field].trim();
        if (!value) { result[field] = ''; continue; }
        const previous = board?.plan;
        if (input.action === 'edit' && previous?.[field] === value && previous.encrypted?.[field]) {
            const old = JSON.parse(previous.encrypted[field].slice(prefix.length));
            if (JSON.stringify(old.recipients) === JSON.stringify(members.map(m => [m.id,m.keyId]))) {
                result[field] = previous.encrypted[field];
                continue;
            }
        }
        const envelope = await seal(key, 'plan:' + chatId + ':' + field, members, value);
        result[field] = prefix + JSON.stringify({...envelope, sender:key.uid});
    }
    current(key);
    return result;
}

export async function readPlan(chatId, board) {
    const rows = [board.plan, ...(board.decisions || []), ...(board.events || []),
        ...(board.events || []).map(row => row.previous)].filter(Boolean);
    const seen = new Map();
    const fields = new Map();
    let identity, directory;
    for (const row of rows) {
        for (const field of ['title','location']) {
            let value = row[field];
            if (/^plan:[a-f0-9]{64}$/.test(value)) {
                try {
                    if (!fields.has(value)) {
                        const response = await api.get('/planning/' + chatId + '/fields/' + value.slice(5));
                        fields.set(value,response.data.value);
                    }
                    value = fields.get(value);
                    if (!value.startsWith(prefix)) throw Error();
                } catch {
                    row[field] = 'Encrypted · unavailable';
                    row.canEdit = false;
                    continue;
                }
            }
            if (!value?.startsWith(prefix)) continue;
            const cacheKey = field + value;
            if (!seen.has(cacheKey)) {
                try {
                    identity ||= device();
                    const key = await identity;
                    directory ||= api.get('/security/keys/' + chatId);
                    const envelope = JSON.parse(value.slice(prefix.length));
                    const author = (await directory).data.members.find(m => m.id === envelope.sender);
                    checkPin(key.uid, author);
                    const context = 'plan:' + chatId + ':' + field;
                    const body = await unseal(key, {...envelope, author, chatId:context},
                        {senderId:author.id, chatId:context, clientMessageId:envelope.clientMessageId});
                    current(key);
                    seen.set(cacheKey, body.text);
                } catch { seen.set(cacheKey, null); }
            }
            row.encrypted = {...row.encrypted, [field]:value};
            row[field] = seen.get(cacheKey) ?? 'Encrypted · unavailable';
            if (!seen.get(cacheKey)) row.canEdit = false;
        }
    }
    return board;
}

export async function encryptPoint(chatId, point) {
    const key = await device();
    const members = await participants(chatId, key);
    const result = await seal(key, 'location:' + chatId, members, JSON.stringify(point));
    current(key);
    return result;
}

export async function readPoint(message, envelope) {
    const key = await device();
    const senderId = message.senderId?._id || message.senderId;
    const {data} = await api.get('/security/keys/' + message.chatId);
    const author = data.members.find(row => row.id === senderId);
    checkPin(key.uid, author);
    const chatId = 'location:' + message.chatId;
    const body = await unseal(key, {...envelope, author, chatId},
        {senderId, chatId, clientMessageId:envelope.clientMessageId});
    current(key);
    const {latitude, longitude, accuracy} = JSON.parse(body.text);
    if (![latitude, longitude, accuracy].every(Number.isFinite) || Math.abs(latitude)>90 ||
        Math.abs(longitude)>180 || accuracy<0) throw Error('Invalid location');
    return {latitude, longitude, accuracy};
}
