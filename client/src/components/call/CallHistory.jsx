import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Phone, PhoneMissed, Trash2, Video, X } from 'lucide-react';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useCallStore from '../../store/useCallStore';
import { getSocket } from '../../hooks/useSocket';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import Modal from '../ui/Modal';
import CallSetup from './CallSetup';

function outcome(row) {
    if (row.result !== 'answered') return ({
        ongoing:'In progress',ringing:'Ringing',missed:'Missed',declined:'Declined',unanswered:'No answer',
    })[row.result];
    if (row.seconds == null) return 'Answered';
    return (row.seconds>=60 ? Math.floor(row.seconds/60)+' min ' : '')+(row.seconds%60)+' sec';
}

export default function CallHistory({onClose}) {
    const me = useAuthStore(s=>s.user);
    const chats = useChatStore(s=>s.chats);
    const busy = useCallStore(s=>s.isInCall || s.isCalling || s.isReceivingCall);
    const [calls,setCalls] = useState([]);
    const [filter,setFilter] = useState('All');
    const [setup,setSetup] = useState(null);
    const [remove,setRemove] = useState(null);
    const [cursor,setCursor] = useState(null);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState('');
    const request = useRef();
    const dialog = useRef();
    const load = useCallback(async before=>{
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setError('');
        setLoading(true);
        try {
            const {data} = await api.get('/security/calls',{params:{before},signal:controller.signal});
            if (controller.signal.aborted) return;
            setCursor(data.next);
            setCalls(last=>before ? [...last,...data.calls] : data.calls);
        } catch {
            if (!controller.signal.aborted) setError('Couldn’t load calls.');
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    },[]);
    useEffect(()=>{
        const node = dialog.current;
        node.showModal();
        const refresh = ()=>load();
        const socket = getSocket();
        refresh();
        socket?.on('historyChanged',refresh);
        socket?.on('connect',refresh);
        return ()=>{
            node.close();
            request.current?.abort();
            socket?.off('historyChanged',refresh);
            socket?.off('connect',refresh);
        };
    },[load]);
    useEffect(()=>{ if (busy) onClose(); },[busy,onClose]);
    const rows = calls.filter(c=>filter==='All' || (filter==='Missed' ? c.result==='missed' : c.kind==='video'));
    const clear = async ()=>{
        setRemove(null);
        try {
            await api.delete('/security/calls/'+remove);
            setCalls(last=>last.filter(c=>c._id!==remove));
        } catch { setError('Couldn’t remove this call.'); }
    };
    return <dialog className="v-sheet history-sheet" ref={dialog} aria-label="Call history" onCancel={onClose}
        onClick={e=>{if(e.target===dialog.current)onClose();}}>
        <div>
            <header><h2>Call history</h2><button className="icon-button" aria-label="Close call history" onClick={onClose}><X size={19}/></button></header>
            <div className="v-tabs">{['All','Missed','Video'].map(f=><button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f}</button>)}</div>
            {error && <p role="alert">{error} <button onClick={()=>load()}>Retry</button></p>}
            {!loading && !error && !rows.length && <div className="v-empty"><Phone size={24}/><b>{filter==='All'?'No calls yet':'No '+filter.toLowerCase()+' calls here'}</b>
                <span>Start a voice or video call from a conversation.</span></div>}
            {rows.map(row=>{
                const chat = chats.find(c=>c._id===row.chatId);
                const person = chat?.participants?.find(p=>p && p._id!==me._id);
                const name = !chat ? 'Conversation unavailable' : row.group ? chat.groupName : getDisplayName(person,me);
                const avatar = row.group ? chat?.groupAvatar : person?.avatar;
                const Icon = row.kind==='video'?Video:Phone;
                const Arrow = row.result==='missed'?PhoneMissed:row.outgoing?ArrowUpRight:ArrowDownLeft;
                const canCall = chat && (row.group || (person && chat.requestStatus==='accepted' &&
                    !me.blockedUsers?.includes(person._id))) && !['ringing','ongoing'].includes(row.result);
                return <div className="history-line" key={row._id}>
                    <button className="v-person" disabled={!chat} onClick={()=>{
                        useChatStore.getState().setActiveChat(chat); onClose();
                    }}>
                        <span className="v-avatar">{avatar?<img alt="" src={avatar}/>:<AvatarFallback name={name} variant={row.group?'group':'person'}/>}</span>
                        <span><b>{name}</b><small data-missed={row.result==='missed'}><Arrow size={14}/><span className="sr-only">{row.outgoing?'Outgoing':'Incoming'}</span> {outcome(row)} · {row.kind}</small>
                            <small>{new Date(row.startedAt).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small>
                        </span>
                    </button>
                    <button className="history-call" disabled={!canCall} aria-label={'Call '+name+' again'} onClick={()=>setSetup({
                        type:row.kind,name,person:row.group?null:person,
                        target:row.group?{chatId:chat._id,chatName:name,chatAvatar:avatar}:person._id,
                    })}><Icon size={17}/></button>
                    <button className="icon-button" onClick={()=>setRemove(row._id)} aria-label={'Remove call with '+name}><Trash2 size={16}/></button>
                </div>;
            })}
            {loading?<p role="status">Checking recent calls…</p>:cursor && <button className="v-subtle" onClick={()=>load(cursor)}>Older calls</button>}
        </div>
        {setup && <CallSetup {...setup} onClose={()=>setSetup(null)}/>}
        <Modal isOpen={!!remove} onClose={()=>setRemove(null)} title="Remove this call?">
            <p className="muted text-sm">Only your history will change.</p>
            <div className="flex gap-2 justify-end mt-4"><button className="btn-glass" onClick={()=>setRemove(null)}>Cancel</button>
                <button className="btn-primary" onClick={clear}>Remove</button></div>
        </Modal>
    </dialog>;
}
