import { useEffect, useState } from 'react';
import { Check, ChevronRight, Plus, Users } from 'lucide-react';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import { getDisplayName } from '../../utils/userDisplay';
import ContactEditor, { ContactIdentity } from '../user/ContactEditor';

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
        <h3>
            {term ? 'People on Vibely' : 'Recent chats and contacts'}
            {!loading && people.size > 0 && <span>{people.size}</span>}
        </h3>
        {loading && <p role="status">Finding people…</p>}
        {!loading && result.error && <p role="alert">Couldn’t load people. <button onClick={()=>{setResult({});retry(n=>n+1);}}>Retry</button></p>}
        {!loading && !result.error && !people.size && <div className="v-empty"><Users size={22}/>
            <b>{term?(inbox?'No other people found':'No matches'):'Find your people'}</b>
            <span>Try a name or @username.</span></div>}
        {[...people.values()].map(person=>{
            const name=getDisplayName(person,user);
            const picked=selected?.some(entry=>entry._id===person._id);
            const isSaved = saved(person._id);
            const action = isSaved ? 'Remove contact ' : 'Add contact ';
            return <div className="person-line" key={person._id}>
                <button className="v-person" aria-pressed={picked} disabled={busy} onClick={()=>choose(person)}>
                    <ContactIdentity person={person} name={name}/>
                </button>
                {selected ? <span className="pick-check" data-picked={picked}>{picked && <Check size={15}/>}</span> :
                    inbox ? <ChevronRight size={16}/> :
                    <button className="contact-toggle" data-saved={isSaved} disabled={busy}
                        title={action + name} aria-label={action + name} onClick={()=>setEditing(person)}>
                        <span>{isSaved ? <Check size={15}/> : <Plus size={15}/>}{isSaved ? 'Saved' : 'Add'}</span>
                    </button>}
            </div>;
        })}
        {editing && <ContactEditor person={editing} saved={saved(editing._id)}
            close={()=>setEditing(null)} onSaved={()=>{
                setEditing(null);
                if (!term) retry(n=>n+1);
            }}/>}
    </section>;
}
