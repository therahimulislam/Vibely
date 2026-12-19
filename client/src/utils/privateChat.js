import api from '../api/axios';
import useAuthStore from '../store/useAuthStore';
import usePrivacy from '../store/usePrivacy';
import { openDeviceIdentity } from './deviceIdentity';
import { clearPublicKeyCache, keySlot, seal, unseal } from './vault';

export function resolveAuthorKey(member, authorKeyId) {
    if (!member) return null;
    if (!authorKeyId || authorKeyId === member.keyId) return member;
    const match = (member.deviceKeys || []).find(k => k.keyId === authorKeyId);
    return match ? { ...member, keyId: match.keyId, publicKey: match.publicKey } : member;
}

const MAX_CACHE_ENTRIES = 300;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_STAGED = 50;
const STAGED_TTL_MS = 5 * 60 * 1000;

let cachedDevice = null; // { uid, keyId, promise }
const decryptedCache = new Map(); // messageId -> { body, chatId, size }
let cachedBytes = 0;
const inFlightReads = new Map(); // messageId -> Promise<body>
const stagedSent = new Map(); // `${uid}:${chatId}:${clientMessageId}` -> { chatId, clientMessageId, body, expiresAt }

const estimateSize = body => {
    const file = body?.file;
    if (!file) return (body?.text?.length || 0) * 2;
    if (typeof file.blob?.size === 'number') return file.blob.size;
    if (typeof file.bytes === 'string') return Math.ceil(file.bytes.length * 0.75);
    return 0;
};

function cacheDecrypted(messageId, chatId, body) {
    if (!messageId || !body) return;
    const previous = decryptedCache.get(messageId);
    if (previous) {
        cachedBytes -= previous.size;
        decryptedCache.delete(messageId);
    }
    const size = estimateSize(body);
    decryptedCache.set(messageId, { body, chatId, size });
    cachedBytes += size;
    while (decryptedCache.size > 1 && (decryptedCache.size > MAX_CACHE_ENTRIES || cachedBytes > MAX_CACHE_BYTES)) {
        const oldestKey = decryptedCache.keys().next().value;
        const oldest = decryptedCache.get(oldestKey);
        cachedBytes -= oldest?.size || 0;
        decryptedCache.delete(oldestKey);
    }
}

export function clearPrivateCaches() {
    cachedDevice = null;
    decryptedCache.clear();
    cachedBytes = 0;
    inFlightReads.clear();
    stagedSent.clear();
    clearPublicKeyCache();
}

export function evictDecryptedMessage(messageId) {
    const entry = decryptedCache.get(messageId);
    if (entry) {
        cachedBytes -= entry.size;
        decryptedCache.delete(messageId);
    }
    inFlightReads.delete(messageId);
}

export function evictDecryptedChat(chatId) {
    for (const [id, entry] of decryptedCache) {
        if (String(entry.chatId) === String(chatId)) {
            cachedBytes -= entry.size;
            decryptedCache.delete(id);
            inFlightReads.delete(id);
        }
    }
}

function purgeExpiredStaged() {
    const now = Date.now();
    for (const [key, entry] of stagedSent) {
        if (entry.expiresAt <= now) stagedSent.delete(key);
    }
}

const stagedKey = (uid, chatId, clientMessageId) => `${uid}:${chatId}:${clientMessageId}`;

export function stageSentContent(chatId, clientMessageId, body) {
    const uid = useAuthStore.getState().user?._id;
    if (!uid || !chatId || !clientMessageId || !body || body.once) return;
    purgeExpiredStaged();
    const key = stagedKey(uid, chatId, clientMessageId);
    stagedSent.delete(key);
    stagedSent.set(key, { chatId, clientMessageId, body: { ...body, inline: true, once: false }, expiresAt: Date.now() + STAGED_TTL_MS });
    while (stagedSent.size > MAX_STAGED) stagedSent.delete(stagedSent.keys().next().value);
}

export function unstageSentContent(chatId, clientMessageId) {
    const uid = useAuthStore.getState().user?._id;
    if (!uid || !chatId || !clientMessageId) return;
    stagedSent.delete(stagedKey(uid, chatId, clientMessageId));
}

export function primeChat(message, body) {
    if (!message?._id || !message.inlineEncrypted || message.viewOnce?.enabled || !body) return;
    const uid = useAuthStore.getState().user?._id;
    const senderId = message.senderId?._id || message.senderId;
    if (!uid || String(senderId) !== String(uid)) return;
    unstageSentContent(message.chatId, message.clientMessageId);
    cacheDecrypted(message._id, message.chatId, { ...body, inline: true, once: false });
}

export function peekChat(message) {
    if (!message?._id || !message.inlineEncrypted || message.viewOnce?.enabled) return null;
    const cached = decryptedCache.get(message._id);
    if (cached) {
        decryptedCache.delete(message._id);
        decryptedCache.set(message._id, cached);
        return cached.body;
    }
    const uid = useAuthStore.getState().user?._id;
    const senderId = message.senderId?._id || message.senderId;
    if (uid && message.clientMessageId && String(senderId) === String(uid)) {
        const key = stagedKey(uid, message.chatId, message.clientMessageId);
        const staged = stagedSent.get(key);
        if (staged && staged.expiresAt > Date.now() && String(staged.chatId) === String(message.chatId)) {
            stagedSent.delete(key);
            cacheDecrypted(message._id, message.chatId, staged.body);
            return staged.body;
        }
        if (staged) stagedSent.delete(key);
    }
    return null;
}

const withAbort = (promise, signal) => {
    if (!signal) return promise;
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
        promise.then(
            value => { signal.removeEventListener('abort', onAbort); resolve(value); },
            error => { signal.removeEventListener('abort', onAbort); reject(error); },
        );
    });
};

useAuthStore.subscribe((next, prev) => {
    if (next.user?._id !== prev.user?._id) clearPrivateCaches();
});
usePrivacy.subscribe((next, prev) => {
    if (next.keyId !== prev.keyId || (prev.mode === 'ready' && next.mode !== 'ready')) {
        cachedDevice = null;
    }
    if (next.mode === 'manual' && !next.identity && prev.identity) {
        decryptedCache.clear();
        cachedBytes = 0;
        inFlightReads.clear();
        stagedSent.clear();
    }
});
if (typeof window !== 'undefined') {
    window.addEventListener('vibely:logout', clearPrivateCaches);
    window.addEventListener('pagehide', clearPrivateCaches);
}

function current(identity) {
    const state = usePrivacy.getState();
    if (useAuthStore.getState().user?._id !== identity.uid || identity.keyId !== state.keyId ||
        (!identity.automatic && identity !== state.identity)) throw Error('Unlock your encryption key to continue.');
}

async function automaticDevice(uid, keyId) {
    if (!cachedDevice || cachedDevice.uid !== uid || cachedDevice.keyId !== keyId) {
        const entry = { uid, keyId, promise: null };
        entry.promise = openDeviceIdentity(uid, keyId).catch(error => {
            if (cachedDevice === entry) cachedDevice = null;
            throw error;
        });
        cachedDevice = entry;
    }
    return cachedDevice.promise;
}

export async function device() {
    const uid = useAuthStore.getState().user?._id;
    if (!uid) throw Error('Sign in again.');
    if (['idle','loading','error'].includes(usePrivacy.getState().mode)) await usePrivacy.getState().prepare(uid);
    // Automatically register this browser as an additional device when no manual
    // passphrase backup exists locally, matching WhatsApp's multi-device UX.
    if (usePrivacy.getState().mode === 'restore' && !localStorage.getItem(keySlot(uid))) {
        await usePrivacy.getState().enrollDevice(uid);
    }
    const { mode, identity, keyId } = usePrivacy.getState();
    const key = identity || (mode === 'ready' && await automaticDevice(uid, keyId));
    if (!key) throw Error('Unlock your encryption key in Privacy & recovery.');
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
    const once = !!message.viewOnce?.enabled;
    if (!once) {
        const cached = peekChat(message);
        if (cached) return cached;
        const existing = inFlightReads.get(message._id);
        if (existing) return withAbort(existing, signal);
    }
    const owner = useAuthStore.getState().user?._id;
    const task = (async () => {
        const key = await device();
        const url = '/security/letters/' + message._id;
        const {data} = once ? await api.post(url + '/open', {}, {signal}) : await api.get(url);
        checkPin(key.uid, data.author);
        const body = await unseal(key, data, message);
        current(key);
        if (!body.inline || !!body.once !== once) throw Error('Open privately');
        if (!once && useAuthStore.getState().user?._id === owner) {
            cacheDecrypted(message._id, message.chatId, body);
        }
        return body;
    })();
    if (once) return task;
    inFlightReads.set(message._id, task);
    task.finally(() => {
        if (inFlightReads.get(message._id) === task) inFlightReads.delete(message._id);
    });
    return withAbort(task, signal);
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
        const { authorKeyId, ...rest } = envelope;
        result[field] = prefix + JSON.stringify({
            ...rest, sender: key.uid,
            ...(authorKeyId && authorKeyId !== members.find(m => m.id === key.uid)?.keyId ? { authorKeyId } : {}),
        });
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
                    const member = (await directory).data.members.find(m => m.id === envelope.sender);
                    const author = resolveAuthorKey(member, envelope.authorKeyId);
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
    const member = data.members.find(row => row.id === senderId);
    const author = resolveAuthorKey(member, envelope.authorKeyId);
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
