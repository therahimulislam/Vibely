import { useEffect, useState } from 'react';
import { Phone, Search, Trash2, Video } from 'lucide-react';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useCallStore from '../../store/useCallStore';
import useCallHistory from '../../hooks/useCallHistory';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import Modal from '../ui/Modal';
import CallSetup from './CallSetup';
import { CallOutcome } from './CallRecord';

export default function CallHistory() {
    const me = useAuthStore(s => s.user);
    const chats = useChatStore(s => s.chats);
    const busy = useCallStore(s => s.isInCall || s.isCalling || s.isReceivingCall);
    const { calls, loading, error, next, older, reload } = useCallHistory();
    const [filter, setFilter] = useState('All');
    const [query, setQuery] = useState('');
    const [setup, setSetup] = useState(null);
    const [remove, setRemove] = useState(null);
    const [removeError, setRemoveError] = useState(false);
    useEffect(() => { if (busy) setSetup(null); }, [busy]);
    const term = query.trim().toLowerCase().replace(/^@/, '');
    const byId = new Map(chats.map(chat => [chat._id, chat]));
    const rows = calls.flatMap(call => {
        if (filter === 'Missed' && call.result !== 'missed') return [];
        if (filter === 'Video' && call.kind !== 'video') return [];
        const chat = byId.get(call.chatId);
        const person = !call.group && chat?.participants?.find(p => p && p._id !== me._id);
        const name = !chat ? 'Conversation unavailable' : call.group ? chat.groupName : getDisplayName(person, me);
        if (term && ![name, person?.username].some(text => text?.toLowerCase().includes(term))) return [];
        return [{call, chat, name, person}];
    });

    async function clear() {
        setRemove(null);
        setRemoveError(false);
        try {
            await api.delete('/security/calls/' + remove);
            reload();
        } catch { setRemoveError(true); }
    }

    return <section className="calls-list" aria-label="Call history">
        <label className="inbox-search flex items-center gap-3">
            <Search size={18}/>
            <input type="search" className="min-w-0 flex-1" aria-label="Search calls" placeholder="Search calls"
                value={query} onChange={event => setQuery(event.target.value)} maxLength={80}/>
        </label>
        <div className="v-tabs">{['All','Missed','Video'].map(value =>
            <button key={value} aria-pressed={value === filter} onClick={() => setFilter(value)}>{value}</button>
        )}</div>
        {error && <p role="alert">Couldn’t load calls. <button onClick={reload}>Retry</button></p>}
        {removeError && <p role="alert">Couldn’t remove this call. Please try again.</p>}
        {!loading && !error && !rows.length && <div className="v-empty inbox-empty">
            <Phone size={24}/>
            <b>{term ? 'No matching calls' : filter === 'All' ? 'No calls yet' : 'No ' + filter.toLowerCase() + ' calls'}</b>
            <span>{term ? 'Try a different name or username.' : 'Start a voice or video call from a conversation.'}</span>
        </div>}
        {rows.map(({call, chat, name, person}) => {
            const avatar = call.group ? chat?.groupAvatar : person?.avatar;
            const Icon = call.kind === 'video' ? Video : Phone;
            const canCall = !busy && chat && (call.group || (person && chat.requestStatus === 'accepted' &&
                !me.blockedUsers?.includes(person._id))) && !['ringing','ongoing'].includes(call.result);
            return <div className="history-line" key={call._id}>
                <button className="v-person" disabled={!chat} onClick={() => useChatStore.getState().setActiveChat(chat)}>
                    <span className="v-avatar">{avatar ? <img alt="" src={avatar}/> :
                        <AvatarFallback name={name} variant={call.group?'group':'person'}/>}</span>
                    <span>
                        <b>{name}</b>
                        <small><CallOutcome call={call}/></small>
                        <small>{new Date(call.startedAt).toLocaleString([],
                            {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small>
                    </span>
                </button>
                <button className="history-call" disabled={!canCall} aria-label={'Call '+name+' again'}
                    title={call.kind === 'video' ? 'Video callback' : 'Voice callback'} onClick={() => setSetup({
                        type:call.kind, name, person:call.group ? null : person,
                        target:call.group ? {chatId:chat._id,chatName:name,chatAvatar:avatar} : person._id,
                    })}><Icon size={18}/></button>
                <button className="icon-button" onClick={() => setRemove(call._id)}
                    aria-label={'Remove call with '+name}><Trash2 size={16}/></button>
            </div>;
        })}
        {loading ? <p role="status">Checking recent calls…</p> :
            next && <button className="v-subtle" onClick={older}>Older calls</button>}
        {setup && <CallSetup {...setup} onClose={() => setSetup(null)}/>}
        <Modal isOpen={!!remove} onClose={() => setRemove(null)} title="Remove this call?">
            <p className="muted text-sm">This removes the entry from your Calls list and chat. Other people keep their copy.</p>
            <div className="flex gap-2 justify-end mt-4"><button className="btn-glass" onClick={() => setRemove(null)}>Cancel</button>
                <button className="btn-primary" onClick={clear}>Remove</button></div>
        </Modal>
    </section>;
}
