import { canDownload, isOffline, offlineOwner, readLocal, removeLocal, writeLocal } from './offlineStore';
import { eligible, rememberBody, savedBody } from './offlineMessages';
import api from '../api/axios';
import useAuthStore from '../store/useAuthStore';
import usePrivacy from '../store/usePrivacy';
import { openDeviceIdentity } from './deviceIdentity';
import { clearPublicKeyCache, keySlot, pack, seal, unseal } from './vault';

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
const previewListeners = new Map();
const inFlightReads = new Map(); // messageId -> { chatId, promise }
const pendingBatches = new Map(); // chatId -> reads queued in this render
const stagedSent = new Map(); // `${uid}:${chatId}:${clientMessageId}` -> { chatId, clientMessageId, body, expiresAt }

const estimateSize = body => {
    const file = body?.file;
    if (!file) return (body?.text?.length || 0) * 2;
    if (typeof file.blob?.size === 'number') return file.blob.size;
    if (typeof file.bytes === 'string') return Math.ceil(file.bytes.length * 0.75);
    return 0;
};

// Let an inbox row follow an open chat without retaining the decrypted file in the row.
export function onChatDecrypted(messageId, listener) {
    const listeners = previewListeners.get(messageId) || new Set();
    listeners.add(listener);
    previewListeners.set(messageId, listeners);
    return () => {
        listeners.delete(listener);
        if (!listeners.size) previewListeners.delete(messageId);
    };
}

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
    if (previewListeners.has(messageId)) queueMicrotask(() => {
        if (decryptedCache.get(messageId)?.body === body) {
            previewListeners.get(messageId)?.forEach(listener => listener(body));
        }
    });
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
    pendingBatches.clear();
    stagedSent.clear();
    clearPublicKeyCache();
}

export function evictDecryptedMessage(messageId) {
    removeLocal((name, ids) => name.endsWith('/' + messageId) || ids?.includes(messageId));
    const entry = decryptedCache.get(messageId);
    if (entry) {
        cachedBytes -= entry.size;
        decryptedCache.delete(messageId);
    }
    inFlightReads.delete(messageId);
}

export function evictDecryptedChat(chatId) {
    removeLocal(name => name.split('/')[1] === String(chatId));
    for (const [id, entry] of inFlightReads) {
        if (String(entry.chatId) === String(chatId)) inFlightReads.delete(id);
    }
    for (const [id, entry] of decryptedCache) {
        if (String(entry.chatId) === String(chatId)) {
            cachedBytes -= entry.size;
            decryptedCache.delete(id);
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

const envelopePath = message => 'manual/' + message.chatId + '/' + message._id;

export function primeChat(message, body, envelope) {
    if (!message?._id || !message.inlineEncrypted || message.viewOnce?.enabled || !body) return;
    const uid = useAuthStore.getState().user?._id;
    const senderId = message.senderId?._id || message.senderId;
    if (!uid || String(senderId) !== String(uid)) return;
    unstageSentContent(message.chatId, message.clientMessageId);
    cacheDecrypted(message._id, message.chatId, { ...body, inline: true, once: false });
    const { mode, keyId, identity } = usePrivacy.getState();
    if (offlineOwner() !== uid) return;
    if (mode === 'ready') rememberBody(message, body, keyId);
    // Passphrase devices retain only the signed envelope, never a copy
    // that could be opened with the login alone.
    if (mode === 'manual' && identity && envelope && eligible(message) && !body.once && !message.isDeleted) {
        const { ciphertext, recipients, clientMessageId } = envelope;
        writeLocal(envelopePath(message), {
            chatId:message.chatId, ciphertext, recipients, clientMessageId,
            author:{ id:uid, keyId:identity.keyId, publicKey:pack(identity.key.toPublic().write()) },
        });
    }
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
    if (next.keyId !== prev.keyId || (prev.mode === 'ready' && next.mode !== 'ready') ||
        (next.mode === 'manual' && !next.identity && prev.identity)) clearPrivateCaches();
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

export function isTemporaryReadError(error) {
    const status = error?.response?.status;
    return status === 408 || status === 429 || status >= 500 ||
        ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error?.code);
}

// Retry a failed history request once, keeping a batch together on reconnect.
// Never replay a send, a view-once claim, or a failed verification.
async function readWithRetry(request, stillCurrent) {
    try {
        return await request();
    } catch (error) {
        if (!isTemporaryReadError(error) || error.response?.status === 429 || !navigator.onLine) throw error;
        await new Promise(resolve => setTimeout(resolve, 500));
        if (!stillCurrent() || !navigator.onLine) throw error;
        return request();
    }
}

// React mounts a page of bubbles together. Collect those reads for one
// microtask. Only a single thread read needs no batch round trip.
async function fetchPage(chatId, batch) {
    if (pendingBatches.get(chatId) === batch) pendingBatches.delete(chatId);
    if (batch.owner !== useAuthStore.getState().user?._id) throw new DOMException('Aborted', 'AbortError');
    const ids = [...batch.reads.keys()];
    const previews = batch.previewOnly;
    if (!previews && ids.length === 1 && !batch.reads.get(ids[0]).smallOnly) return null;
    const url = previews ? '/security/previews' : '/security/letters/' + chatId + '/batch';
    const payload = previews ? { ids, chatIds: ids.map(id => batch.reads.get(id).chatId) } : { ids };
    let page;
    try {
        const response = await readWithRetry(
            () => api.post(url, payload, {timeout:20000}),
            () => ids.some(id => inFlightReads.get(id) === batch.reads.get(id)),
        );
        page = response.data;
    } catch (error) {
        // Allow a frontend rollout ahead of the API.
        if (error.response?.status === 404 && error.response.data?.error === 'Route not found') return null;
        throw error;
    }

    if (previews) return page;

    // Run at most two large files per page at a time, newest first. Each
    // slot includes decryption so decoded files don't pile up on phones.
    const files = ids.filter(id => page.separate.includes(id)).reverse();
    for (let i = 2; i < files.length; i++) {
        batch.reads.get(files[i]).after = batch.reads.get(files[i-2]).promise;
    }
    return page;
}

async function inlineEnvelope({chatId, _id}, owner, entry) {
    const scope = entry.previewOnly ? 'inbox' : chatId;
    let batch = pendingBatches.get(scope);
    if (!batch || batch.owner !== owner || batch.reads.size === 30) {
        batch = { owner, previewOnly: entry.previewOnly, reads: new Map() };
        pendingBatches.set(scope, batch);
        // Visibility callbacks for adjacent inbox rows can span several microtasks.
        const delay = entry.previewOnly ? 16 : offlineOwner() ? 8 : 0;
        const ready = delay ? new Promise(resolve => setTimeout(resolve, delay)) : Promise.resolve();
        batch.result = ready.then(() => fetchPage(scope, batch));
    }
    batch.reads.set(_id, entry);
    let page = await batch.result;
    if (!page && entry.previewOnly) {
        // Older APIs already support bounded single-chat batches.
        ({ data: page } = await api.post('/security/letters/' + chatId + '/batch', { ids: [_id] }));
    }
    if (page?.letters[_id]) return page.letters[_id];
    if (page && !page.separate.includes(_id)) throw Error('Encrypted message unavailable.');
    // A separate envelope can contain a 25 MB file. Only fetch it in the thread.
    if (entry.previewOnly) return null;
    if (entry.smallOnly) throw Object.assign(Error('Tap to download'), { code: 'DOWNLOAD_REQUIRED' });
    if (entry.after) await entry.after.catch(() => {});
    if (owner !== useAuthStore.getState().user?._id || inFlightReads.get(_id) !== entry) {
        throw new DOMException('Aborted', 'AbortError');
    }
    const { data } = await readWithRetry(
        () => api.get('/security/letters/' + _id, {timeout:120000}),
        () => inFlightReads.get(_id) === entry,
    );
    return data;
}

export async function readChat(message, signal, { previewOnly = false, prefetch = false, forceDownload = false, onThumbnail, onClaim } = {}) {
    const once = !!message.viewOnce?.enabled;
    if (previewOnly && (once || !message.inlineEncrypted || message.isDeleted || Date.parse(message.expiresAt) <= Date.now())) return null;
    if (!once) {
        const cached = peekChat(message);
        if (cached) return cached;
        const existing = inFlightReads.get(message._id);
        // A full chat read must never be limited by a racing inbox request.
        if (existing && (previewOnly || (!existing.previewOnly && !existing.prefetch && !(forceDownload && existing.smallOnly)))) {
            return withAbort(existing.promise, signal);
        }
    }
    const owner = useAuthStore.getState().user?._id;
    const entry = { chatId: message.chatId, previewOnly, prefetch, smallOnly: prefetch || (!forceDownload && !canDownload()) };
    entry.promise = (async () => {
        // View-once claims wait for a usable device and bypass every cache.
        let key, data;
        if (once) {
            key = await device();
            ({ data } = await api.post('/security/letters/' + message._id + '/open', {}, { signal }));
            if (owner === useAuthStore.getState().user?._id) onClaim?.();
        } else {
            if (owner && offlineOwner() === owner) {
                key = await device();
                const saved = await savedBody(message, key, checkPin, {
                    previewOnly: previewOnly || prefetch, onThumbnail, current: () => inFlightReads.get(message._id) === entry,
                });
                current(key);
                if (entry !== inFlightReads.get(message._id)) throw new DOMException('Aborted', 'AbortError');
                if (saved) {
                    // A preview can include the filename without reading the whole video.
                    if (!saved.file || saved.file.blob) cacheDecrypted(message._id, message.chatId, saved);
                    return saved;
                }
                if (!key.automatic && eligible(message) && !message.isDeleted) data = await readLocal(envelopePath(message));
                if (!data && isOffline()) throw Object.assign(Error('Not downloaded'), {code: 'ERR_NETWORK'});
                if (!data) data = await inlineEnvelope(message, owner, entry);
            } else {
                [key, data] = await Promise.all([device(), inlineEnvelope(message, owner, entry)]);
            }
            if (!data) return null;
        }
        current(key);
        checkPin(key.uid, data.author);
        const body = await unseal(key, data, message, { attachmentBlob: true });
        current(key);
        if (!body.inline || !!body.once !== once) throw Error('Open privately');
        if (!once && inFlightReads.get(message._id) === entry) {
            cacheDecrypted(message._id, message.chatId, body);
            if (key.automatic) rememberBody(message, body, key.keyId, data.author);
            else if (eligible(message) && message.inlineEncrypted && !message.isDeleted) writeLocal(envelopePath(message), data);
        }
        return body;
    })();
    if (once) return entry.promise;
    inFlightReads.set(message._id, entry);
    const finish = () => {
        if (inFlightReads.get(message._id) === entry) inFlightReads.delete(message._id);
    };
    entry.promise.then(finish, finish);
    return withAbort(entry.promise, signal);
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
