import useClock from '../../hooks/useClock';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, ArrowLeft, ChevronUp, ChevronDown, Search, Image, FileText, Mic, Link2, BarChart3, SlidersHorizontal, X } from 'lucide-react';
import { getSocket } from '../../hooks/useSocket';
import useChatStore from '../../store/useChatStore';
import usePrivacy from '../../store/usePrivacy';
import { peekChat, readChat } from '../../utils/privateChat';
import { resolveAttachmentMime } from '../../utils/media';
import { dateBoundary, splitMatch } from '../../utils/conversation';
import api from '../../api/axios';
import VoicePlayer from './VoicePlayer';

const filters = [
    ['all', 'All', Search], ['media', 'Media', Image], ['documents', 'Files', FileText],
    ['audio', 'Voice', Mic], ['links', 'Links', Link2], ['polls', 'Polls', BarChart3],
];
const defaults = { text: '', filter: 'all', senderId: '', from: '', to: '' };

function preview(message) {
    if (message.isDeleted) return 'Deleted message';
    if (message.snippet) return message.snippet;
    if (message.type === 'sealed') return 'Encrypted message';
    if (message.viewOnce?.enabled) return 'View once ' + (message.type === 'video' ? 'video' : 'photo');
    if (message.type === 'poll') return message.poll?.question;
    return [message.type === 'document' && message.fileName, message.text].filter(Boolean).join(' · ')
        || ({ image: 'Photo', video: 'Video', audio: 'Voice note' })[message.type] || 'Message';
}

const visual = row => row.type === 'image' || row.type === 'video';

// Only create object URLs for nearby matches. Keep the full attachment out of
// the search index, and release the browser decoder when a tile scrolls away.
function VisualMatch({ row }) {
    const target = useRef(null);
    const [src, setSrc] = useState('');
    const video = row.type === 'video';
    useEffect(() => {
        let controller, url;
        function release() {
            controller?.abort();
            controller = null;
            if (url) URL.revokeObjectURL(url);
            url = null;
        }
        async function load() {
            if (controller) return;
            controller = new AbortController();
            const {signal} = controller;
            if (!row.inlineEncrypted) {
                setSrc(row.fileUrl || row.imageUrl || row.videoUrl || '');
                return;
            }
            try {
                const {file} = peekChat(row) || await readChat(row,signal);
                if (signal.aborted || !file?.blob || file.asDocument) return;
                const {mime,kind} = resolveAttachmentMime(file);
                if (kind !== row.type) return;
                url = URL.createObjectURL(file.blob.slice(0,file.blob.size,mime));
                setSrc(url);
            } catch { /* The tile still jumps to the original message. */ }
        }
        if (!window.IntersectionObserver) { load(); return release; }
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) load();
            else { release(); setSrc(''); }
        }, {rootMargin:'160px'});
        observer.observe(target.current);
        return () => { observer.disconnect(); release(); };
    }, [row]);
    return <span className="search-visual" ref={target}>
        {src ? video ? <video src={src + '#t=0.1'} preload="metadata" muted playsInline/> :
            <img src={src} alt="" loading="lazy"/> : <Image size={22}/>}
        {video && <span className="search-play"><Play size={15} fill="currentColor"/></span>}
    </span>;
}

function Result({ row, query = '' }) {
    const clock = useClock('short');
    const [before, match, after] = splitMatch(preview(row) || '', query);
    return <>
        <div className="flex items-center gap-2">
            <strong className="truncate">{row.senderId?.name || 'Member'}</strong>
            <small className="muted ml-auto whitespace-nowrap">{clock(row.createdAt)}</small>
        </div>
        <p>{before}{match && <mark>{match}</mark>}{after}</p>
    </>;
}

export function Context({ chatId, id }) {
    const [rows, setRows] = useState(null);
    const target = useRef(null);
    const [reload, setReload] = useState(0);
    useEffect(() => {
        const socket = getSocket();
        const update = ({chatId: group, message}) => {
            if ((group || message?.chatId) === chatId) setReload(count => count + 1);
        };
        socket?.on('messageDeleted', update);
        socket?.on('messageUpdated', update);
        return () => {
            socket?.off('messageDeleted', update);
            socket?.off('messageUpdated', update);
        };
    }, [chatId]);
    useEffect(() => {
        const expiries = rows?.map(row => Date.parse(row.expiresAt)).filter(Number.isFinite);
        if (!expiries?.length) return;
        const timer = setTimeout(() => {
            setRows(null);
            setReload(count => count + 1);
        }, Math.min(2147483647, Math.max(50, Math.min(...expiries) - Date.now() + 50)));
        return () => clearTimeout(timer);
    }, [rows]);
    useEffect(() => {
        const controller = new AbortController();
        api.get('/messages/' + chatId + '/context/' + id, { signal: controller.signal })
            .then(({ data }) => setRows(data.messages))
            .catch(() => { if (!controller.signal.aborted) setRows([]); });
        return () => controller.abort();
    }, [chatId, id, reload]);
    useEffect(() => { target.current?.scrollIntoView({ block: 'center' }); }, [rows]);
    if (!rows?.length) return <p role="status">{rows ? 'This message is unavailable.' : 'Loading conversation…'}</p>;
    return <div className="search-hits context-view">
        {rows.map(row => <article ref={row._id === id ? target : null} key={row._id} aria-current={row._id === id}>
            <Result row={row} />
            {row.fileUrl && row.type === 'image' && <img className="rounded-lg max-h-48" alt="Shared" src={row.fileUrl} />}
            {row.fileUrl && row.type === 'audio' && <VoicePlayer id={row._id} src={row.fileUrl} voice={row.voice} />}
            {row.fileUrl && row.type === 'video' && <video controls playsInline className="max-h-48" src={row.fileUrl} />}
            {row.fileUrl && row.type === 'document' && <a className="underline" href={row.fileUrl} target="_blank" rel="noreferrer">Open file</a>}
        </article>)}
    </div>;
}

// Search the same messages that can be opened in this thread. Keep only
// searchable fields in memory for the lifetime of the search, never file bytes.
function searchFields(message, body) {
    const { text, file } = body;
    const type = message.type === 'poll' ? 'poll' : !file ? 'text'
        : file.asDocument ? 'document' : resolveAttachmentMime(file).kind;
    return { type, snippet: [type === 'document' && file?.name, text].filter(Boolean).join(' · ') };
}

function useSearchRows(messages, enabled) {
    const ready = usePrivacy(s => s.mode === 'ready' || !!s.identity);
    const keyId = usePrivacy(s => s.keyId);
    const cache = useRef(new Map());
    const [loading, setLoading] = useState(false);
    const [fields, setFields] = useState(new Map());
    useEffect(() => {
        cache.current = new Map();
        setFields(cache.current);
    }, [keyId, ready]);
    useEffect(() => {
        if (!enabled || !ready) return;
        const controller = new AbortController();
        const next = new Map();
        const missing = [];
        for (const message of messages) {
            if (!message.inlineEncrypted || message.isDeleted || message.viewOnce?.enabled || Date.parse(message.expiresAt) <= Date.now()) continue;
            const id = message._id;
            const body = peekChat(message);
            if (body) next.set(id, searchFields(message, body));
            else if (cache.current.has(id)) next.set(id, cache.current.get(id));
            else missing.push(message);
        }
        cache.current = next;
        setFields(next);
        setLoading(!!missing.length);
        if (!missing.length) return;
        // Reuse decryption already in progress in the visible bubbles.
        Promise.all(missing.map(async message => {
            try {
                const body = await readChat(message, controller.signal);
                return [message._id, searchFields(message, body)];
            } catch {
                // Locked or unavailable messages have no searchable content.
                return null;
            }
        })).then(entries => {
            if (controller.signal.aborted) return;
            cache.current = new Map([...next, ...entries.filter(Boolean)]);
            setFields(cache.current);
            setLoading(false);
        });
        return () => controller.abort();
    }, [messages, enabled, ready, keyId]);
    const rows = useMemo(() => {
        const result = [];
        for (const message of messages) {
            if (message.isDeleted || message.viewOnce?.enabled || Date.parse(message.expiresAt) <= Date.now()) continue;
            if (!message.inlineEncrypted) {
                if (message.type !== 'sealed') result.push(message);
            } else if (ready && fields.has(message._id)) {
                result.push({ ...message, ...fields.get(message._id) });
            }
        }
        return result.reverse();
    }, [messages, fields, ready]);
    return { rows, loading: ready && loading };
}

function matches(row, { filter, senderId, from, to, query }) {
    if (senderId && (row.senderId?._id || row.senderId) !== senderId) return false;
    const time = Date.parse(row.createdAt);
    if (time < from || time > to) return false;
    const value = preview(row) || '';
    if (query && !value.toLowerCase().includes(query)) return false;
    switch (filter) {
        case 'media': return row.type === 'image' || row.type === 'video';
        case 'documents': return row.type === 'document';
        case 'audio': return row.type === 'audio';
        case 'links': return /https?:\/\/|www\./i.test(value);
        case 'polls': return row.type === 'poll';
        default: return true;
    }
}

export default function ConversationSearch({ chat, title, close, jump, contextId, loadOlder }) {
    const clock = useClock('full');
    const input = useRef(null);
    const hits = useRef(null);
    const [criteria, setCriteria] = useState(defaults);
    const [advanced, setAdvanced] = useState(false);
    const [selected, setSelected] = useState(0);
    const { text, filter, senderId, from, to } = criteria;
    const query = text.trim();
    const active = !!(query || filter !== 'all' || from || to || senderId);
    const invalid = from && to && from > to;
    const messages = useChatStore(s => s.messages);
    const hasMore = useChatStore(s => s.hasMoreMessages);
    const loadingOlder = useChatStore(s => s.isLoadingMessages);
    const { rows: history, loading } = useSearchRows(messages, active && !invalid && !contextId);
    const rows = useMemo(() => {
        if (!active || invalid) return [];
        const params = {
            query: query.toLowerCase(), filter, senderId,
            from: Date.parse(dateBoundary(from)), to: Date.parse(dateBoundary(to, true)),
        };
        return history.filter(row => matches(row, params));
    }, [active, invalid, query, filter, senderId, from, to, history]);
    const index = Math.min(selected, Math.max(0, rows.length - 1));

    useEffect(() => { input.current?.focus(); }, [contextId]);
    const update = next => {
        setSelected(0);
        setCriteria(next);
        if (hits.current) hits.current.scrollTop = 0;
    };
    const field = key => ({
        value: criteria[key], onChange: e => update({ ...criteria, [key]: e.target.value }),
    });
    const move = step => {
        const next = (index + step + rows.length) % rows.length;
        setSelected(next);
        hits.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    };
    const onKey = e => {
        if (e.nativeEvent.isComposing || !rows.length) return;
        if (e.key === 'Enter') { e.preventDefault(); jump(rows[index]); }
        if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
            move(e.key === 'ArrowUp' ? -1 : 1);
        }
    };
    return <section className="conversation-search" role="search" aria-label="Search conversation">
        <div className="search-field">
            <button className="icon-button" onClick={close} aria-label="Close search"><ArrowLeft size={20} /></button>
            {contextId ? <h3>Around this message</h3> : <>
                <input ref={input} type="search" placeholder={'Search in ' + title} aria-label="Search messages"
                    maxLength={256} {...field('text')} onKeyDown={onKey} />
                {active && <button className="icon-button" aria-label="Clear search"
                    onClick={() => { update(defaults); input.current.focus(); }}><X size={17} /></button>}
                <button className="icon-button" aria-label="Sender and dates" aria-expanded={advanced}
                    onClick={() => setAdvanced(v => !v)}><SlidersHorizontal size={18} /></button>
            </>}
        </div>
        <div className="search-panel spring-in">
            {contextId ? <Context chatId={chat._id} id={contextId} /> : <>
                <div className="search-filters">
                    {filters.map(([key, label, Icon]) =>
                        <button key={key} aria-pressed={filter === key} onClick={() => update({ ...criteria, filter: key })}>
                            <Icon size={15} /> {label}
                        </button>)}
                </div>
                {advanced && <div className="advanced-filters">
                    {chat.isGroup && <label>Sender<select {...field('senderId')}>
                        <option value="">Anyone</option>
                        {chat.participants.filter(Boolean).map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select></label>}
                    <label>From<input type="date" {...field('from')} /></label>
                    <label>Through<input type="date" {...field('to')} /></label>
                </div>}
                {active && <div className="search-count">
                    <span role="status">{invalid ? 'Choose an end date after the start date.' :
                        loading || loadingOlder ? 'Searching…' : rows.length ?
                            rows.length + (rows.length === 1 ? ' match' : ' matches') : 'No matches'}</span>
                    {rows.length > 1 && <>
                        <small>{index + 1} / {rows.length}</small>
                        <button className="icon-button" aria-label="Previous match" onClick={() => move(-1)}><ChevronUp size={18}/></button>
                        <button className="icon-button" aria-label="Next match" onClick={() => move(1)}><ChevronDown size={18}/></button>
                    </>}
                </div>}
                {!!rows.length && <div className="search-hits" data-gallery={filter === 'media'} ref={hits}>
                    {rows.map((row, i) => <button key={row._id} aria-current={i === index} onClick={() => jump(row)}
                        className={visual(row) ? 'search-tile' : undefined}
                        aria-label={visual(row) ? [row.type === 'video' ? 'Video' : 'Photo', row.senderId?.name,
                            clock(row.createdAt)].filter(Boolean).join(' · ') : undefined}>
                        {visual(row) ? <VisualMatch row={row}/> : <Result row={row} query={query} />}
                    </button>)}
                </div>}
                {active && !invalid && hasMore && <button className="search-older" disabled={loadingOlder}
                    onClick={loadOlder}>Search older messages</button>}
            </>}
        </div>
    </section>;
}
