// Portable backups use a passphrase. Automatic enrollment uses the browser's
// non-extractable wrapping key in deviceIdentity.js.
const utf8 = new TextEncoder();
const parse = bytes => JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(bytes));
const encode = value => utf8.encode(JSON.stringify(value));
export const keySlot = uid => 'vibely:vault:1:' + uid;
export function pack(bytes) {
    if (bytes.toBase64) return bytes.toBase64();
    let output = '';
    for (let i=0; i<bytes.length; i+=16384) output += String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(output);
}
export function unpack(data) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data);
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i=0; i<bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
export const keyFingerprint = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    octet => octet.toString(16).padStart(2, '0')).join('');

async function derive(secret, salt) {
    const base = await crypto.subtle.importKey('raw', utf8.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', iterations:600000, salt}, base,
        {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
}
export async function wrap(uid, secret, data) {
    if (secret.trim().length < 14) throw Error('Choose a passphrase of at least 14 characters.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await derive(secret, salt);
    const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(['vibely',1,uid])},key,encode(data));
    return JSON.stringify({v:1,salt:pack(salt),iv:pack(iv),data:pack(new Uint8Array(ciphertext))});
}
export async function unwrap(uid, secret, file) {
    try {
        const envelope = JSON.parse(file);
        const iv = unpack(envelope.iv), salt = unpack(envelope.salt);
        if (iv.length !== 12 || salt.length !== 16 || envelope.v !== 1) throw Error();
        const key = await derive(secret, salt);
        return parse(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encode(['vibely',1,uid])},key,unpack(envelope.data)));
    } catch { throw Error('Check the passphrase, account and backup file.'); }
}

export async function createKeyPair() {
    const pgp = await getPgp();
    return pgp.generateKey({type:'curve25519', userIDs:[{name:'Vibely'}], format:'binary',config:{v6Keys:true}});
}

export async function generateIdentity(uid, secret) {
    const key = await createKeyPair();
    const backup = await wrap(uid,secret,{privateKey:pack(key.privateKey)});
    return { backup, publicKey:pack(key.publicKey), keyId:await keyFingerprint(key.publicKey) };
}

async function readIdentity(uid, secret, backup) {
    if (!backup || backup.length > 32000) throw Error('Choose a Vibely key backup.');
    const {privateKey} = await unwrap(uid,secret,backup);
    return identityFromBytes(uid,unpack(privateKey));
}

export async function identityFromBytes(uid, binaryKey) {
    const pgp = await getPgp();
    const key = await pgp.readPrivateKey({binaryKey});
    const publicBytes = key.toPublic().write();
    const keyId = await keyFingerprint(publicBytes);
    if (!key.isDecrypted()) throw Error('Unable to unlock the private key.');
    await key.validate();
    return {uid,key,keyId};
}

// Retry an interrupted enrollment without replacing its private key.
export async function resumeEnrollment(uid, secret, backup) {
    const {key} = await readIdentity(uid, secret, backup);
    return pack(key.toPublic().write());
}

export async function unlockIdentity(uid, secret, backup, expected) {
    const identity = await readIdentity(uid, secret, backup);
    if (!expected || identity.keyId !== expected) throw Error('This key does not match your account.');
    return identity;
}

let pgpPromise = null;
const getPgp = () => (pgpPromise ||= import('openpgp'));
const publicKeyCache = new Map();
const MAX_PUBLIC_KEYS = 500;
export function clearPublicKeyCache() {
    publicKeyCache.clear();
}

export const MAX_FILE_BYTES = 25 * 1024 ** 2;
export const MAX_MEMBERS = 11000;
// Includes base64 file data, the signed roster and message metadata.
const config = {maxDecompressedMessageSize:36 * 1024 ** 2};
async function readPublic(member) {
    const bytes = unpack(member.publicKey);
    if (bytes.length > 6144 || member.keyId !== await keyFingerprint(bytes)) throw Error('A public key changed. Verify it again.');
    const cached = publicKeyCache.get(member.keyId);
    if (cached) {
        publicKeyCache.delete(member.keyId);
        publicKeyCache.set(member.keyId, cached);
        return cached;
    }
    // All messages from one sender can share the same pending key parse.
    const pending = getPgp().then(async pgp => {
        const key = await pgp.readKey({binaryKey:bytes,config});
        if (key.isPrivate() || await keyFingerprint(key.write()) !== member.keyId) throw Error('Unexpected public key format.');
        return key;
    });
    publicKeyCache.set(member.keyId, pending);
    if (publicKeyCache.size > MAX_PUBLIC_KEYS) publicKeyCache.delete(publicKeyCache.keys().next().value);
    try { return await pending; }
    catch (error) {
        if (publicKeyCache.get(member.keyId) === pending) publicKeyCache.delete(member.keyId);
        throw error;
    }
}
export async function seal(identity, chatId, members, text, file, options = {}) {
    const memberHasKey = row => row.id === identity.uid &&
        (row.keyId === identity.keyId || (row.deviceKeys || []).some(k => k.keyId === identity.keyId));
    if (!members.some(memberHasKey)) throw Error('Your key is no longer current.');
    if (members.length > MAX_MEMBERS) throw Error('Groups support up to 11,000 members.');
    if (file?.size > MAX_FILE_BYTES) throw Error('Choose a file up to 25 MB.');
    if (text.length > 16000 || (!file && !text.trim())) throw Error('Write a message or attach a file.');
    const pgp = await getPgp();
    const keyEntries = [];
    const recipients = [];
    for (const row of members) {
        if (row.keyId && row.publicKey) {
            keyEntries.push({ keyId: row.keyId, publicKey: row.publicKey });
            recipients.push([row.id, row.keyId]);
        }
        for (const extra of row.deviceKeys || []) {
            if (extra?.keyId && extra?.publicKey) {
                keyEntries.push({ keyId: extra.keyId, publicKey: extra.publicKey });
                recipients.push([row.id, extra.keyId]);
            }
        }
    }
    const clientMessageId = options.clientMessageId || crypto.randomUUID();
    const content = {v:1, inline:!!options.inline, once:!!options.once, poll:options.poll, chatId, clientMessageId, recipients, sender:identity.uid, text,
        file:file && { mime:file.type, name:file.name, voice:options.voice || undefined,
            asDocument:options.asDocument || undefined, bytes:pack(new Uint8Array(await file.arrayBuffer())) }};
    const message = await pgp.createMessage({binary:encode(content)});
    const encryptionKeys = [];
    for (let i=0; i<keyEntries.length; i+=64) {
        encryptionKeys.push(...await Promise.all(keyEntries.slice(i,i+64).map(readPublic)));
    }
    const ciphertext = await pgp.encrypt({message, encryptionKeys,
        signingKeys:identity.key,format:'binary',config:{...config,aeadProtect:true}});
    return {ciphertext:pack(ciphertext),recipients,clientMessageId,authorKeyId:identity.keyId};
}
export function recipientIdentity(identity, recipients) {
    return [identity, identity.history].find(candidate => candidate && candidate.uid === identity.uid &&
        recipients?.some(([uid, keyId]) => uid === identity.uid && keyId === candidate.keyId));
}

export async function unseal(identity, envelope, reference, { attachmentBlob = false } = {}) {
    const pgp = await getPgp();
    const {author, ciphertext, recipients} = envelope;
    if (author.id !== (reference.senderId?._id || reference.senderId) || reference.chatId !== envelope.chatId ||
        reference.clientMessageId !== envelope.clientMessageId ||
        !recipients.some(([uid]) => uid === identity.uid) ||
        !recipients.some(([uid,keyId]) => uid === author.id && keyId === author.keyId)) throw Error('Unexpected participants.');
    const recipient = recipientIdentity(identity, recipients);
    if (!recipient) throw Object.assign(Error('Link your chat history.'), {code:'HISTORY_LINK_REQUIRED'});
    const message = await pgp.readMessage({binaryMessage:unpack(ciphertext),config});
    const {data, signatures} = await pgp.decrypt({message, decryptionKeys:recipient.key, expectSigned:true,
        verificationKeys:await readPublic(author), format:'binary', config});
    await signatures[0].verified;
    const body = parse(data);
    if (body.v !== 1 || body.sender !== author.id || body.clientMessageId !== envelope.clientMessageId ||
        body.chatId !== envelope.chatId || JSON.stringify(body.recipients) !== JSON.stringify(recipients) ||
        typeof body.text !== 'string' || body.text.length > 16000 ||
        (body.file && (typeof body.file.name !== 'string' || typeof body.file.bytes !== 'string'))) {
        throw Error('Message verification failed.');
    }
    if (body.file) {
        const bytes = unpack(body.file.bytes);
        if (bytes.length > MAX_FILE_BYTES) throw Error('Message verification failed.');
        if (attachmentBlob) {
            // Keep the validated bytes for preview and download. The renderer
            // chooses the safe MIME type before creating an object URL.
            body.file.blob = new Blob([bytes]);
            delete body.file.bytes;
        }
    }
    return body;
}

// Bind the transfer to this account, this receiving device and one short-lived request.
// A distinct payload format prevents a normal chat message being used as a transfer.
export async function shareHistoryKey(source, target) {
    const pgp = await getPgp();
    const payload = encode({purpose:'vibely-history-v1',uid:source.uid,request:target.id,
        device:target.keyId,privateKey:pack(source.key.write())});
    const message = await pgp.createMessage({binary:payload});
    const reply = await pgp.encrypt({message, encryptionKeys:await readPublic(target),
        signingKeys:source.key,format:'binary',config:{aeadProtect:true}});
    return pack(reply);
}

export async function receiveHistoryKey(identity, primary, transfer) {
    const pgp = await getPgp();
    const message = await pgp.readMessage({binaryMessage:unpack(transfer.reply)});
    const {data,signatures} = await pgp.decrypt({message, decryptionKeys:identity.key, expectSigned:true,
        verificationKeys:await readPublic(primary), format:'binary',config:{maxDecompressedMessageSize:16000}});
    await signatures[0].verified;
    const body = parse(data);
    if (body.purpose !== 'vibely-history-v1' || body.uid !== identity.uid ||
        body.request !== transfer.id || body.device !== identity.keyId) throw Error('Unexpected device transfer.');
    const history = await identityFromBytes(identity.uid, unpack(body.privateKey));
    if (history.keyId !== primary.keyId) throw Error('Unexpected history key.');
    return history;
}
