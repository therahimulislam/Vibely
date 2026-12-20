import { Check, ChevronRight, Loader2 } from 'lucide-react';

export default function ViewOnceCard({message, own, isGroup, pending, onOpen, opened = message.viewOnce.hasViewed}) {
    const kind = {image:' photo', video:' video'}[message.type] || '';
    const available = !own && !opened && !pending;
    const seen = own ? !isGroup && !!message.viewOnce.views?.length : opened;
    const status = own ? (isGroup ? 'Sent' : seen ? 'Opened' : 'Unseen')
        : pending ? 'Opening…' : seen ? 'Already seen' : 'Unseen';
    return <button type="button" className="once-card" data-seen={!!seen}
        disabled={!available} onClick={onOpen}>
        <span className="once-ring" aria-hidden="true">
            {pending ? <Loader2 size={17} className="animate-spin"/> : seen ? <Check size={18}/> : '1'}
        </span>
        <span>
            <b>View once{kind}</b>
            <small>{status}{available && ' · ' + (message.viewOnce.durationSeconds || 10) + 's'}</small>
        </span>
        {available && <ChevronRight size={17} aria-hidden="true"/>}
    </button>;
}
