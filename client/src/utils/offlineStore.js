// A disposable local replica. Never put chat responses, tokens or object URLs
// in Cache Storage. IndexedDB holds authenticated ciphertext and a size index.
const encode = new TextEncoder();
const decode = new TextDecoder();
const MiB = 1024 * 1024;
const defaults = { limit: 256, days: 30, download: 'auto', prefetch: true };
const system = ['session', 'device', 'settings'];
let connection, active, expiryTimer;
let settings = defaults;
export const offlineSettings = () => settings;
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
export const canDownload = () => settings.download === 'always' ||
    (settings.download === 'auto' && !globalThis.navigator?.connection?.saveData);
export const canPrefetch = () => settings.prefetch && !isOffline() &&
    !globalThis.navigator?.connection?.saveData && !/2g/.test(globalThis.navigator?.connection?.effectiveType || '');

function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('vibely-offline', 1);
        request.onupgradeneeded = () => {
            for (const store of ['keys', 'records', 'sizes']) request.result.createObjectStore(store);
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => { db.close(); connection = null; };
            resolve(db);
        };
        request.onerror = () => reject(request.error);
    });
    return connection;
}

function transaction(db, stores, mode, start) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        const result = start(...stores.map(name => tx.objectStore(name)));
        tx.oncomplete = () => resolve(result?.result);
        tx.onabort = () => reject(tx.error);
    });
}

function valid(session) {
    return session && active === session && session.until > Date.now() &&
        session.token === localStorage.getItem('refreshToken');
}
export const offlineOwner = () => valid(active) ? active.uid : null;

async function open(session) {
    const db = await database();
    // The device secret never leaves IndexedDB. Derive a different non-extractable
    // key for every login, including a second login by the same person.
    const salt = encode.encode(session.token);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', salt));
    const scope = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') + ':';
    const candidate = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)),
        'HKDF', false, ['deriveKey']);
    if (!valid(session)) return;
    const root = await transaction(db, ['keys'], 'readwrite', keys => {
        const request = keys.get(scope);
        request.onsuccess = () => { if (!request.result) keys.put(candidate, scope); };
        return request;
    });
    // One browser profile has a single shared refresh token. Also collect
    // orphaned rows after a previous tab was killed during sign-out.
    if (valid(session)) {
        await transaction(db, ['keys','records','sizes'], 'readwrite', (keys, records, sizes) => {
            const list = keys.getAllKeys();
            list.onsuccess = () => {
                if (!valid(session)) return;
                for (const old of list.result) {
                    if (old === scope) continue;
                    const range = IDBKeyRange.bound(old, old + '\uffff');
                    keys.delete(old);
                    records.delete(range);
                    sizes.delete(range);
                }
            };
        });
    }
    const key = await crypto.subtle.deriveKey({
        name: 'HKDF', hash: 'SHA-256', salt, info: encode.encode('vibely/offline/v1/' + session.uid),
    }, root || candidate, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { db, scope, key };
}

export function startOfflineSession() {
    try {
        if (!globalThis.indexedDB || !globalThis.crypto?.subtle) return;
        const token = localStorage.getItem('refreshToken');
        if (!token || valid(active)) return;
        // The expiry is only an upper bound. Offline sign-in also requires the
        // matching encrypted snapshot from a previously successful API login.
        const { userId, exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (!userId || !Number.isFinite(exp) || exp * 1000 <= Date.now()) return;
        if (active) forgetSession();
        const session = active = { uid: userId, until: exp * 1000, token, pending: new Map(), generation: 0 };
        session.ready = open(session).catch(() => null);
        session.preferences = readLocal('settings').then(saved => {
            if (valid(session) && saved) settings = { ...defaults, ...saved };
        });
        const expire = () => {
            if (active !== session) return;
            const delay = session.until - Date.now();
            if (delay > 0) expiryTimer = setTimeout(expire, Math.min(2147483647, delay));
            else window.dispatchEvent(new Event('vibely:expired'));
        };
        expire();
        session.preferences.then(() => { if (valid(session)) maintain(session); });
    } catch { /* Private browsing, legacy sessions and disabled storage stay online-only. */ }
}

function parameters(id, iv) {
    return { name: 'AES-GCM', iv, additionalData: encode.encode('v1/' + id) };
}

export async function readLocal(name, binary = false) {
    const session = active;
    if (!valid(session)) return;
    const generation = session.generation;
    try {
        const { db, key, scope } = await session.ready;
        const id = scope + name;
        const row = await transaction(db, ['records'], 'readonly', records => records.get(id));
        if (!row) return;
        if (!system.includes(name)) {
            await session.preferences;
            if (row.saved < Date.now() - settings.days * 86400000) return;
        }
        const data = await crypto.subtle.decrypt(parameters(id, row.iv), key, row.data);
        if (valid(session) && generation === session.generation) return binary ? data : JSON.parse(decode.decode(data));
    } catch { /* A missing, corrupt or evicted record is just a miss. */ }
}

export async function writeLocal(name, value, binary = false, references = []) {
    const session = active;
    if (!valid(session)) return false;
    const ticket = { references };
    session.pending.set(name, ticket);
    const current = () => valid(session) && session.pending.get(name) === ticket;
    try {
        const { db, key, scope } = await session.ready;
        const id = scope + name;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const bytes = binary ? await value.arrayBuffer() : encode.encode(JSON.stringify(value));
        if (!current()) return false;
        const data = await crypto.subtle.encrypt(parameters(id, iv), key, bytes);
        const saved = Date.now();
        const commit = () => current() && transaction(db, ['records','sizes'], 'readwrite', (records, sizes) => {
            records.put({ iv, data, saved }, id);
            sizes.put({ id, saved, references, size: data.byteLength + iv.byteLength }, id);
        });
        try { await commit(); }
        catch (error) {
            if (error?.name !== 'QuotaExceededError') throw error;
            await maintain(session, { free: data.byteLength + MiB });
            await commit();
        }
        if (!current()) return false;
        clearTimeout(session.cleanup);
        session.cleanup = setTimeout(() => maintain(session), 500);
        return true;
    } catch { return false; }
    finally { if (session.pending.get(name) === ticket) session.pending.delete(name); }
}

async function maintain(session, { remove, logout, free = 0, inspect = false } = {}) {
    try {
        const { db, scope } = await session.ready;
        if (!logout && !valid(session)) return;
        const range = IDBKeyRange.bound(scope, scope + '\uffff');
        let used = 0;
        // Scan the small index and evict in one transaction. A delayed cleanup
        // must never delete a newer write for a recycled page number.
        await transaction(db, ['keys','records','sizes'], inspect ? 'readonly' : 'readwrite', (keys, records, sizes) => {
            if (logout) {
                keys.delete(scope);
                records.delete(range);
                sizes.delete(range);
                return;
            }
            const request = sizes.getAll(range);
            request.onsuccess = () => {
                const files = request.result.filter(row => !system.includes(row.id.slice(scope.length)));
                used = files.reduce((n, item) => n + item.size, 0);
                if (inspect) return;
                const limit = Math.min(used - free, settings.limit * MiB);
                const cutoff = Date.now() - settings.days * 86400000;
                // Reclaim bulky downloads before the small pages that make
                // every other cached conversation reachable when offline.
                const priority = row => {
                    if (row.saved < cutoff) return 0;
                    const name = row.id.slice(scope.length);
                    if (name === 'inbox') return 4;
                    if (name.startsWith('page/')) return 3;
                    return name.startsWith('file/') || row.size > 98304 ? 1 : 2;
                };
                if (!remove) files.sort((a,b) => priority(a) - priority(b) || a.saved - b.saved);
                for (const { id, saved, size, references } of files) {
                    if (remove ? remove(id.slice(scope.length), references) : used > limit || saved < cutoff) {
                        records.delete(id);
                        sizes.delete(id);
                        used -= size;
                    }
                }
            };
        });
        return used;
    } catch { return null; }
}

export const storageUsed = () => maintain(active, { inspect: true });
export async function changeOfflineSettings(next) {
    if (!valid(active)) return;
    settings = { ...settings, ...next };
    await writeLocal('settings', settings);
    return maintain(active);
}

export function removeLocal(matches = () => true) {
    if (!valid(active)) return;
    active.generation++;
    for (const [name, ticket] of active.pending) {
        if (!system.includes(name) && matches(name, ticket.references)) active.pending.delete(name);
    }
    return maintain(active, { remove: matches });
}

export function forgetSession() {
    const session = active;
    clearTimeout(expiryTimer);
    active = null;
    settings = defaults;
    if (session) {
        clearTimeout(session.cleanup);
        session.pending.clear();
        return maintain(session, { logout: true });
    }
}

if (typeof window !== 'undefined') window.addEventListener('vibely:logout', forgetSession);
