import PinPreview from './PinPreview';
import { useEffect, useState } from 'react';
import { CheckCheck, Clock3, Eye, Pin, Pencil, Send } from 'lucide-react';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import {getSocket} from '../../hooks/useSocket';
import EncryptedBubble from './EncryptedBubble';
import ImagePreview from './ImagePreview';
import ChatVideo from './ChatVideo';
import { SentDocumentCard } from './DocumentPreview';
import Sheet from '../ui/Sheet';
import AvatarFallback from '../ui/AvatarFallback';
import useClock from '../../hooks/useClock';

const same=(a,b)=>String(a?._id||a)===String(b?._id||b);

function ReceiptAvatar({person}) {
    const [failed, setFailed] = useState(null);
    const src = person?.avatar;
    return <span className="v-avatar" aria-hidden="true">
        {src && failed !== src
            ? <img src={src} alt="" decoding="async" onError={()=>setFailed(src)}/>
            : <AvatarFallback name={person?.name || 'Former member'}/>}
    </span>;
}

function Reader({person,label,icon}) {
    return <div className="v-person receipt">
        <ReceiptAvatar person={person}/>
        <span><b>{person?.name || 'Former member'}</b><small>{label}</small></span>
        {icon}
    </div>;
}

function DetailContent({message, summary}) {
    const [expanded, setExpanded] = useState(false);
    if (message.isDeleted) return 'Deleted message';
    if (message.viewOnce?.enabled) return <span className="inline-flex items-center gap-2"><Eye size={16}/>View once media</span>;
    if (message.inlineEncrypted) return <EncryptedBubble message={message} />;
    if (message.type === 'sealed') return 'Private message';

    const {type, fileUrl, imageUrl, videoUrl, fileName, fileSize, text} = message;
    const src = fileUrl || imageUrl || videoUrl;
    let attachment;
    if (type === 'document' || (!type && fileUrl && !imageUrl && !videoUrl)) {
        attachment = <SentDocumentCard fileUrl={fileUrl} fileName={fileName || 'Document'} fileSizeBytes={fileSize}/>;
    } else if (type === 'image' || imageUrl) {
        attachment = <button type="button" aria-label="Open photo" className="message-image" onClick={()=>setExpanded(true)}>
            <img src={src} alt="Shared photo"/>
        </button>;
    } else if (type === 'video' || videoUrl) {
        attachment = <ChatVideo src={src} name={fileName}/>;
    } else if (type === 'audio') {
        attachment = <audio controls src={src}/>;
    }
    const caption = attachment ? (text !== fileName && text) : summary;
    return <>
        {attachment}
        {caption && <p dir="auto" className="whitespace-pre-wrap">{caption}</p>}
        {expanded && <ImagePreview imageUrl={src} fileName={fileName} onClose={()=>setExpanded(false)}/>}
    </>;
}

function ReceiptTime({icon, label, when, confirmed}) {
    const stamp = useClock('full');
    return <div className="receipt-event" data-confirmed={!!(when || confirmed)}>
        <dt>{icon}{label}</dt>
        <dd>{when ? <time dateTime={when}>{stamp(when)}</time> : confirmed ? 'Time unavailable' : '—'}</dd>
    </div>;
}

function GroupReceiptSection({label, icon, recipients, times, confirmed}) {
    const stamp = useClock('full');
    const [limit,setLimit] = useState(8);
    const rows = [...recipients].sort(([a],[b]) =>
        Number(confirmed.has(b)) - Number(confirmed.has(a)) ||
        (Date.parse(times.get(b)) || 0) - (Date.parse(times.get(a)) || 0));
    const count = rows.filter(([id])=>confirmed.has(id)).length;
    return <section className="group-receipt" aria-label={label}>
        <h3>{icon}{label}<span>{count} of {rows.length}</span></h3>
        <ul>
            {rows.slice(0,limit).map(([id,{user}])=>{
                const when = times.get(id);
                return <li key={id} className="detail-author">
                    <ReceiptAvatar person={user}/>
                    <b>{user?.name || 'Former member'}</b>
                    {when ? <time dateTime={when}>{stamp(when)}</time> : <span className="muted">{confirmed.has(id) ? 'Time unavailable' : '—'}</span>}
                </li>;
            })}
        </ul>
        {limit < rows.length && <button type="button" onClick={()=>setLimit(n=>n+50)}>Show more ({rows.length-limit})</button>}
    </section>;
}

function DeliveryReceipts({info, isGroup, once}) {
    const recipients = new Map(info.readBy.map(({user,seenAt},i)=>[user?._id || 'former-'+i,{user,seenAt}]));
    for (const user of info.pendingReaders) recipients.set(user._id,{user});
    const opened = new Map([...(info.opened || []), ...(once?.views || [])].map(view=>[view.userId,view.viewedAt]));
    for (const id of opened.keys()) if (!recipients.has(id)) recipients.set(id,{});
    const delivered = new Set(info.delivered);
    if (!recipients.size) return null;
    if (isGroup) {
        const seen = new Map([...recipients].filter(([,row])=>row.seenAt).map(([id,row])=>[id,row.seenAt]));
        return <div className="group-receipts">
            {once?.enabled && <GroupReceiptSection label="Opened" icon={<Eye/>} recipients={recipients} times={opened} confirmed={opened}/>}
            <GroupReceiptSection label="Seen" icon={<CheckCheck/>} recipients={recipients} times={seen} confirmed={seen}/>
            <GroupReceiptSection label="Delivered" icon={<CheckCheck/>} recipients={recipients}
                times={new Map(Object.entries(info.deliveryTimes || {}))} confirmed={delivered}/>
        </div>;
    }
    return <section className="delivery-receipts">
        {[...recipients].map(([id,{user,seenAt}])=><article className="receipt" key={id}>
            <div className="detail-author">
                <ReceiptAvatar person={user}/>
                <b>{seenAt ? 'Seen by ' : ''}{user?.name || 'Former member'}</b>
            </div>
            <dl>
                {once?.enabled && <ReceiptTime icon={<Eye/>} label="Opened" when={opened.get(id)}/>}
                <ReceiptTime icon={<CheckCheck/>} label="Seen" when={seenAt}/>
                <ReceiptTime icon={<CheckCheck/>} label="Delivered" when={info.deliveryTimes?.[id]} confirmed={delivered.has(id)}/>
            </dl>
        </article>)}
    </section>;
}

export function MessageDetails({message,summary,isGroup,close}) {
    const stamp = useClock('full');
    const sender=useAuthStore(s=>s.user);
    const fetchInfo=useChatStore(s=>s.fetchMessageInfo);
    const [info,setInfo]=useState(null);
    const [error,setError]=useState(false);
    const [retry,setRetry]=useState(0);
    useEffect(()=>{
        let version=0;
        let active=true;
        const load=async()=>{
            const current=++version;
            if (navigator.onLine === false) {
                setError(true);
                return;
            }
            setError(false);
            try {
                const data=await fetchInfo(message._id);
                if(active && current===version)setInfo(data);
            } catch { if(active && current===version)setError(true); }
        };
        const refresh=event=>{
            if(event.messageId===message._id || event.ids?.includes(message._id))load();
        };
        load();
        window.addEventListener('online',load);
        const socket=getSocket();
        socket?.on('messagesSeen',refresh);
        socket?.on('messageDelivered',refresh);
        return ()=>{
            active=false;
            window.removeEventListener('online',load);
            socket?.off('messagesSeen',refresh);
            socket?.off('messageDelivered',refresh);
        };
    },[fetchInfo,message._id,message.updatedAt,retry]);

    return <Sheet title="Message details" className="detail-sheet" close={close}>
        <section className="detail-message" aria-label="Message content">
            <div className="detail-author">
                <ReceiptAvatar person={sender}/>
                <b>You</b>
            </div>
            <DetailContent message={message} summary={summary}/>
        </section>
        <dl className="message-times">
            <dt><Send/>Sent</dt><dd>{stamp(info?.createdAt || message.createdAt)}</dd>
            {info?.editedAt && <><dt><Pencil/>Edited</dt><dd>{stamp(info.editedAt)}</dd></>}
            {info?.pinnedAt && <><dt><Pin/>Pinned</dt><dd>{info.pinnedBy?.name}<br/>{stamp(info.pinnedAt)}</dd></>}
            {message.expiresAt && <><dt><Clock3/>Expires</dt><dd>{stamp(message.expiresAt)}</dd></>}
        </dl>
        {error?<p role="alert">Delivery details unavailable. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>:
            !info?<p role="status">Checking delivery…</p>:
            <DeliveryReceipts info={info} isGroup={isGroup} once={message.viewOnce}/>}

    </Sheet>;
}

export function ReactionList({reactions,react}) {
    const me=useAuthStore(s=>s.user._id);
    const [filter,setFilter]=useState(null);
    const groups=new Map();
    for(const {emoji,userId} of reactions) {
        if(!groups.has(emoji))groups.set(emoji,[]);
        groups.get(emoji).push(userId);
    }
    const own=reactions.find(r=>same(r.userId,me));
    const options=[...groups.keys()];
    const selected=groups.has(filter)?filter:'All';
    const rows=selected==='All'?reactions:reactions.filter(r=>r.emoji===selected);
    return <>
        {[...groups].map(([emoji,users])=><button key={emoji} className="reaction-chip" data-own={own?.emoji===emoji}
            aria-label={emoji+' reactions, '+users.length} onClick={()=>setFilter(emoji)}
            title={users.map(p=>same(p,me)?'You':p?.name).filter(Boolean).join(', ')}>
            <span>{emoji}</span>{users.length}
        </button>)}
        {filter && <Sheet title="Reactions" close={()=>setFilter(null)}>
            <nav className="v-tabs">{['All',...options].map(key=><button key={key} aria-pressed={selected===key}
                onClick={()=>setFilter(key)}>{key} {key==='All'?reactions.length:groups.get(key).length}</button>)}</nav>
            <div className="receipts">{rows.map(({userId,emoji},index)=>
                <Reader key={userId?._id||index} person={userId} label={same(userId,me)?'You':'Reacted'} icon={<span>{emoji}</span>}/>
            )}</div>
            {own && <button className="v-subtle" onClick={()=>{react(own.emoji);setFilter(null);}}>Remove my reaction {own.emoji}</button>}
        </Sheet>}
    </>;
}

export function PinnedStrip({messages,jump,canPin}) {
    const stamp = useClock('full');
    const [open,setOpen]=useState(false);
    const toggle=useChatStore(s=>s.togglePinMessage);
    if(!messages.length)return null;
    return <>
        <div className="pinned-strip">
            <button onClick={()=>jump(messages[0])} aria-label="Jump to latest pin">
                <Pin size={18}/><span><b>Pinned message</b><small><PinPreview message={messages[0]} compact/></small></span>
            </button>
            <button className="v-subtle" onClick={()=>setOpen(true)}>View all · {messages.length}</button>
        </div>
        {open && <Sheet title="Pinned messages" close={()=>setOpen(false)}>
            {messages.map(row=><div className="pin-entry" key={row._id}>
                <button onClick={()=>{setOpen(false);jump(row);}}>
                    <small>{row.senderId?.name} · {stamp(row.pinnedAt||row.createdAt)}</small>
                    <PinPreview message={row}/>
                </button>
                {canPin && <button className="v-subtle" onClick={()=>toggle(row._id).catch(()=>{})}>Unpin</button>}
            </div>)}
        </Sheet>}
    </>;
}
