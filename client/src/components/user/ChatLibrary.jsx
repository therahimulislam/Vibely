import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, FileText, ImageIcon, Link2, Mic, Pin, PinOff, Play, X } from 'lucide-react';
import ImagePreview from '../chat/ImagePreview';
import usePrivacy from '../../store/usePrivacy';
import { peekChat, readChat, onChatDecrypted } from '../../utils/privateChat';
import { attachmentLabel, resolveAttachmentMime } from '../../utils/media';
import api from '../../api/axios';
import useChatStore from '../../store/useChatStore';
import { DetailRow, Empty, Problem } from './DetailRows';

const tabs = [
    ['media', 'Media', ImageIcon, 'No photos or videos yet'],
    ['docs', 'Files', FileText, 'No documents yet'],
    ['links', 'Links', Link2, 'No shared links yet'],
    ['voice', 'Voice', Mic, 'No voice notes yet'],
];
const shortDate = date => new Date(date).toLocaleDateString([], {month:'short',day:'numeric'});

const visible = row => row && !row.isDeleted && !row.viewOnce?.enabled &&
    (!row.expiresAt || Date.parse(row.expiresAt) > Date.now());

function sharedLinks(text) {
    const links = new Set();
    for (const match of (text || '').matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"']+/gi)) {
        let value = match[0].replace(/[.,!?;:]+$/, '');
        while (value.endsWith(')') && value.split(')').length > value.split('(').length) value = value.slice(0,-1);
        try {
            const url = new URL(/^www\./i.test(value) ? 'https://' + value : value);
            if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) links.add(url.href);
        } catch { /* Ignore malformed links. */ }
    }
    return [...links];
}

function collect(rows, bodies) {
    const result = { media:[], docs:[], links:[], voice:[] };
    for (const row of rows) {
        if (!visible(row)) continue;
        const body = row.inlineEncrypted ? bodies.get(row._id) : row;
        if (!body) continue;
        for (const primaryUrl of sharedLinks(body.text || body.primaryUrl)) {
            result.links.push({ ...row, primaryUrl });
        }
        const file = body.file;
        if (!file?.blob && !row.fileUrl) continue;
        const info = file && resolveAttachmentMime(file);
        const type = file ? file.asDocument ? 'document' : info.kind : row.type;
        const bucket = { image:'media', video:'media', document:'docs', audio:'voice' }[type];
        if (bucket) result[bucket].push(file ? {
            ...row, type, blob:file.blob, mime:info.mime, fileName:file.name, fileSize:file.blob.size,
        } : row);
    }
    return result;
}

export function useLibrary(chatId) {
    const [tab, change] = useState('media');
    const [legacy, setLegacy] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [index, setIndex] = useState(null);
    const messages = useChatStore(s => s.messages);
    const more = useChatStore(s => s.hasMoreMessages);
    const loading = useChatStore(s => s.isLoadingMessages);
    const key = usePrivacy(s => s.mode === 'ready' || s.identity ? s.keyId : null);
    const [clock, tick] = useState(0);
    const rows = useMemo(() => messages.filter(m => m.chatId === chatId && visible(m)).reverse(), [messages, chatId, clock]);

    // The older assets endpoint can find plaintext items beyond the loaded thread.
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        if (!navigator.onLine) { setLegacy({chatId,tab}); return; }
        api.get('/chats/' + chatId + '/assets', { params:{tab}, signal }).then(({ data }) => {
            if (!signal.aborted) setLegacy({chatId,tab,...data});
        }).catch(() => { if (!signal.aborted) setLegacy({chatId,tab,failed:true}); });
        return () => controller.abort();
    }, [chatId, tab, attempt, messages.length]);

    useEffect(() => {
        const deadlines = [...rows, ...(legacy?.items || [])].map(m => Date.parse(m.expiresAt)).filter(t => t > Date.now());
        const timer = deadlines.length && setTimeout(() => tick(n => n+1), Math.min(2147483647, Math.min(...deadlines)-Date.now()+1));
        const refresh = () => setAttempt(n => n+1);
        window.addEventListener('online',refresh);
        return () => { clearTimeout(timer); window.removeEventListener('online',refresh); };
    }, [rows,legacy]);

    // Use the same authenticated reads as the bubbles. Never claim a view-once
    // message or upload decrypted captions, links or filenames to the API.
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        const bodies = new Map();
        const missing = [];
        const listeners = [];
        const publish = pending => {
            if (!signal.aborted) setIndex({chatId,key, bodies:new Map(bodies), pending,
                unavailable:missing.some(row => !bodies.has(row._id))});
        };
        let pending = true;
        for (const row of rows) {
            if (!key || !row.inlineEncrypted || !visible(row)) continue;
            const cached = peekChat(row);
            if (cached) bodies.set(row._id,cached);
            else {
                missing.push(row);
                listeners.push(onChatDecrypted(row._id, body => {
                    bodies.set(row._id,body);
                    if (!pending) publish(false);
                }));
            }
        }
        pending = !!missing.length;
        publish(pending);
        if (pending) Promise.allSettled(missing.map(async row => {
            const body = await readChat(row,signal);
            if (body) bodies.set(row._id,body);
        })).then(() => { pending = false; publish(false); });
        return () => { controller.abort(); listeners.forEach(off => off()); };
    }, [rows,chatId,key,attempt]);

    const current = index?.chatId === chatId && index.key === key ? index : null;
    const remote = legacy?.chatId === chatId && legacy.tab === tab ? legacy : null;
    const local = useMemo(() => collect(rows.filter(m => m.inlineEncrypted),current?.bodies || new Map()),[rows,current]);
    const plain = useMemo(() => {
        const byId = new Map((remote?.items || []).map(row => [row._id,row]));
        for (const row of rows) if (!row.inlineEncrypted && row.type !== 'sealed') byId.set(row._id,row);
        return collect(byId.values(),new Map());
    },[remote,rows]);
    const counts = Object.fromEntries(tabs.map(([id]) => [id,local[id].length + Math.max(plain[id].length,remote?.counts?.[id] || 0)]));
    const items = [...local[tab], ...plain[tab]].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt));
    const locked = !key && rows.some(m => m.inlineEncrypted);
    return {tab,change,counts,items,more,loading,locked, pending:!current || current.pending || !remote,
        failed:remote?.failed, unavailable:current?.unavailable, retry:() => setAttempt(n=>n+1)};
}

// Blob URLs only live while their gallery tile or player is mounted.
function useSource(item) {
    const [url,setUrl] = useState('');
    useEffect(() => {
        if (!item.blob) return;
        const source = URL.createObjectURL(item.blob.slice(0,item.blob.size,item.mime));
        setUrl(source);
        return () => URL.revokeObjectURL(source);
    },[item.blob,item.mime]);
    return item.blob ? url : item.fileUrl;
}

function VideoViewer({src,close}) {
    const ref = useRef(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    },[]);
    return <dialog ref={ref} className="photo-viewer" aria-label="Video viewer" onCancel={close}>
        <nav><button aria-label="Close video" onClick={close}><X size={20}/></button></nav>
        <section><video src={src} controls playsInline autoPlay className="max-w-full max-h-full"/></section>
    </dialog>;
}

function MediaTile({item}) {
    const src = useSource(item);
    const [open,setOpen] = useState(false);
    const video = item.type === 'video';
    if (!video && item.type !== 'image') return <a href={src} target="_blank" rel="noreferrer">
        {item.type === 'audio' ? <Mic/> : <FileText/>}<span>{item.fileName || 'Voice note'}</span>
    </a>;
    return <>
        <button type="button" disabled={!src} onClick={() => setOpen(true)}
            aria-label={(video ? 'Play video' : 'Open photo') + ' · ' + shortDate(item.createdAt)}>
            {src && (video ? <><video src={src+'#t=0.1'} preload="metadata" muted playsInline/><Play size={19}/></> :
                <img src={src} alt="" loading="lazy"/>)}
        </button>
        {open && (video ? <VideoViewer src={src} close={() => setOpen(false)}/> :
            <ImagePreview imageUrl={src} fileName={item.fileName} onClose={() => setOpen(false)}/>)}
    </>;
}

export function MediaGrid({items}) {
    return <div className="info-gallery">{items.map(item => <MediaTile key={item._id} item={item}/>)}</div>;
}

function SharedRow({item,tab,Icon}) {
    const src = useSource(item);
    const label = (item.senderId?.name || 'Shared') + ' · ' + shortDate(item.createdAt);
    if (tab === 'voice') return <div className="info-audio">
        <small>{label}</small><audio aria-label={label} src={src || undefined} controls preload="none"/>
    </div>;
    const link = tab === 'links';
    return <DetailRow icon={Icon} title={link ? item.primaryUrl : item.fileName || 'Document'}
        href={link ? item.primaryUrl : src} download={!link && item.blob ? item.fileName || 'Document' : undefined}
        subtitle={label + (!link && item.fileSize ? ' · ' + Math.ceil(item.fileSize / 1024) + ' KB' : '')}>
        <ArrowUpRight size={17}/>
    </DetailRow>;
}

export function Library({ library }) {
    const {tab, change, counts, items, failed, retry, more, loading, locked, pending, unavailable} = library;
    const [filter,setFilter] = useState('all');
    const [, , Icon, empty] = tabs.find(([key]) => key === tab);
    const shown = tab === 'media' && filter !== 'all' ? items.filter(m => m.type === filter) : items;
    return <>
        <nav aria-label="Shared content" className="info-tabs">
            {tabs.map(([key,label,Symbol]) => <button key={key} aria-pressed={key === tab}
                onClick={() => change(key)}><Symbol size={18}/><span>{label} {counts[key]}</span></button>)}
        </nav>
        {tab === 'media' && items.length > 0 && <div className="library-filters">
            {[['all','All'],['image','Photos'],['video','Videos']].map(([value,label]) =>
                <button key={value} aria-pressed={filter === value} onClick={()=>setFilter(value)}>{label}</button>)}
        </div>}
        {shown.length ? tab === 'media' ? <MediaGrid items={shown}/> :
            <div className="info-card">{shown.map(item =>
                <SharedRow key={item._id + (item.primaryUrl || '')} item={item} tab={tab} Icon={Icon}/>)}</div> :
            pending || loading ? <p className="info-note" role="status">Loading…</p> :
            <Empty icon={Icon}>{locked ? 'Unlock your key to see shared items' :
                more || unavailable ? 'No matching items loaded' : tab === 'media' && filter !== 'all' ?
                (filter === 'image' ? 'No photos yet' : 'No videos yet') : empty}</Empty>}
        {(failed || unavailable) && <Problem retry={retry}>Some items couldn’t be opened. Check your connection or download them in the chat.</Problem>}
        {more && <button className="library-more" disabled={loading}
            onClick={() => useChatStore.getState().loadMoreMessages()}>Load older messages</button>}
    </>;
}

function preview(message) {
    if (message.isDeleted) return 'Deleted message';
    if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
    if (message.type === 'sealed') {
        const body = peekChat(message);
        if (body?.text) return body.text;
        if (!body?.file) return 'Encrypted message';
        return body.file.asDocument ? body.file.name : attachmentLabel(resolveAttachmentMime(body.file).kind, body.file.name);
    }
    if (message.type === 'poll') return message.poll?.question || 'Poll';
    if (message.type === 'document' && message.fileName) return message.fileName;
    return message.text || {audio:'Voice message', image:'Photo', video:'Video'}[message.type] || 'Pinned message';
}

export function PinnedBoard({ pins, canManage, jump, run, busy }) {
    const loading = useChatStore(s => s.isLoadingPinnedMessages);
    const toggle = useChatStore(s => s.togglePinMessage);
    if (!pins.length) return <Empty icon={Pin}>{loading ? 'Loading…' : 'No pinned messages yet'}</Empty>;
    return <div className="info-card">{pins.map(message =>
        <div className="info-pin" key={message._id}>
            <button onClick={() => jump(message)}>
                <small>{message.senderId?.name || 'Pinned message'} · {shortDate(message.pinnedAt || message.createdAt)}</small>
                <span>{preview(message)}</span>
            </button>
            {canManage && <button className="icon-button" title="Unpin message" aria-label="Unpin message"
                disabled={busy} onClick={() => run(() => toggle(message._id), 'Message unpinned')}><PinOff size={18}/></button>}
        </div>)}</div>;
}
