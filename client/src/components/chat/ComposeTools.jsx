import {useState} from 'react';
import { CompressionProgress } from './AttachmentPreview';
import {Image, FileText, ArrowRight, CalendarClock, Clock3, Sun, Moon, Pencil, Search, Trash2, X, Check} from 'lucide-react';
import {EMOJI_LIST} from '../../utils/constants';
import Sheet from '../ui/Sheet';

const categories = ['Faces','Hearts','Party','Hands','Food','Animals','Nature','Fun'];
const names = [
    'grin smile|laugh tears|laugh rolling|heart eyes love|love smile|kiss|cool sunglasses|star eyes|cry|sad tear|angry|mad|mind blown|scream|party|thinking|smirk|unamused|hug|pleading',
    'red|orange|yellow|green|blue|purple|black|two pink|revolving|beating',
    'celebration|confetti|gift|trophy|medal|fire|sparkles|hundred|music notes|music',
    'thumb up yes|thumb down no|raised|clap|handshake|fist|strong|pray thanks|love heart|crossed fingers',
    'pizza|burger|noodles|sushi|cake|donut|coffee tea|bubble tea|beer|birthday cake',
    'dog|cat|bear|lion|panda|fox|butterfly|dolphin',
    'flower|rainbow|star|moon|sun|wave|mountain|leaf',
    'dizzy|lightning|boom|target|rocket|spiral',
].flatMap((group,index)=>group.split('|').map(name=>({name,category:categories[index]})));
const emojis = EMOJI_LIST.map((emoji,i)=>({emoji,...names[i]}));

export function EmojiPanel({choose,close}) {
    const [query,setQuery] = useState('');
    const [group,setGroup] = useState('All');
    const visible = emojis.filter(({category,name,emoji})=>query ?
        [category,name,emoji].join(' ').toLowerCase().includes(query.toLowerCase().trim()) :
        group==='All'||category===group);
    return <section className="emoji-panel spring-in" aria-label="Emoji picker">
        <div className="v-search"><Search size={17}/><input type="search" placeholder="Find an emoji" aria-label="Find an emoji"
            value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
                if(e.key==='Enter' && visible.length) choose(visible[0].emoji);
            }}/><button aria-label="Close emoji" onClick={close}><X size={16}/></button></div>
        <nav className="v-tabs no-scrollbar" aria-label="Emoji categories">{['All',...categories].map(item=>
            <button key={item} aria-pressed={!query && item===group} onClick={()=>{setQuery('');setGroup(item);}}>{item}</button>)}</nav>
        {visible.length ? <div className="emoji-grid" key={group+query}>{visible.map(({emoji,name,category})=>
            <button key={emoji} title={name} aria-label={name+' '+category} onClick={()=>choose(emoji)}>{emoji}</button>
        )}</div>:<p className="muted">No matches. Try “coffee” or “heart”.</p>}
    </section>;
}

export function SchedulePanel({editing, text, changeText, file, once, when, changeTime, format, pending, disabled,
    send, close, error, pick, preview, type, remove, compression, cancelCompression}) {
    const time = new Date(when);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate()+1);
    tomorrow.setHours(9,0,0,0);
    const evening = new Date();
    evening.setHours(19,0,0,0);
    const valid = time.getTime()>Date.now()+15000 && format(time)===when;
    const options = [
        [Clock3,'In 1 hour',new Date(Date.now()+3600000)],
        ...(evening.getTime()>Date.now()+60000?[[Moon,'Tonight',evening]]:[]),
        [Sun,'Tomorrow',tomorrow],
    ];
    return <Sheet title={editing?'Edit scheduled message':'Schedule message'} close={close} busy={pending} className="schedule-sheet">
        <div className="schedule-date">
            <CalendarClock size={24}/>
            <div><strong>{valid ? time.toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'Choose a future time'}</strong>
                <small>{Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_',' ')}</small></div>
        </div>
        <div className="schedule-presets">{options.map(([Icon,label,value])=>
            <button key={label} aria-pressed={format(value)===when} disabled={pending} onClick={()=>changeTime(format(value))}>
                <Icon size={17}/><b>{label}</b><small>{value.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}</small>
            </button>)}</div>
        <div className="schedule-fields">
            <label>Date<input type="date" min={format(new Date()).slice(0,10)} value={when.slice(0,10)} disabled={pending}
                onChange={e=>changeTime(e.target.value+'T'+when.split('T')[1])}/></label>
            <label>Time<input type="time" value={when.split('T')[1] || ''} disabled={pending}
                onChange={e=>changeTime(when.split('T')[0]+'T'+e.target.value)}/></label>
        </div>
        {!editing && pick && !file && <div className="schedule-pick">
            <button onClick={() => pick(false)} disabled={pending}><Image size={19}/>Photo or video</button>
            <button onClick={() => pick(true)} disabled={pending}><FileText size={19}/>Document</button>
        </div>}
        {file && <div className="schedule-file">
            {!editing && type === 'image' ? <img src={preview} alt="Photo to schedule"/> :
                !editing && type === 'video' ? <video muted playsInline preload="metadata" src={preview}/> : <FileText size={21}/>}
            <span><b>{file}</b>
                <small>{once ? 'View once · ' : ''}{editing ? 'Scheduled attachment' : type === 'video' ?
                    'Compress on send' : type === 'document' ? 'Original file' : 'Attached'}</small></span>
            {!editing && <button className="icon-button" aria-label="Remove scheduled attachment" onClick={remove} disabled={pending}><X size={17}/></button>}
        </div>}
        {compression !== null && <CompressionProgress value={compression} cancel={cancelCompression}/>}
        <label>{file?'Caption':'Scheduled text'}<textarea rows={2} value={text} placeholder={file?'Optional caption':'Write a message…'}
            disabled={pending} maxLength={16000} onChange={e=>changeText(e.target.value)}/></label>
        {error && <p role="alert">{error}</p>}
        <button className="v-primary" onClick={send} disabled={!valid || pending || disabled || (!text.trim()&&!file)}>
            {pending?'Saving…':editing?'Save changes':'Schedule it'} <ArrowRight size={17}/>
        </button>
    </Sheet>;
}

export function ScheduledQueue({rows,edit,remove,format,create}) {
    const [open,setOpen] = useState(false);
    const [confirm,setConfirm] = useState(null);
    const [error,setError] = useState('');
    if(!rows.length) return null;
    return <>
        <button className="schedule-strip" onClick={()=>{setConfirm(null);setOpen(true);}}>
            <CalendarClock size={17}/> Scheduled ({rows.length}) <span>Next · {format(rows[0].scheduledFor)}</span><ArrowRight size={15}/>
        </button>
        {open && <Sheet title="Scheduled messages" close={()=>setOpen(false)}>
            {rows.map(row=><div key={row._id} className="schedule-entry">
                <span><b>{row.text || row.fileName || row.type}</b><small>{format(row.scheduledFor)}</small></span>
                <button className="icon-button" aria-label="Edit scheduled message" onClick={()=>{setOpen(false);edit(row);}}><Pencil size={17}/></button>
                {confirm===row._id?<button className="v-subtle" onClick={async()=>{
                    try {await remove(row._id); setConfirm(null); if(rows.length===1)setOpen(false);}
                    catch {setError('Could not remove the message. Try again.');}
                }}><Check size={15}/>Remove</button>:<button className="icon-button" aria-label="Remove scheduled message" onClick={()=>setConfirm(row._id)}><Trash2 size={17}/></button>}
            </div>)}
            {error && <p role="alert">{error}</p>}
            <button className="v-primary" onClick={()=>{setOpen(false);create();}}>Schedule another</button>
        </Sheet>}
    </>;
}
