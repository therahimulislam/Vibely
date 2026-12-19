import {useState} from 'react';
import {Archive, ArchiveRestore, Eraser, MessageCircle, Pin, PinOff, Ban, UserRoundCheck, Trash2} from 'lucide-react';
import toast from 'react-hot-toast';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import Sheet from '../ui/Sheet';
import AvatarFallback from '../ui/AvatarFallback';
import ContactSafety from './ContactSafety';

export default function ChatActions({chat,person,open,close,initial=''}) {
    const me=useAuthStore(s=>s.user);
    const {togglePin,toggleArchiveChat,clearHistory,deleteChat}=useChatStore.getState();
    const [action,setAction]=useState(initial);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const [erase,setErase]=useState(false);
    const pinned=chat.pinnedBy?.includes(me._id);
    const archived=chat.archivedBy?.includes(me._id);
    const blocked=me.blockedUsers?.includes(person._id);
    const direct=!chat.isGroup && !chat.isSavedMessages;
    const removing=action==='delete';
    const confirm=removing || action==='clear';
    if(action==='Block'||action==='Unblock')return <ContactSafety action={action} person={person} close={close}/>;

    async function apply() {
        setBusy(true);
        try {
            if(!removing || erase)await clearHistory(chat._id);
            if(removing)await deleteChat(chat._id);
            toast.success(removing?'Chat removed from your inbox':'History cleared for you');
            close();
        } catch(e) {
            setError(e.response?.data?.error || 'Couldn’t finish. Please try again.');
            setBusy(false);
        }
    }
    const options=[
        [MessageCircle,'Open conversation',()=>{close();open();}],
        [pinned?PinOff:Pin,pinned?'Unpin chat':'Pin chat',()=>{togglePin(chat._id);close();}],
        [archived?ArchiveRestore:Archive,archived?'Move to inbox':'Archive chat',()=>{toggleArchiveChat(chat._id);close();}],
        ...(direct?[[blocked?UserRoundCheck:Ban,blocked?'Unblock':'Block',()=>setAction(blocked?'Unblock':'Block')]]:[]),
        [Eraser,'Clear chat',()=>setAction('clear')],
        [Trash2,'Delete chat',()=>setAction('delete')],
    ];
    return <Sheet title={confirm?(removing?'Delete chat?':'Clear chat?'):'Chat options'} busy={busy} close={close} className="chat-actions">
        <div className="v-person">
            <span className="v-avatar">{person.avatar?<img src={person.avatar} alt=""/>:
                <AvatarFallback name={person.name} variant={chat.isGroup?'group':'person'}/>}</span>
            <span><b>{person.name}</b><small>{direct?'@'+person.username:chat.isGroup?chat.participants.length+' members':'Personal notes'}</small></span>
        </div>
        {confirm ? <>
            <p>{removing?'This removes the conversation from your inbox. It can return when a new message arrives.':
                'Remove messages and call entries from this conversation on all your devices. The chat stays in your inbox and your Calls list stays intact.'}</p>
            {removing && <label className="erase-choice"><input type="checkbox" disabled={busy} checked={erase} onChange={e=>setErase(e.target.checked)}/>Also clear my chat history</label>}
            <small className="muted">Only your account is affected. Clearing history cannot be undone. Scheduled messages stay in the queue.</small>
            {error && <p role="alert">{error}</p>}
            <div className="request-actions">
                <button className="v-subtle" disabled={busy} onClick={()=>initial?close():setAction('')}>Cancel</button>
                <button className="v-primary destructive" disabled={busy} onClick={apply}>{busy?'Working…':removing?'Delete chat':'Clear chat'}</button>
            </div>
        </> : <div className="action-grid">{options.map(([Icon,label,run])=>
            <button key={label} onClick={run} data-danger={label==='Delete chat'}><Icon size={19}/>{label}</button>
        )}</div>}
    </Sheet>;
}
