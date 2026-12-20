import useClock from '../../hooks/useClock';
import { useState } from 'react';
import { Check, Clock3, MessageCircle, Send } from 'lucide-react';
import Sheet from '../ui/Sheet';
import AvatarFallback from '../ui/AvatarFallback';
import useChatStore from '../../store/useChatStore';

function Identity({ person }) {
    return <>
        <span className="v-avatar">{person.avatar ? <img src={person.avatar} alt=""/> : <AvatarFallback name={person.name}/>}</span>
        <div><h3>{person.name}</h3><small>@{person.username}</small></div>
    </>;
}

export function RequestPreview({person,send,close,busy}) {
    return <Sheet title="Start a chat" close={close} busy={busy}>
        <div className="request-card">
            <Identity person={person}/>
            <p>Send a request to connect. You’ll both be able to message and call once {person.name} accepts.</p>
        </div>
        <button className="v-primary" disabled={busy} onClick={send}><Send size={17}/>{busy?'Sending…':'Send request'}</button>
    </Sheet>;
}

export default function ChatRequest({chat,person,outgoing}) {
    const clock = useClock('short');
    const respond = useChatStore(s=>s.respondToRequest);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    async function choose(action) {
        setBusy(true);
        try { await respond(chat._id,action); }
        catch(e) { setError(e.response?.data?.error || 'Couldn’t respond. Try again.'); }
        finally { setBusy(false); }
    }
    if (chat.requestStatus==='accepted') {
        if (!chat.acceptedAt || !chat.acceptedBy) return null;
        const time=new Date(chat.acceptedAt);
        return <div className="request-accepted">
            <Check size={16}/>
            <span>{(chat.acceptedBy?._id||chat.acceptedBy)===person._id ? person.name+' accepted your request' : 'You accepted '+person.name+'’s request'}</span>
            <time dateTime={time.toISOString()}>{clock(time)}</time>
        </div>;
    }
    return <section className="request-card request-wait">
        <Identity person={person}/>
        {outgoing ? <>
            <b><Clock3 size={17}/>Chat request sent</b>
            <p>Once {person.name} accepts, you can send messages and make calls.</p>
        </> : <>
            <b><MessageCircle size={17}/>Message request</b>
            <p>{person.name} wants to chat. Accept to start messaging and calling each other.</p>
            <div className="request-actions">
                <button disabled={busy} className="v-subtle" onClick={()=>choose('reject')}>Decline</button>
                <button disabled={busy} className="v-primary" onClick={()=>choose('accept')}><Check size={17}/>Accept</button>
            </div>
        </>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
