import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Image, FileText, Mic, Link2, BarChart3, SlidersHorizontal, X } from 'lucide-react';
import { getSocket } from '../../hooks/useSocket';
import useChatStore from '../../store/useChatStore';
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
    if (message.type === 'sealed') return 'Encrypted message';
    if (message.viewOnce?.enabled) return 'View once ' + (message.type === 'video' ? 'video' : 'photo');
    if (message.type === 'poll') return message.poll?.question;
    return [message.type === 'document' && message.fileName, message.text].filter(Boolean).join(' · ')
        || ({ image: 'Photo', video: 'Video', audio: 'Voice note' })[message.type] || 'Message';
}

function Result({ row, query = '' }) {
    const [before, match, after] = splitMatch(preview(row) || '', query);
    return <>
        <div className="flex items-center gap-2">
            <strong className="truncate">{row.senderId?.name || 'Member'}</strong>
            <small className="muted ml-auto whitespace-nowrap">{new Date(row.createdAt).toLocaleString([], {
                day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
            })}</small>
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

export default function ConversationSearch({ chat, title, close, jump, contextId }) {
    const dialog = useRef(null);
    const input = useRef(null);
    const [criteria, setCriteria] = useState(defaults);
    const [advanced, setAdvanced] = useState(false);
    const [index, setIndex] = useState(0);
    const [waiting, setWaiting] = useState(false);
    const [failed, setFailed] = useState(false);
    const { text, filter, senderId, from, to } = criteria;
    const { searchChatMessages, clearChatSearch, messageSearchResults: rows, isSearchingChatMessages, searchCursor } = useChatStore();
    const params = useMemo(() => ({
        query: text.trim(), filter, senderId, dateFrom: dateBoundary(from), dateTo: dateBoundary(to, true), limit: 20,
    }), [criteria]);
    const active = !!(text.trim() || filter !== 'all' || from || to || senderId);
    const invalid = from && to && from > to;
    const loading = waiting || isSearchingChatMessages;

    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        input.current?.focus();
        return () => { el.close(); clearChatSearch(); };
    }, [clearChatSearch]);

    useEffect(() => {
        clearChatSearch();
        setFailed(false);
        setIndex(0);
        if (!active || invalid || contextId) { setWaiting(false); return; }
        setWaiting(true);
        const timer = setTimeout(() => {
            setWaiting(false);
            searchChatMessages(chat._id, params).catch(() => setFailed(true));
        }, 200);
        return () => clearTimeout(timer);
    }, [chat._id, params, active, invalid, contextId, searchChatMessages, clearChatSearch]);

    const field = key => ({
        value: criteria[key], onChange: e => setCriteria({ ...criteria, [key]: e.target.value }),
    });
    const onKey = e => {
        if (e.nativeEvent.isComposing || !rows.length) return;
        if (e.key === 'Enter' && rows[index]) { e.preventDefault(); jump(rows[index]); }
        if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
            const next = (index + (e.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length;
            setIndex(next);
            document.getElementById('hit-' + next)?.scrollIntoView({ block: 'nearest' });
        }
    };
    return <dialog className="conversation-search" ref={dialog} aria-label="Search conversation" onCancel={close}
        onClick={e => { if (e.target === dialog.current) close(); }}>
        <div className="search-panel">
            <header className="flex items-center gap-2">
                <h3 className="truncate">{contextId ? 'Around this message' : 'Search in ' + title}</h3>
                <button className="icon-button ml-auto" onClick={close} aria-label="Close search"><X size={19} /></button>
            </header>
            {contextId ? <Context chatId={chat._id} id={contextId} /> : <>
                <div className="search-field">
                    <Search size={18} />
                    <input ref={input} type="search" placeholder="Find a message or file" aria-label="Search messages"
                        maxLength={256} {...field('text')} onKeyDown={onKey} />
                    <button className="icon-button" aria-label="Sender and dates" aria-expanded={advanced}
                        onClick={() => setAdvanced(v => !v)}><SlidersHorizontal size={18} /></button>
                </div>
                <div className="search-filters">
                    {filters.map(([key, label, Icon]) =>
                        <button key={key} aria-pressed={filter === key} onClick={() => setCriteria({ ...criteria, filter: key })}>
                            <Icon size={15} /> {label}
                        </button>)}
                </div>
                {advanced && <div className="advanced-filters spring-in">
                    {chat.isGroup && <label>Sender<select {...field('senderId')}>
                        <option value="">Anyone</option>
                        {chat.participants.filter(Boolean).map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select></label>}
                    <label>From<input type="date" {...field('from')} /></label>
                    <label>Through<input type="date" {...field('to')} /></label>
                </div>}
                <div className="flex items-center text-sm muted gap-2">
                    <span role="status">{invalid ? 'Choose an end date after the start date.' : failed ? 'Search unavailable. Try again.' :
                        !active ? 'Choose a filter or type to search.' : loading ? 'Searching…' :
                        rows.length ? rows.length + (searchCursor ? '+' : '') + (rows.length === 1 ? ' match' : ' matches') : 'No matches. Try another search.'}</span>
                    {active && <button className="ml-auto font-semibold" onClick={() => { setCriteria(defaults); input.current.focus(); }}>Clear</button>}
                </div>
                {!!rows.length && <div className="search-hits">
                    {rows.map((row, i) => <button key={row._id} id={'hit-' + i} aria-current={i === index}
                        onMouseMove={() => setIndex(i)} onClick={() => jump(row)}>
                        <Result row={row} query={params.query} />
                    </button>)}
                    {searchCursor && <button disabled={loading} onClick={() =>
                        searchChatMessages(chat._id, { ...params, before: searchCursor }).catch(() => setFailed(true))}>
                        Load more results
                    </button>}
                </div>}
            </>}
        </div>
    </dialog>;
}
