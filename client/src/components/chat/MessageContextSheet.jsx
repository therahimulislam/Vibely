import {useState} from 'react';
import {
    CalendarDays, ListChecks, Bookmark, Clock3, Edit3, Forward, Info, Pin, PinOff,
    Reply, SmilePlus, Star, Trash2,
} from 'lucide-react';
import Sheet from '../ui/Sheet';
import {EmojiPanel} from './ComposeTools';

const quick = ['❤️','😂','😮','😢','👍','🔥'];

export default function MessageContextSheet({
    message,summary,isOwn,isStarred,isPinned,onClose,onReact,onReply,onStar,onForward,onPin,
    onBookmark,onPlan,onEditPlan,onDecision,onRemind,onInfo,canEdit,onEdit,onDeleteMe,onDeleteAll,
    reactionsOnly,selected,
}) {
    const [expanded,setExpanded]=useState(reactionsOnly);
    const [deleting,setDeleting]=useState(false);
    const run=action=>{onClose();action();};
    const react=emoji=>run(()=>onReact(emoji));
    const actions=[
        [Reply,'Reply',onReply],
        [Info,'Message details',onInfo],
        [isPinned?PinOff:Pin,isPinned?'Unpin':'Pin',onPin],
        [Star,isStarred?'Unstar':'Star',onStar],
        [Forward,'Forward',!message.viewOnce?.enabled && message.type!=='sealed' && onForward],
        [Bookmark,'Bookmark',onBookmark],
        [Clock3,'Remind me',onRemind],
        [Edit3,'Edit',isOwn && canEdit && onEdit],
        [CalendarDays,'Make a plan',onPlan],
        [CalendarDays,'Update plan',onEditPlan],
        [ListChecks,'Record decision',onDecision],
        [Trash2,'Delete',()=>setDeleting(true)],
    ];
    const title=deleting?'Delete message?':reactionsOnly?'React to message':'Message options';
    return <Sheet title={title} close={onClose} className="message-actions">
        <div className="message-excerpt"><b>{isOwn?'You':message.senderId?.name}</b><p>{summary}</p></div>
        {deleting?<div className="action-grid">
            <button onClick={()=>run(onDeleteMe)}><Trash2 size={18}/>Delete for me</button>
            {isOwn && <button data-danger="true" onClick={()=>run(onDeleteAll)}><Trash2 size={18}/>Delete for all</button>}
            <button onClick={()=>setDeleting(false)}>Cancel</button>
        </div>:<>
            <div className="reaction-quick">
                {quick.map(emoji=><button key={emoji} aria-label={'React with '+emoji} aria-pressed={selected===emoji}
                    onClick={()=>react(emoji)}>{emoji}</button>)}
                <button aria-label="More reactions" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SmilePlus size={20}/></button>
            </div>
            {expanded && <EmojiPanel choose={react} close={()=>reactionsOnly?onClose():setExpanded(false)}/>}
            {selected && <button className="v-subtle" onClick={()=>react(selected)}>Remove my reaction {selected}</button>}
            {!reactionsOnly && !expanded && <div className="action-grid">
                {actions.filter(([, ,action])=>action).map(([Icon,label,action])=>
                    <button key={label} data-danger={label==='Delete'} onClick={()=>label==='Delete'?action():run(action)}>
                        <Icon size={18}/>{label}
                    </button>)}
            </div>}
        </>}
    </Sheet>;
}
