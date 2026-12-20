import { offlineOwner, readLocal, writeLocal } from './offlineStore';

export const eligible = row => !!row?._id && !row.expiresAt && !row.viewOnce?.enabled &&
    !row.privateEnvelope && !row.locationPoint && row.type !== 'location' &&
    (row.type !== 'sealed' || (row.inlineEncrypted && !row.text)) &&
    (!row.replyTo || eligible(row.replyTo));

const path = ({ chatId, _id }, kind) => kind + '/' + chatId + '/' + _id;
const sender = row => row.senderId?._id || row.senderId;

// Called only after unseal verifies the signature and context, or on a
// confirmed local send. Store no recipient list, public keys or base64 files.
export function rememberBody(message, body, keyId, author) {
    if (!offlineOwner() || !keyId || !eligible(message) || !message.inlineEncrypted ||
        message.isDeleted || !message.clientMessageId || body.once) return;
    const { file, text, poll } = body;
    if (file && !(file.blob instanceof Blob)) return;
    const summary = file && { name: file.name, mime: file.mime, voice: file.voice, asDocument: file.asDocument };
    if (file) writeLocal(path(message, 'file'), file.blob, true);
    writeLocal(path(message, 'body'), {
        keyId, client: message.clientMessageId, sender: sender(message), author: author?.keyId,
        content: { file: summary, text, poll, inline: true, once: false },
    });
}

// Reading a large attachment temporarily holds both encrypted and decoded
// buffers. Limit those copies even when an entire page mounts at once.
const readers = [Promise.resolve(), Promise.resolve()];
function readFile(message, owner, current) {
    const slot = readers.shift().then(async () => {
        if (owner !== offlineOwner() || !current()) return null;
        const bytes = await readLocal(path(message, 'file'), true);
        return bytes ? new Blob([bytes]) : null;
    });
    readers.push(slot.then(() => {}, () => {}));
    return slot;
}

export async function savedBody(message, key, checkPin, { previewOnly, onThumbnail, current }) {
    if (!key.automatic || key.uid !== offlineOwner() || !eligible(message) || !message.inlineEncrypted ||
        message.isDeleted || !message.clientMessageId) return null;
    const record = await readLocal(path(message, 'body'));
    if (!record || record.keyId !== key.keyId || record.client !== message.clientMessageId ||
        record.sender !== sender(message)) return null;
    if (record.author) checkPin(key.uid, { id: record.sender, keyId: record.author });
    const { content } = record;
    if (!content.file || previewOnly) return content;
    if (onThumbnail && !content.file.asDocument) {
        readLocal(path(message, 'thumb')).then(src => {
            if (src?.startsWith('data:image/jpeg;base64,')) onThumbnail(src);
        });
    }
    const blob = await readFile(message, key.uid, current);
    if (!blob) return null;
    content.file.blob = blob;
    return content;
}

// Use the already decoded frame. No second decoder, upload or remote thumbnail URL.
export function saveThumbnail(message, node) {
    if (!offlineOwner() || !eligible(message) || !message.inlineEncrypted || message.isDeleted) return;
    const width = node.videoWidth || node.naturalWidth;
    const height = node.videoHeight || node.naturalHeight;
    if (!width || !height) return;
    try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 240 / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(node, 0, 0, canvas.width, canvas.height);
        writeLocal(path(message, 'thumb'), canvas.toDataURL('image/jpeg', 0.68));
    } catch { /* Optional on browsers with restricted canvas access. */ }
}
