// Per-tab cache. Available to scripts running in the signed-in page.
const encoder = new TextEncoder();
async function sessionKey(owner, storageKey) {
    const token = localStorage.getItem('refreshToken');
    if (!owner || !token) throw new Error('Signed out');
    const seed = await crypto.subtle.importKey('raw', encoder.encode(token), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({
        name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(owner), info: encoder.encode(storageKey),
    }, seed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(owner, storageKey, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await sessionKey(owner, storageKey);
    const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(data)));
    return JSON.stringify([...iv, ...new Uint8Array(payload)]);
}

export async function readSealed(owner, storageKey) {
    const bytes = new Uint8Array(JSON.parse(sessionStorage.getItem(storageKey) || '[]'));
    if (!bytes.length) return [];
    const payload = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) },
        await sessionKey(owner, storageKey), bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(payload));
}
