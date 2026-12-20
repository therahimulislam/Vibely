// client/src/utils/media.js
// Safe MIME normalization, attachment classification, and download helpers

// A phone picker can grant only temporary access to its backing file. Read
// while the selection is still live. Wrapping the File itself keeps that link.
export async function snapshotAttachment(source) {
    const { name, type, lastModified, size } = source;
    let bytes;
    try {
        bytes = await source.arrayBuffer();
    } catch {
        // Some providers fail the first read or only support FileReader.
        bytes = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.onabort = () => reject(new DOMException('Read canceled', 'AbortError'));
            reader.readAsArrayBuffer(source);
        });
    }
    if (!size || bytes.byteLength !== size) throw new Error('Incomplete attachment');
    return new File([bytes], name, { type, lastModified });
}

const MIME_ALIASES = {
    'image/jpg': 'image/jpeg',
    'image/pjpeg': 'image/jpeg',
    'image/x-png': 'image/png',
    'audio/mp3': 'audio/mpeg',
    'audio/x-wav': 'audio/wav',
    'audio/x-m4a': 'audio/mp4',
    'audio/m4a': 'audio/mp4',
    'video/x-m4v': 'video/mp4',
    'video/mkv': 'video/x-matroska',
    'video/matroska': 'video/x-matroska',
    'application/x-matroska': 'video/x-matroska',
    'application/mp4': 'video/mp4',
    'audio/mp4a-latm': 'audio/mp4',
    'image/jfif': 'image/jpeg',
    'application/x-zip-compressed': 'application/zip',
};

const EXT_TO_MIME = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    jfif: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    avif: 'image/avif',
    mp4: 'video/mp4',
    mkv: 'video/x-matroska',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    ogv: 'video/ogg',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    opus: 'audio/ogg',
    oga: 'audio/ogg',
    aac: 'audio/aac',
    flac: 'audio/flac',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    json: 'application/json',
    log: 'text/plain',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip',
};

const SAFE_IMAGE_MIME = /^image\/(png|jpeg|webp|gif|bmp|avif)$/;
const SAFE_VIDEO_MIME = /^video\/(webm|mp4|ogg|quicktime|x-matroska)$/;
const SAFE_AUDIO_MIME = /^audio\/(webm|ogg|mp4|mpeg|wav|aac|flac)$/;

export const PLAIN_TEXT_EXTS = new Set(['txt', 'md', 'csv', 'json', 'log']);
export const OFFICE_ZIP_EXTS = new Set(['docx', 'xlsx', 'pptx', 'zip']);

export function getExtension(name = '') {
    const clean = String(name || '').split('?')[0].split('#')[0];
    const dot = clean.lastIndexOf('.');
    return dot >= 0 && dot < clean.length - 1 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function resolveAttachmentMime(file = {}) {
    const rawMime = typeof file.mime === 'string'
        ? file.mime
        : (typeof file.type === 'string' ? file.type : '');
    let normalized = rawMime.split(';')[0].trim().toLowerCase();
    normalized = MIME_ALIASES[normalized] || normalized;

    const extension = getExtension(file.name || file.fileName) ||
        (normalized === EXT_TO_MIME.pptx ? 'pptx' : normalized === EXT_TO_MIME.ppt ? 'ppt' : '');
    if (extension === 'm4a' && normalized === 'video/mp4') normalized = 'audio/mp4';
    if ((!normalized || normalized === 'application/octet-stream') && extension && EXT_TO_MIME[extension]) {
        normalized = EXT_TO_MIME[extension];
    }

    if (SAFE_IMAGE_MIME.test(normalized)) {
        return { mime: normalized, kind: 'image', extension: extension || normalized.split('/')[1], previewableDoc: false };
    }
    if (SAFE_VIDEO_MIME.test(normalized)) {
        return { mime: normalized, kind: 'video', extension: extension || normalized.split('/')[1], previewableDoc: false };
    }
    if (SAFE_AUDIO_MIME.test(normalized)) {
        return { mime: normalized, kind: 'audio', extension: extension || normalized.split('/')[1], previewableDoc: false };
    }

    const isPdf = normalized === 'application/pdf' || extension === 'pdf';
    const isText = PLAIN_TEXT_EXTS.has(extension) || ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(normalized);
    const isOfficeZip = OFFICE_ZIP_EXTS.has(extension);
    const isPresentation = extension === 'ppt' || extension === 'pptx';
    const safeMime = isPdf ? 'application/pdf' : 'application/octet-stream';

    return {
        mime: safeMime,
        kind: 'document',
        extension: extension || (isPdf ? 'pdf' : ''),
        isPdf,
        isText,
        isOfficeZip,
        isPresentation,
        previewableDoc: isPdf || isText || isOfficeZip || isPresentation,
    };
}

export function attachmentLabel(type, name) {
    if (type === 'image') return 'Photo';
    if (type === 'video') return 'Video';
    return name || (type === 'audio' ? 'Audio' : type === 'document' ? 'Document' : undefined);
}

let lastGalleryDay;
let galleryNumber = 0;

// Only rename outgoing gallery copies. The picker file and document uploads
// retain their original bytes and names. Choose the extension after encoding.
export function galleryFile(file, type, now = new Date()) {
    if (!file || !['image','video'].includes(type)) return file;
    const pad = n => String(n).padStart(2, '0');
    const day = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate());
    const time = pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    if (lastGalleryDay !== day) { lastGalleryDay = day; galleryNumber = 0; }
    const slot = 'vibely:gallery-counter';
    try {
        const saved = JSON.parse(localStorage.getItem(slot));
        if (saved?.day === day && Number.isSafeInteger(saved.number)) galleryNumber = Math.max(saved.number, galleryNumber);
    } catch { /* A tab-local counter works when storage is unavailable. */ }
    galleryNumber++;
    try { localStorage.setItem(slot, JSON.stringify({day,number:galleryNumber})); } catch { /* Optional. */ }
    const {mime} = resolveAttachmentMime(file);
    const ext = Object.keys(EXT_TO_MIME).find(key => EXT_TO_MIME[key] === mime && mime.startsWith(type + '/'))
        || getExtension(file.name) || 'bin';
    const name = (type === 'image' ? 'IMG' : 'VID') + '-' + day + '-' + time +
        '-VB' + String(galleryNumber).padStart(4, '0') + '.' + ext;
    return new File([file], name, {type:file.type});
}

export function triggerLinkDownload(href, fileName) {
    const link = document.createElement('a');
    link.href = href;
    if (fileName) link.download = fileName;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
}

export async function downloadAttachment(url, fileName = 'download', blob = null) {
    if (blob) {
        const objectUrl = URL.createObjectURL(blob);
        triggerLinkDownload(objectUrl, fileName);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
        return;
    }
    if (!url) return;
    if (url.startsWith('blob:') || url.startsWith('data:')) {
        triggerLinkDownload(url, fileName);
        return;
    }
    try {
        const response = await fetch(url);
        if (!response.ok) throw Error('Download failed');
        const downloaded = await response.blob();
        const objectUrl = URL.createObjectURL(downloaded);
        triggerLinkDownload(objectUrl, fileName);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
    } catch {
        const link = document.createElement('a');
        link.href = url;
        if (fileName) link.download = fileName;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
    }
}
