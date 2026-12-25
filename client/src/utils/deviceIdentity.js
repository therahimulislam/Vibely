import { createKeyPair, identityFromBytes, keyFingerprint, keySlot, pack } from './vault';

// A record and its non-extractable wrapping key commit together. The API never
// receives the private bytes, device key or a passphrase.
const storeName = 'identities';
const associatedData = uid => new TextEncoder().encode(JSON.stringify(['vibely-device', 1, uid]));

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('vibely-keys', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('Close older Vibely tabs and try again.'));
    });
}

async function recordFor(uid, candidate) {
    const db = await openDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, candidate ? 'readwrite' : 'readonly');
            const store = tx.objectStore(storeName);
            const read = store.get(uid);
            read.onsuccess = () => {
                // A second tab can have finished generating a key while this tab was busy.
                if (!read.result && candidate) store.add(candidate, uid);
            };
            tx.oncomplete = () => resolve(read.result || candidate);
            tx.onabort = () => reject(tx.error || Error('Could not save the device key.'));
        });
    } finally {
        db.close();
    }
}

async function protect(uid, bytes) {
    const wrappingKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: associatedData(uid) }, wrappingKey, bytes
    );
    return { wrappingKey, encrypted, iv };
}

// Offline startup must never generate or enroll a replacement identity.
export async function localDevice(uid, keyId) {
    if (localStorage.getItem(keySlot(uid))) return { mode: 'manual', keyId };
    if (keyId && (await recordFor(uid))?.keyId === keyId) return { mode: 'ready', keyId };
    return null;
}

async function openRecord(uid, record, expected) {
    if (!record) throw Error('Restore your key backup on this browser.');
    const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: record.iv, additionalData: associatedData(uid) },
        record.wrappingKey, record.encrypted
    );
    const identity = await identityFromBytes(uid, new Uint8Array(bytes));
    if (expected && identity.keyId !== expected) throw Error('This device has a different key.');
    return { ...identity, automatic: true };
}

// Keep this browser's signing key separate from the key used for history and linking.
export async function saveHistoryKey(history) {
    const slot = history.uid + ':history';
    const candidate = await protect(slot, history.key.write());
    candidate.keyId = history.keyId;
    const saved = await recordFor(slot, candidate);
    await openRecord(slot, saved, history.keyId);
}

export async function openDeviceIdentity(uid, expected) {
    const identity = await openRecord(uid, await recordFor(uid), expected);
    const slot = uid + ':history';
    const record = await recordFor(slot);
    if (record) {
        const history = await openRecord(slot, record, record.keyId).catch(() => null);
        if (history) identity.history = { ...history, uid };
    }
    return identity;
}

export async function enrollAdditionalDevice(uid, publishDevice, current) {
    if (localStorage.getItem(keySlot(uid))) {
        throw Error('Unlock your encryption key in Privacy & recovery.');
    }
    if (!window.isSecureContext || !crypto.subtle || !window.indexedDB) {
        throw Error('Automatic keys need a secure browser with local storage.');
    }
    let record = await recordFor(uid);
    if (!record) {
        const pair = await createKeyPair();
        const candidate = await protect(uid, pair.privateKey);
        candidate.keyId = await keyFingerprint(pair.publicKey);
        if (!current()) return null;
        await recordFor(uid, candidate);
    }
    const identity = await openDeviceIdentity(uid);
    if (!current()) return null;
    const registeredKeyId = await publishDevice(pack(identity.key.toPublic().write()));
    if (!current()) return null;
    return { mode: 'ready', keyId: registeredKeyId || identity.keyId };
}

export async function prepareDevice(uid, expected, publish, current, deviceKeyIds = [], publishDevice = null) {
    // Keep passphrase-protected keys under their original unlock policy.
    if (localStorage.getItem(keySlot(uid))) return { mode: 'manual', keyId: expected };
    if (!window.isSecureContext || !crypto.subtle || !window.indexedDB) {
        throw Error('Automatic keys need a secure browser with local storage.');
    }
    let record = null;
    try {
        record = await recordFor(uid);
    } catch {
        record = null;
    }
    const known = new Set([expected, ...(deviceKeyIds || [])].filter(Boolean));
    // On a returning browser wait until the encrypted UI opens before loading
    // OpenPGP and decrypting the private key. That path verifies the actual bytes.
    if (record?.keyId && known.has(record.keyId)) return { mode: 'ready', keyId: record.keyId };
    // On a new browser or mobile device with no local key, silently register this
    // device key alongside the account's existing key (like WhatsApp multi-device)
    // so messaging and calling work immediately without prompting.
    if (!record && expected && publishDevice) {
        return enrollAdditionalDevice(uid, publishDevice, current);
    }
    if (!record && expected) return { mode: 'restore', keyId: expected };
    if (!record) {
        const pair = await createKeyPair();
        const candidate = await protect(uid, pair.privateKey);
        candidate.keyId = await keyFingerprint(pair.publicKey);
        if (!current()) return;
        await recordFor(uid, candidate);
    }
    // Re-read and validate the durable copy before publishing, even on retries.
    let identity;
    try {
        identity = await openDeviceIdentity(uid);
    } catch {
        // Recover automatically if IndexedDB kept a stale or corrupted record.
        if (publishDevice) return enrollAdditionalDevice(uid, publishDevice, current);
        throw Error('Could not open the saved device key.');
    }
    if (!current()) return;
    if (!expected) expected = await publish(pack(identity.key.toPublic().write()));
    if (identity.keyId !== expected && !known.has(identity.keyId)) {
        if (publishDevice) {
            const registered = await publishDevice(pack(identity.key.toPublic().write()));
            if (!current()) return;
            return { mode: 'ready', keyId: registered || identity.keyId };
        }
        return { mode: 'restore', keyId: expected };
    }
    return { mode: 'ready', keyId: identity.keyId };
}
