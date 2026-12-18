import { useEffect, useState } from 'react';
import { ArrowUpRight, FileText, ImageIcon, Link2, Mic, Pin, PinOff, Play } from 'lucide-react';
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

export function useLibrary(chatId) {
    const [tab, select] = useState('media');
    const [counts, setCounts] = useState({});
    const [items, setItems] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        api.get('/chats/' + chatId + '/assets', { params:{tab}, signal }).then(({ data }) => {
            if (signal.aborted) return;
            setItems(data.items || []);
            setCounts(data.counts || {});
        }).catch(() => { if (!signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [chatId, tab, attempt]);

    function change(next) {
        if (next === tab) return;
        setFailed(false);
        setItems(null);
        select(next);
    }
    return { tab, change, counts, items, failed, retry:() => { setFailed(false); setAttempt(n=>n+1); } };
}

export function MediaGrid({ items }) {
    return <div className="info-gallery">{items.map(item =>
        <a key={item._id} href={item.fileUrl} target="_blank" rel="noreferrer"
            aria-label={item.fileName || item.type + ' · ' + shortDate(item.createdAt)}>
            {item.type === 'image' ? <img src={item.fileUrl} alt="" loading="lazy"/> :
                item.type === 'video' ? <><video src={item.fileUrl} preload="metadata" muted playsInline/><Play size={19}/></> :
                <>{item.type === 'audio' ? <Mic/> : <FileText/>}<span>{item.fileName || 'Voice note'}</span></>}
        </a>)}</div>;
}

export function Library({ library }) {
    const {tab, change, counts, items, failed, retry} = library;
    const [, , Icon, empty] = tabs.find(([key]) => key === tab);
    return <>
        <nav aria-label="Shared content" className="info-tabs">
            {tabs.map(([key,label,Symbol]) => <button key={key} aria-pressed={key === tab}
                onClick={() => change(key)}><Symbol size={18}/><span>{label} {counts[key] ?? ''}</span></button>)}
        </nav>
        {failed ? <Problem retry={retry}>Couldn’t load shared content.</Problem> :
            !items ? <p className="info-note" role="status">Loading…</p> :
            !items.length ? <Empty icon={Icon}>{empty}</Empty> :
            tab === 'media' ? <MediaGrid items={items}/> :
            <div className="info-card">{items.map(item => {
                const link = tab === 'links';
                const label = (item.senderId?.name || 'Shared') + ' · ' + shortDate(item.createdAt);
                return tab === 'voice' ? <div key={item._id} className="info-audio">
                    <small>{label}</small><audio aria-label={label} src={item.fileUrl} controls preload="none"/>
                </div> : <DetailRow key={item._id} icon={Icon} title={link ? item.primaryUrl : item.fileName || 'Document'}
                    href={link ? item.primaryUrl : item.fileUrl}
                    subtitle={label + (!link && item.fileSize ? ' · ' + Math.ceil(item.fileSize / 1024) + ' KB' : '')}>
                    <ArrowUpRight size={17}/>
                </DetailRow>;
            })}</div>}
        {items && counts[tab] > items.length && <p className="info-note">Showing the latest {items.length} items.</p>}
    </>;
}

function preview(message) {
    if (message.isDeleted) return 'Deleted message';
    if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
    if (message.type === 'sealed') return 'Encrypted message';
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
