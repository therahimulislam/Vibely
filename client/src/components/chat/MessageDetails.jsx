import { useEffect, useState } from 'react';
import { Check, CheckCheck, Clock3, Eye, Pin, Pencil, Send } from 'lucide-react';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import {getSocket} from '../../hooks/useSocket';
import Sheet from '../ui/Sheet';
import AvatarFallback from '../ui/AvatarFallback';

const stamp=value=>value && new Date(value).toLocaleString([],{
    day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',
});
const same=(a,b)=>String(a?._id||a)===String(b?._id||b);

function Reader({person,when,label,icon}) {
    return <div className="v-person receipt">
        <span className="v-avatar">{person?.avatar?<img src={person.avatar} alt=""/>:<AvatarFallback name={person?.name||'Account'}/>}</span>
        <span><b>{person?.name||'Former member'}</b><small>{label}{when?' · '+stamp(when):''}</small></span>
        {icon}
    </div>;
}

export function MessageDetails({message,summary,own,close}) {
    const fetchInfo=useChatStore(s=>s.fetchMessageInfo);
    const [info,setInfo]=useState(null);
    const [error,setError]=useState(false);
    const [retry,setRetry]=useState(0);
    useEffect(()=>{
        let version=0;
        let active=true;
        const load=async()=>{
            const current=++version;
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
        const socket=getSocket();
        socket?.on('messagesSeen',refresh);
        socket?.on('messageDelivered',refresh);
        return ()=>{
            active=false;
            socket?.off('messagesSeen',refresh);
            socket?.off('messageDelivered',refresh);
        };
    },[fetchInfo,message._id,message.updatedAt,retry]);

    return <Sheet title="Message details" className="detail-sheet" close={close}>
        <div className="message-excerpt"><b>{own?'You':message.senderId?.name}</b><p>{summary}</p></div>
        {error?<p role="alert">Details unavailable. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>:
            !info?<p role="status">Checking delivery…</p>:<>
                <dl className="message-times">
                    <dt><Send/>Sent</dt><dd>{stamp(info.createdAt)}</dd>
                    {info.editedAt && <><dt><Pencil/>Edited</dt><dd>{stamp(info.editedAt)}</dd></>}
                    {info.pinnedAt && <><dt><Pin/>Pinned</dt><dd>{info.pinnedBy?.name}<br/>{stamp(info.pinnedAt)}</dd></>}
                    {message.expiresAt && <><dt><Clock3/>Expires</dt><dd>{stamp(message.expiresAt)}</dd></>}
                </dl>
                {own && (info.readBy.length+info.pendingReaders.length)>0 && <div className="seen-progress">
                    <b>Seen by {info.readBy.length} of {info.readBy.length+info.pendingReaders.length}</b>
                    <progress value={info.readBy.length} max={info.readBy.length+info.pendingReaders.length}/>
                </div>}
                <section className="receipts">
                    {info.readBy.map(({user,seenAt},index)=><Reader key={user?._id||index} person={user} when={seenAt}
                        label={own?'Seen':'Seen by you'} icon={<CheckCheck size={18}/>}/>)}
                    {info.pendingReaders.map(user=>{
                        const delivered=info.delivered?.includes(user._id);
                        return <Reader key={user._id} person={user} label={delivered?'Delivered · not seen':'Sent · awaiting delivery'}
                            icon={delivered?<CheckCheck size={18}/>:<Check size={18}/>}/>;
                    })}
                    {info.opened?.map(view=>{
                        const person=[...info.readBy.map(r=>r.user),...info.pendingReaders].find(p=>same(p,view.userId));
                        return <Reader key={'opened'+view.userId} person={person} label="Opened media" when={view.viewedAt} icon={<Eye size={18}/>}/>;
                    })}
                </section>
            </>}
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

export function PinnedStrip({messages,jump,summary,canPin}) {
    const [open,setOpen]=useState(false);
    const toggle=useChatStore(s=>s.togglePinMessage);
    if(!messages.length)return null;
    return <>
        <div className="pinned-strip">
            <button onClick={()=>jump(messages[0])} aria-label="Jump to latest pin">
                <Pin size={18}/><span><b>Pinned message</b><small>{summary(messages[0])}</small></span>
            </button>
            <button className="v-subtle" onClick={()=>setOpen(true)}>View all · {messages.length}</button>
        </div>
        {open && <Sheet title="Pinned messages" close={()=>setOpen(false)}>
            {messages.map(row=><div className="pin-entry" key={row._id}>
                <button onClick={()=>{setOpen(false);jump(row);}}>
                    <small>{row.senderId?.name} · {stamp(row.pinnedAt||row.createdAt)}</small>
                    <b>{summary(row)}</b>
                </button>
                {canPin && <button className="v-subtle" onClick={()=>toggle(row._id).catch(()=>{})}>Unpin</button>}
            </div>)}
        </Sheet>}
    </>;
}
