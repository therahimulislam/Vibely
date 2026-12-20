import useClock from '../../hooks/useClock';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft,ChevronRight,Play,Pause,Volume2,VolumeX,Eye,X,Trash2} from 'lucide-react';
import useStatusStore from '../../store/useStatusStore';
import AvatarFallback from '../ui/AvatarFallback';
import StatusSticker from './StatusSticker';
import useAuthStore from '../../store/useAuthStore';
import { getDisplayName } from '../../utils/userDisplay';

function Moment({item,own,paused,muted,advance,stop,bar}) {
    const markViewed = useStatusStore(s=>s.markViewed);
    // Keep the active player stable when another viewer triggers a fresh signed URL.
    const [source] = useState(item.mediaUrl);
    const [loaded,setLoaded] = useState(item.type==='text');
    const [error,setError] = useState(false);
    const movie = useRef();
    const [blocked,setBlocked] = useState(false);
    const elapsed = useRef(0);
    const next = useRef(advance);
    const marked = useRef(false);
    const video = item.type==='video';
    const duration = Math.min(30000,6000+(item.text?.length||0)*55);
    useEffect(()=>{next.current=advance;},[advance]);
    useEffect(()=>{
        if(loaded && !error && !own && !item.isViewed && !marked.current) {
            marked.current=true;
            markViewed(item._id);
        }
    },[loaded,error,own,item,markViewed]);
    // Start inside the tap that opens or resumes a video. A browser can still
    // require a new gesture when advancing automatically from another update.
    useLayoutEffect(()=>{
        if (!video || error || paused) return;
        const node = movie.current;
        let active = true;
        node.play().catch(reason => {
            if (!active) return;
            if (reason.name === 'NotAllowedError') {
                setBlocked(true);
                stop(true);
            } else setError(true);
        });
        return ()=>{active=false;node.pause();};
    },[error,video,paused,stop]);
    useEffect(()=>{
        if(video || error || paused || !loaded) return;
        const start = performance.now();
        let frame;
        function tick(now) {
            const fraction=(elapsed.current+now-start)/duration;
            bar.current.style.transform='scaleX('+Math.min(1,fraction)+')';
            if(fraction>=1)next.current();
            else frame=requestAnimationFrame(tick);
        }
        frame=requestAnimationFrame(tick);
        return ()=>{elapsed.current+=performance.now()-start;cancelAnimationFrame(frame);};
    },[loaded,error,video,paused,duration,bar]);
    return <>
        {error?<p role="alert">Couldn’t load this update. Refresh Status and try again.</p>:
            video?<video playsInline muted={muted} ref={movie} src={source} data-look={item.appearance?.look} onPlaying={()=>{setBlocked(false);setLoaded(true);}}
                onTimeUpdate={({currentTarget:v})=>{if(v.duration && bar.current) bar.current.style.transform='scaleX('+v.currentTime/v.duration+')';}}
                onEnded={()=>next.current()} onError={()=>setError(true)}/>:
            item.type==='image'?<>
                {item.appearance?.frame==='fit' && <img alt="" className="studio-backdrop" src={source} draggable={false}/>}
                <img src={source} alt="Status photo" data-look={item.appearance?.look} draggable={false} onLoad={()=>setLoaded(true)} onError={()=>setError(true)}/>
            </>:
            <strong data-typeface={item.appearance?.font} data-align={item.appearance?.alignment}>{item.text}</strong>}
        {!error && loaded && <StatusSticker appearance={item.appearance}/>}
        {!error && blocked && <button className="story-start" onPointerDown={e=>e.stopPropagation()}
            onClick={()=>stop(false)}><Play fill="currentColor"/>{muted ? 'Play video' : 'Play with sound'}</button>}
        {!loaded && !error && !blocked && !paused && <span role="status">Loading…</span>}
    </>;
}

export default function StatusViewer({group,isOwn,onClose,preview=false}) {
    const clock = useClock();
    const {items,user}=group;
    const [selected,select]=useState(()=>items.find(i=>!i.isViewed)?._id || items[0]._id);
    const index= Math.max(0,items.findIndex(i=>i._id===selected));
    const item=items[index];
    const [paused,pause]=useState(false);
    const [muted,mute]=useState(false);
    const [hidden,setHidden]=useState(document.hidden);
    const [held,hold]=useState(false);
    const [panel,setPanel]=useState('');
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const start=useRef();
    const ref=useRef();
    const bar=useRef();
    const currentUser = useAuthStore(s=>s.user);
    const name=isOwn?'My status':getDisplayName(user,currentUser);
    const deleteStatus=useStatusStore(s=>s.deleteStatus);
    const move=direction=>{
        if(panel)return;
        const target=items[index+direction];
        if(!target) { if(direction>0)onClose(); return; }
        select(target._id);
        pause(false);
    };
    useEffect(()=>{
        const dialog=ref.current;
        dialog.showModal();
        const change=()=>setHidden(document.hidden);
        document.addEventListener('visibilitychange',change);
        return ()=>{dialog.close();document.removeEventListener('visibilitychange',change);};
    },[]);
    useEffect(()=>{hold(false);start.current=null;},[item._id]);
    const remove=async()=>{
        setBusy(true);
        setError('');
        try {
            await deleteStatus(item._id);
            if(items.length===1)onClose();
            else select((items[index+1]||items[index-1])._id);
            setPanel('');
        } catch(e) {setError(e.message);}
        finally {setBusy(false);}
    };
    return <dialog className="media-viewer story" ref={ref} aria-label={preview ? 'Status preview' : 'Status viewer'}
        onClick={e=>{if(e.target===ref.current&&!busy)onClose();}}
        onCancel={e=>{e.preventDefault();if(!busy)panel?setPanel(''):onClose();}}
        onKeyDown={e=>{
            if(panel)return;
            if(e.key==='ArrowLeft')move(-1);
            if(e.key==='ArrowRight')move(1);
            if(e.key===' ' && e.target.tagName!=='BUTTON'){e.preventDefault();pause(!paused);}
        }}>
        <article style={{background:item.type==='text'?item.background:'#10201f'}} data-wash={item.type==='text' && !!item.appearance?.font}>
            <header><div className="story-count">{items.map((i,k)=><span key={i._id} data-complete={k<index}>
                {k===index && <i ref={bar}/>}</span>)}</div>
                <span className="v-avatar">{user.avatar?<img src={user.avatar} alt=""/>:<AvatarFallback name={user.name}/>}</span>
                <div><b>{name}</b><small>{preview ? 'Preview' : clock(item.createdAt)}</small></div>
                {item.type==='video' && <button aria-label={muted?'Unmute':'Mute'} onClick={()=>mute(!muted)}>{muted?<VolumeX/>:<Volume2/>}</button>}
                <button aria-label={paused?'Play status':'Pause status'} onClick={()=>pause(!paused)}>{paused?<Play/>:<Pause/>}</button>
                <button aria-label="Close status viewer" onClick={onClose}><X/></button>
            </header>
            <div className="story-body" key={item._id} data-frame={item.appearance?.frame}
                onPointerDown={e=>{
                    if(panel || !e.isPrimary)return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    start.current={x:e.clientX,y:e.clientY,time:Date.now()};
                    hold(true);
                }}
                onPointerCancel={()=>{start.current=null;hold(false);}}
                onPointerUp={e=>{
                    const origin=start.current;
                    start.current=null;
                    hold(false);
                    if(!origin)return;
                    const dx=e.clientX-origin.x;
                    if(Math.abs(dx)>50)move(dx>0?-1:1);
                    else if(Math.abs(e.clientY-origin.y)<15 && Date.now()-origin.time<320){
                        const bounds=e.currentTarget.getBoundingClientRect();
                        move(e.clientX-bounds.left<bounds.width*.32?-1:1);
                    }
                }}>
                <Moment item={item} own={isOwn} paused={paused||held||hidden||!!panel} muted={muted} advance={()=>move(1)} stop={pause} bar={bar}/>
            </div>
            {item.type!=='text' && item.text && <p className="story-caption" onFocus={()=>pause(true)} tabIndex={0}>{item.text}</p>}
            {preview ? <footer className="story-preview"><button onClick={onClose}><ChevronLeft/>Back to editing</button></footer> : <footer>
                <button disabled={index===0} aria-label="Previous status" onClick={()=>move(-1)}><ChevronLeft/></button>
                {isOwn?<><button onClick={()=>setPanel('views')}><Eye/>{item.viewersCount} {item.viewersCount===1?'view':'views'}</button>
                    <button aria-label="Delete status" onClick={()=>setPanel('delete')}><Trash2/></button></>:<span>{index+1} of {items.length}</span>}
                <button aria-label="Next status" onClick={()=>move(1)}><ChevronRight/></button>
            </footer>}
            {panel && <section className="story-info">
                <button aria-label="Dismiss" disabled={busy} onClick={()=>setPanel('')}><X/></button>
                {panel==='views'?<><b>Viewed by</b>{item.viewers.length?item.viewers.map(v=>
                    <p className="story-view" key={v.userId}><span className="v-avatar"><AvatarFallback name={v.name}/></span>
                        <b>{v.name}</b><time>{clock(v.viewedAt)}</time></p>):<p>No views yet</p>}</>:
                    <><b>Delete this status?</b><p>It will disappear for everyone.</p>
                        {error && <p role="alert">{error}</p>}
                        <button disabled={busy} onClick={remove}>{busy?'Deleting…':'Delete for everyone'}</button></>}
            </section>}
        </article>
    </dialog>;
}
