import { useState } from 'react';
import toast from 'react-hot-toast';
import useAuthStore from '../../store/useAuthStore';
import useStatusStore from '../../store/useStatusStore';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import Sheet from '../ui/Sheet';

export function ContactIdentity({ person, name }) {
    return <>
        <span className="v-avatar">
            {person.avatar ? <img src={person.avatar} alt=""/> : <AvatarFallback name={name}/>}
        </span>
        <span><b>{name}</b>{person.username && <small>@{person.username}</small>}</span>
    </>;
}

export default function ContactEditor({person,saved,close,onSaved}) {
    const {user,addContact,removeContact}=useAuthStore();
    const [name,setName]=useState(getDisplayName(person,user));
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    async function save(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
            if(saved) await removeContact(person._id);
            else await addContact(person._id,name.trim()||person.name);
            useStatusStore.getState().fetchStatuses();
            toast.success(saved?'Contact removed':'Contact saved');
            onSaved();
        } catch(e) {setError(e.message);setBusy(false);}
    }
    return <Sheet className="contact-editor" title={saved?'Remove contact?':'Save contact'} busy={busy} close={close}>
        <div className="v-person"><ContactIdentity person={person} name={getDisplayName(person,user)}/></div>
        <form onSubmit={save}>
            {saved ? <p>Removing this contact keeps your conversation and messages in your inbox.</p> :
                <label>Contact name
                    <input value={name} placeholder={person.name} maxLength={60} disabled={busy}
                        autoComplete="off" onChange={e=>setName(e.target.value)}/>
                </label>}
            {error && <p role="alert">{error}</p>}
            <div className="request-actions">
                <button type="button" className="v-subtle" disabled={busy} onClick={close}>Cancel</button>
                <button className={saved?'v-primary destructive':'v-primary'} disabled={busy}>
                    {busy ? 'Working…' : saved ? 'Remove' : 'Save'}
                </button>
            </div>
        </form>
    </Sheet>;
}
