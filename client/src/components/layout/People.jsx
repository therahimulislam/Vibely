import { useEffect, useState } from 'react';
import { Check, ChevronRight, UserRoundMinus, UserRoundPlus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useStatusStore from '../../store/useStatusStore';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import Sheet from '../ui/Sheet';

function ContactEditor({person,saved,close}) {
    const {user,addContact,removeContact}=useAuthStore();
    const [name,setName]=useState(getDisplayName(person,user));
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    async function save() {
        setBusy(true);
        try {
            if(saved) await removeContact(person._id);
            else await addContact(person._id,name.trim()||person.name);
            useStatusStore.getState().fetchStatuses();
            toast.success(saved?'Contact removed':'Contact saved');
            close();
        } catch(e) {setError(e.message);setBusy(false);}
    }
    return <Sheet title={saved?'Remove contact?':'Save contact'} busy={busy} close={close}>
        {saved?<p>Remove {name} from your contacts? Your conversation will stay in your inbox.</p>:
            <label>Save @{person.username} as<input value={name} maxLength={60} disabled={busy} onChange={e=>setName(e.target.value)}/></label>}
        {error && <p role="alert">{error}</p>}
        <button className="v-primary" disabled={busy} onClick={save}>{saved?'Remove':'Save'}</button>
    </Sheet>;
}

export default function People({query, inbox=false, selected, choose, busy}) {
    const user=useAuthStore(s=>s.user);
    const chats=useChatStore(s=>s.chats);
    const [result,setResult]=useState({});
    const [editing,setEditing]=useState(null);
    const [attempt,retry]=useState(0);
    const term=query.trim().replace(/^@/,'').trim();
    useEffect(()=>{
        if(inbox && !term)return;
        const controller=new AbortController();
        const timer=setTimeout(async()=>{
            try {
                const {data}=await api.get(term?'/users':'/users/contacts/list',{
                    signal:controller.signal,params:term?{search:term}:undefined,
                });
                if(!controller.signal.aborted)setResult({term,people:data.users||data.contacts||[]});
            } catch {
                if(!controller.signal.aborted)setResult({term,error:true});
            }
        },term?250:0);
        return ()=>{controller.abort();clearTimeout(timer);};
    },[term,inbox,attempt]);
    if(inbox && !term)return null;

    const loading=result.term!==term;
    const recent=new Map();
    for(const chat of chats){
        if(chat.isGroup||chat.isSavedMessages)continue;
        const person=chat.participants?.find(p=>p?._id && p._id!==user._id);
        if(person && (!inbox || !chat.archivedBy?.includes(user._id)))recent.set(person._id,person);
    }
    const people=term?new Map():recent;
    for(const person of (!loading && result.people)||[]){
        if(inbox && recent.has(person._id))continue;
        people.set(person._id,person);
    }
    const saved=id=>user.contacts?.some(person=>(person._id||person)===id);
    return <section className="people" aria-label="People">
        <h3>{term?'People on Vibely':'Recent chats and contacts'}</h3>
        {loading && <p role="status">Finding people…</p>}
        {!loading && result.error && <p role="alert">Couldn’t load people. <button onClick={()=>{setResult({});retry(n=>n+1);}}>Retry</button></p>}
        {!loading && !result.error && !people.size && <div className="v-empty"><Users size={22}/>
            <b>{term?(inbox?'No other people found':'No matches'):'Find your people'}</b>
            <span>Try a name or @username.</span></div>}
        {[...people.values()].map(person=>{
            const name=getDisplayName(person,user);
            const picked=selected?.some(entry=>entry._id===person._id);
            return <div className="person-line" key={person._id}>
                <button className="v-person" aria-pressed={picked} disabled={busy} onClick={()=>choose(person)}>
                    <span className="v-avatar">{person.avatar?<img src={person.avatar} alt=""/>:<AvatarFallback name={name}/>}</span>
                    <span><b>{name}</b><small>@{person.username}</small></span>
                </button>
                {selected?<span className="pick-check" data-picked={picked}>{picked && <Check size={15}/>}</span>:
                    inbox?<ChevronRight size={16}/>:<button className="icon-button" disabled={busy}
                        title={(saved(person._id)?'Remove contact ':'Add contact ')+name} onClick={()=>setEditing(person)}>
                        {saved(person._id)?<UserRoundMinus size={18}/>:<UserRoundPlus size={18}/>}
                    </button>}
            </div>;
        })}
        {editing && <ContactEditor person={editing} saved={saved(editing._id)} close={()=>setEditing(null)}/>}
    </section>;
}
