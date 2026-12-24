import './calling.css';
import ViewerZoom from './ViewerZoom';
import ActionIcon from '../ui/ActionIcon';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft,ChevronRight,Mic,MicOff,Minimize2,MonitorUp,MonitorOff,Minus,Plus,GripVertical,
    Users,VideoOff,Volume2,X,ShieldCheck,Signal,Maximize2,Check,Lock } from 'lucide-react';
import useCallStore from '../../store/useCallStore';
import useChatStore from '../../store/useChatStore';
import {getSocket} from '../../hooks/useSocket';
import useWebRTC, {setVisiblePeers} from '../../hooks/useWebRTC';
import useAuthStore from '../../store/useAuthStore';
import { startRingback, stopRingback } from '../../utils/audio';
import {effects} from '../../utils/cameraStudio';
import AvatarFallback from '../ui/AvatarFallback';

const fmt = (s = 0) => {
    const h = Math.floor(s / 3600);
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(s % 60)).padStart(2, '0');
    return h > 0 ? `${h}:${m}:${ss}` : `${m}:${ss}`;
};

/** Snap a point to the nearest of 4 corners inside a container */
const snapCorner = (x, y, containerW, containerH, itemW, itemH, margin = 12) => {
    const cx = x < containerW / 2 ? margin : containerW - itemW - margin;
    const cy = y < containerH / 2 ? margin : containerH - itemH - margin;
    return { x: cx, y: cy };
};

/* ─── Draggable PiP ───────────────────────────────── */
function DraggablePiP({
    localVideoRef,
    isVideoCall, isVideoOff, isAudioMuted, isScreenSharing, mirror,
    remoteParticipant,
    isSwapped,      // true = PiP shows remote, main shows local
    onSwap,         // tap → swap
    containerRef,
}) {
    const pipW = 104, pipH = 136;
    const [pos, setPos] = useState({ x: 12, y: 12 });   // top-right corner
    const [isDragging, setIsDragging] = useState(false);
    const [isAnimating, setIsAnimating] = useState(false);
    const dragStartRef = useRef(null);
    const posRef = useRef(pos);
    const pipRef = useRef(null);

    const corner = useRef({right:true,bottom:false});
    useEffect(() => {
        const snap = () => {
            if (!containerRef.current) return;
            const {width,height} = containerRef.current.getBoundingClientRect();
            const {right,bottom} = corner.current;
            posRef.current = snapCorner(right?width:0,bottom?height:0,width,height,pipW,pipH);
            setPos(posRef.current);
        };
        const observer = new ResizeObserver(snap);
        observer.observe(containerRef.current);
        return () => observer.disconnect();
    }, []);

    const doSnap = useCallback((rawX, rawY) => {
        if (!containerRef.current) return;
        const { width, height } = containerRef.current.getBoundingClientRect();
        const snapped = snapCorner(rawX, rawY, width, height, pipW, pipH);
        corner.current = {right:rawX>=width/2,bottom:rawY>=height/2};
        setIsAnimating(true);
        setPos(snapped);
        posRef.current = snapped;
        setTimeout(() => setIsAnimating(false), 380);
    }, []);

    /* ── Pointer events ── */
    const onPointerDown = (e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStartRef.current = {
            startX: e.clientX - posRef.current.x,
            startY: e.clientY - posRef.current.y,
            moved: false,
        };
        setIsDragging(true);
    };

    const onPointerMove = (e) => {
        if (!dragStartRef.current) return;
        const newX = e.clientX - dragStartRef.current.startX;
        const newY = e.clientY - dragStartRef.current.startY;
        const dx = Math.abs(newX - posRef.current.x);
        const dy = Math.abs(newY - posRef.current.y);
        if (dx > 4 || dy > 4) dragStartRef.current.moved = true;
        posRef.current = { x: newX, y: newY };
        setPos({ x: newX, y: newY });
    };

    const onPointerUp = (e) => {
        if (!dragStartRef.current) return;
        const wasTap = !dragStartRef.current.moved;
        dragStartRef.current = null;
        setIsDragging(false);
        if (wasTap) {
            onSwap();
        } else {
            doSnap(posRef.current.x, posRef.current.y);
        }
    };

    /* ── Show PiP content ── */
    const showPipVideo = isSwapped
        ? (isVideoCall && remoteParticipant?.stream && !remoteParticipant?.isVideoOff)
        : (isVideoCall && !isVideoOff);

    return (
        <div
            ref={pipRef}
            role="button" tabIndex={0} aria-label="Swap video views"
            onKeyDown={e=>{ if (e.key==='Enter' || e.key===' ') onSwap(); }}
            onPointerCancel={onPointerUp}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className="absolute z-30 overflow-hidden cursor-pointer select-none"
            style={{
                width: pipW,
                height: pipH,
                left: pos.x,
                top: pos.y,
                borderRadius: 20,
                border: '2px solid rgba(255,255,255,0.18)',
                boxShadow: isDragging
                    ? '0 22px 52px rgba(0,0,0,0.75), 0 0 0 3px rgba(28,181,139,0.4)'
                    : '0 10px 36px rgba(0,0,0,0.65)',
                transition: isAnimating
                    ? 'left 0.35s cubic-bezier(0.34,1.56,0.64,1), top 0.35s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.2s ease'
                    : isDragging
                    ? 'box-shadow 0.15s ease'
                    : 'box-shadow 0.2s ease',
                transform: isDragging ? 'scale(1.06)' : 'scale(1)',
                touchAction: 'none',
                background: 'rgba(10,12,22,0.9)',
                backdropFilter: 'blur(12px)',
            }}
            title="Drag to move • Tap to swap"
        >
            {/* PiP video content */}
            {showPipVideo ? (
                isSwapped
                    ? <RemoteVideoEl participant={remoteParticipant} />
                    : <video ref={localVideoRef} autoPlay playsInline muted className={mirror ? "vc-preview-mirror w-full h-full object-cover":"w-full h-full object-cover"} />
            ) : (
                <div className="w-full h-full flex items-center justify-center"
                    style={{ background: 'radial-gradient(circle at 50% 40%, rgba(28,181,139,0.18), transparent 70%)' }}>
                    {isSwapped
                        ? <AvatarFallback name={remoteParticipant?.name} className="text-xl" />
                        : (isVideoOff
                            ? <VideoOff className="w-7 h-7 text-white/30" />
                            : <Mic className="w-7 h-7 text-white/30" />)}
                </div>
            )}

            {/* Gradient overlays */}
            <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />

            {/* Label badge */}
            <div className="absolute bottom-2 left-0 right-0 flex justify-center pointer-events-none">
                <div className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] text-white/80"
                    style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)' }}>
                    {isSwapped ? (
                        <>
                            {remoteParticipant?.isMuted
                                ? <MicOff className="w-2.5 h-2.5 text-red-400" />
                                : <Mic className="w-2.5 h-2.5 text-emerald-400" />}
                            <span className="truncate max-w-[64px]">{remoteParticipant?.name || 'Them'}</span>
                        </>
                    ) : (
                        <>
                            {isAudioMuted ? <MicOff className="w-2.5 h-2.5 text-red-400" /> : <Mic className="w-2.5 h-2.5 text-emerald-400" />}
                            <span>You</span>
                        </>
                    )}
                </div>
            </div>

            {/* Tap-to-swap overlay hint — subtle arrows */}
            <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center pointer-events-none"
                style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(6px)' }}>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M3 2L1 4L3 6" stroke="rgba(255,255,255,0.7)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M7 8L9 6L7 4" stroke="rgba(255,255,255,0.7)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M1 4H9" stroke="rgba(255,255,255,0.7)" strokeWidth="1.2" strokeLinecap="round"/>
                </svg>
            </div>

            {/* Drag handle dots */}
            {isDragging && (
                <div className="absolute inset-0 bg-primary-500/10 pointer-events-none" />
            )}

            {isScreenSharing && !isSwapped && (
                <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-emerald-500/80 text-[9px] text-white font-medium pointer-events-none">
                    Sharing
                </div>
            )}
        </div>
    );
}

/** Thin wrapper to bind remote stream to a video element inside PiP */
function RemoteVideoEl({ participant }) {
    const vRef = useRef(null);
    useEffect(() => {
        if (vRef.current && participant?.stream) {
            vRef.current.srcObject = participant.stream;
            vRef.current.play().catch(() => { });
        }
    }, [participant?.stream]);
    return <video ref={vRef} autoPlay playsInline muted className="w-full h-full object-cover" />;
}

function RemoteAudioEl({ participant, silenced, blocked }) {
    const audioRef = useRef(null);

    useEffect(() => {
        if (!audioRef.current) return;

        if (!participant?.stream) {
            audioRef.current.srcObject = null;
            return;
        }

        const node = audioRef.current;
        const track = participant.stream.getAudioTracks()[0];
        // Keep sound uninterrupted when a video tile leaves the visible page.
        if (!track) { node.srcObject = null; return; }
        if (node.srcObject?.getAudioTracks()[0] === track) return;
        node.srcObject = new MediaStream([track]);
        node.play().catch(error=>{
            if (error.name==='NotAllowedError' && node.isConnected) blocked(true);
        });
    }, [participant?.stream,blocked]);

    if (!participant?.stream) return null;

    return <audio ref={audioRef} muted={silenced} autoPlay playsInline className="hidden" />;
}

function Portrait({person}) {
    return <div className="vc-portrait">
        {person.avatar ? <img src={person.avatar} alt=""/> : <AvatarFallback name={person.name}/>}
    </div>;
}

function Tile({person, local, focus, multiple, calling, span, mini}) {
    const ref = useRef(null);
    const videoCall = useCallStore(state=>state.callType==='video');
    const show = person.stream?.getVideoTracks().length && (person.sharing || (videoCall && !person.isVideoOff));
    useEffect(()=>{
        if (ref.current && show) ref.current.srcObject = person.stream;
    },[person.stream,show]);
    return <div className="vc-tile" style={span ? {gridColumn:"span "+span} : undefined} data-live={!!show} data-share={!!person.sharing}>
        {show ? <video ref={ref} autoPlay muted playsInline className={local && person.mirror ? 'mirror' : ''}/> :
            <div className="vc-person">
                <div className="vc-portrait-ring" data-calling={!!calling}>
                    <Portrait person={person}/>
                </div>
                <strong>{person.name}</strong>
                {person.reconnecting && <small>Reconnecting…</small>}
            </div>}
        {!!show && !local && !multiple && !mini &&
            <ViewerZoom key={person.userId + ':' + !!person.sharing} video={ref} sharing={!!person.sharing}/>}
        {!mini && <div className="vc-tag">{person.isMuted ? <MicOff size={14}/> : <Mic size={14}/>}
            <span>{show ? person.name : person.isMuted ? 'Muted' : 'Mic on'}</span>
            {person.sharing && <MonitorUp size={14}/>}
        </div>}
        {multiple && <button type="button" className="vc-expand" onClick={focus} aria-label={'Focus on '+person.name}><Maximize2 size={16}/></button>}
    </div>;
}

function MiniVideo({person, title, status, restore, play, children}) {
    const bounds = useRef(null);
    const drag = useRef(null);
    const [space,setSpace] = useState({width:window.innerWidth,height:window.innerHeight});
    const [position,setPosition] = useState({right:0,top:64});
    const [size,setSize] = useState(window.innerWidth<680 ? 232 : 304);
    useEffect(()=>{
        const observer = new ResizeObserver(([entry])=>setSpace(entry.contentRect));
        observer.observe(bounds.current);
        return ()=>observer.disconnect();
    },[]);
    const max = Math.min(560,space.width);
    const min = Math.min(200,max);
    const width = Math.min(max,size);
    const height = Math.min(space.height,Math.round(width*9/16)+96);
    const clamp = (value,limit)=>Math.max(0,Math.min(value,limit));
    const right = clamp(position.right,space.width-width);
    const top = clamp(position.top,space.height-height);
    const move = (x,y)=>setPosition({right:clamp(x,space.width-width),top:clamp(y,space.height-height)});
    return <div className="mini-video-bounds" ref={bounds}>
        <section className="mini-video" aria-label="Minimized video call" style={{width,height,right,top}}>
            <div className="mini-video-head">
                <div className="mini-video-grip" tabIndex={0} role="group" aria-label="Move call with arrow keys"
                    onKeyDown={e=>{
                        const delta={ArrowLeft:[16,0],ArrowRight:[-16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[e.key];
                        if (delta) { e.preventDefault(); move(right+delta[0],top+delta[1]); }
                    }}
                    onPointerDown={e=>{
                        if (!e.isPrimary || e.button!==0) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current={x:e.clientX+right,y:e.clientY-top};
                    }}
                    onPointerMove={e=>{
                        if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
                            move(drag.current.x-e.clientX,e.clientY-drag.current.y);
                    }}
                    onLostPointerCapture={()=>{drag.current=null;}}>
                    <GripVertical size={16}/>
                    <div><strong>{title}</strong><small>{status}</small></div>
                </div>
                {play && <button aria-label="Tap to hear the call" onClick={play}><Volume2 size={18}/></button>}
                <button aria-label="Shrink video" disabled={width<=min} onClick={()=>setSize(Math.max(min,width-48))}><Minus size={17}/></button>
                <button aria-label="Enlarge video" disabled={width>=max} onClick={()=>setSize(Math.min(max,width+48))}><Plus size={17}/></button>
            </div>
            <Tile person={person} local={person.userId==='self'} mini/>
            <div className="mini-video-tools">
                <button aria-label="Restore call" onClick={restore}><Maximize2 size={18}/></button>
                {children}
            </div>
        </section>
    </div>;
}

function Tool({icon,label,onClick,active,danger,disabled}) {
    return <button type="button" className="vc-tool" aria-label={label} aria-pressed={active} onClick={onClick}
        data-danger={danger} disabled={disabled}>
        <span className="vc-key"><ActionIcon name={icon}/></span>{label}
    </button>;
}

export default function VideoCall() {
    const {isInCall,isCalling,remoteParticipants} = useCallStore();
    const [silenced,setSilenced] = useState(false);
    const [needsTap,setNeedsTap] = useState(false);
    const player = useRef(null);
    const play = () => {
        setNeedsTap(false);
        player.current?.querySelectorAll('audio').forEach(node=>{
            node.play().catch(()=>{if(node.isConnected) setNeedsTap(true);});
        });
    };
    useEffect(()=>{ if (!isInCall && !isCalling) { setSilenced(false); setNeedsTap(false); } },[isInCall,isCalling]);
    if (!isInCall && !isCalling) return null;
    return <>
        <div ref={player} style={{display:"contents"}}>
            {Object.values(remoteParticipants).map(p=><RemoteAudioEl key={p.userId} participant={p} silenced={silenced} blocked={setNeedsTap}/>)}
        </div>
        <CallView silenced={silenced} toggleSound={()=>setSilenced(s=>!s)} play={needsTap && !silenced ? play : null}/>
    </>;
}

function InvitePeople({call,me,people}) {
    const chats = useChatStore(s=>s.chats);
    const [query,setQuery] = useState('');
    const [pending,setPending] = useState({});
    const group = chats.find(c=>c.isGroup && c._id===call.chatId);
    const contacts = group ? group.participants : chats.filter(c=>!c.isGroup && c.requestStatus==='accepted')
        .flatMap(c=>c.participants);
    const joined = new Set([me._id,...people.map(p=>p.userId)]);
    const matches = contacts.filter(p=>p && !joined.has(p._id) && !me.blockedUsers?.includes(p._id) &&
        [p.name,p.username].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())));
    const invite = userId=>{
        setPending(old=>({...old,[userId]:'Sending…'}));
        getSocket().timeout(8000).emit('inviteToCall',{userId,callId:call.callId,chatId:call.chatId,room:call.groupRoom},
            (error,ok)=>setPending(old=>({...old,[userId]:!error && ok?'Invited':'Retry'})));
    };
    return <>
        <p>{group?'Invite a group member.':'Invite someone from your chats. Your conversation stays private.'} {people.length} of 32 joined.</p>
        <input className="vc-search" type="search" placeholder="Search people" aria-label="Search people to invite"
            value={query} onChange={e=>setQuery(e.target.value)}/>
        {!matches.length && <p>No available contacts</p>}
        {matches.slice(0,50).map(p=><button className="vc-row" key={p._id} onClick={()=>invite(p._id)}
            disabled={people.length>=32 || ['Sending…','Invited'].includes(pending[p._id])}>
            <Portrait person={p}/><span>{p.name}</span><b>{pending[p._id] || 'Invite'}</b>
        </button>)}
        {matches.length>50 && <p>Search to narrow the list.</p>}
    </>;
}

function VideoRequest({stage,name,respond}) {
    const dialog=useRef(null);
    useEffect(()=>{
        const node=dialog.current;
        node.showModal();
        return ()=>node.close();
    },[]);
    const incoming=stage==='incoming';
    const preparing=stage==='preparing';
    return <dialog className="vc-request" ref={dialog} aria-label="Video request"
        onCancel={e=>{e.preventDefault();respond('cancel');}}>
        <ActionIcon name="video" size={30}/>
        <h3 aria-live="polite">{incoming?'Switch to video?':preparing?'Getting cameras ready…':'Video requested'}</h3>
        <p>{incoming?name+' would like to switch to video. Accept to turn on your camera.':
            preparing?'Allow camera access to start video. Audio stays connected.':'Waiting for '+name+' to accept. Your camera is off.'}</p>
        <div>
            <button onClick={()=>respond('cancel')}>{incoming?'Decline':'Cancel'}</button>
            {incoming && <button onClick={()=>respond('accept')}>Accept video</button>}
        </div>
    </dialog>;
}

function CallView({silenced,toggleSound,play}) {
    const call = useCallStore();
    const {isInCall,callType,localStream,remoteParticipants,callStartedAt,isVideoOff,isAudioMuted,
        isScreenSharing,mediaBusy,mediaServer,securing,callerInfo,isMinimized,setMinimized} = call;
    const me = useAuthStore(s=>s.user);
    const {toggleAudio,toggleVideo,toggleScreenShare,switchCamera,cameras,activeCamera,selectCamera,toggleSharedAudio,hasDisplayAudio,endCall} = useWebRTC();
    const [lenses,setLenses] = useState([]);
    const [hidden,setHidden] = useState(false);
    const [seconds,setSeconds] = useState(0);
    const [panel,setPanel] = useState('');
    const [page,setPage] = useState(0);
    const [focus,setFocus] = useState('');
    const [swapped,setSwapped] = useState(false);
    const [compact,setCompact] = useState(window.innerWidth<680);
    const stage = useRef(null);
    const preview = useRef(null);
    const peers = useMemo(()=>Object.values(remoteParticipants),[remoteParticipants]);
    const peer = peers[0];
    const group = call.callMode==='group';
    const video = callType==='video';
    const switchMode=action=>{
        if (action==='cancel') useCallStore.setState({videoRequest:{...call.videoRequest,cancelled:true}});
        getSocket()?.emit('switchCallMode',{action,callId:call.callId,id:call.videoRequest?.id});
    };
    useEffect(()=>{if (call.videoRequest || !video) setPanel('');},[call.videoRequest,video]);
    const title = group ? call.chatName : callerInfo?.name || 'Call';
    const status = securing ? 'Securing call…' : call.mediaReconnecting || peers.some(p=>p.reconnecting) ? 'Reconnecting…' :
        !isInCall ? (call.callState === 'ringing' ? 'Ringing…' : 'Calling…') : (group ? (peers.length+1)+' in call · ' : '')+fmt(seconds);
    const self = {userId:'self',name:'You',avatar:me?.avatar,isMuted:isAudioMuted,
        isVideoOff:!isScreenSharing && (!video||isVideoOff),sharing:isScreenSharing,stream:localStream,
        mirror:!isScreenSharing && call.cameraFacing==='user'};
    const people = [...peers,self];
    const selected = group && people.find(p=>p.userId===focus);
    const size = compact ? 4 : 9;
    const pages = Math.ceil(people.length/size);
    const currentPage = Math.min(page,pages-1);
    const tiles = selected ? [selected] : people.slice(currentPage*size,(currentPage+1)*size);
    const visible = tiles.map(p=>p.userId).join(',');
    const open = name => setPanel(panel===name?'':name);
    const blocked = mediaBusy || securing || call.mediaReconnecting || !isInCall || (group && !call.groupRoom);
    const immersive = video && isInCall && !securing;
    const quiet = immersive && hidden && !panel;
    const columns = tiles.length===1 || (compact && tiles.length===2) ? 1 : tiles.length<=4 ? 2 : 3;
    const rows = Math.ceil(tiles.length/columns);
    const lastRow = tiles.length%columns || columns;
    const flip = async ()=>{
        const list = await cameras();
        if (list.length<=2) return switchCamera();
        setLenses(list);
        setPanel('Choose camera');
    };
    useEffect(()=>{
        if (!immersive || panel || isMinimized) { setHidden(false); return; }
        let timer;
        const reset = ()=>{
            clearTimeout(timer);
            timer = setTimeout(()=>{
                if (!document.querySelector('.vc-room button:focus-visible')) setHidden(true);
            },6000);
        };
        const key = ()=>{setHidden(false);reset();};
        reset();
        window.addEventListener('pointerdown',reset);
        window.addEventListener('keydown',key);
        return ()=>{
            clearTimeout(timer);
            window.removeEventListener('pointerdown',reset);
            window.removeEventListener('keydown',key);
        };
    },[immersive,panel,isMinimized]);
    const sharing = peers.find(p=>p.sharing)?.userId;
    const main = swapped ? self : peer || {name:title,avatar:callerInfo?.avatar,isMuted:true};
    // Choose by published camera state, even before LiveKit subscribes to the track.
    const miniPerson = peers.find(p=>p.sharing) || selected || (swapped && !group ? self :
        tiles.find(p=>p!==self && !p.isVideoOff) || peers.find(p=>!p.isVideoOff) || peer || self);
    const miniVideo = isMinimized && (video || sharing);
    const subscribed = isMinimized ? (miniVideo && miniPerson!==self ? miniPerson.userId : '') : visible;
    const pip = !group && (video || isScreenSharing || (swapped && peer?.sharing));
    useEffect(()=>{
        const resize = ()=>setCompact(window.innerWidth<680);
        const escape = e=>{if(e.key==='Escape') setPanel('');};
        window.addEventListener('resize',resize);
        window.addEventListener('keydown',escape);
        return ()=>{window.removeEventListener('resize',resize);window.removeEventListener('keydown',escape);};
    },[]);
    useEffect(()=>{
        if (group) setFocus(sharing||'');
        else if (sharing || !video) setSwapped(false);
    },[sharing,group,video,isScreenSharing]);
    useEffect(()=>{
        if (mediaServer) setVisiblePeers(subscribed ? subscribed.split(',') : []);
    },[subscribed,mediaServer,securing,remoteParticipants]);
    useEffect(()=>{
        if (preview.current && localStream) preview.current.srcObject = localStream;
    },[localStream,swapped,isMinimized,isVideoOff,pip]);
    useEffect(()=>{
        if (!isInCall && call.isCalling && call.callState === 'ringing') {
            startRingback();
            return () => stopRingback();
        }
        stopRingback();
        return undefined;
    },[isInCall,call.isCalling,call.callState]);
    useEffect(()=>{
        if (!callStartedAt) return;
        const tick = ()=>setSeconds(Math.max(0,Math.floor((Date.now()-callStartedAt)/1000)));
        tick();
        const timer = setInterval(tick,1000);
        return ()=>clearInterval(timer);
    },[callStartedAt]);

    if (miniVideo) return <MiniVideo person={miniPerson} play={play} title={miniPerson===self ? title : miniPerson.name || title}
        status={isScreenSharing?'Sharing · '+status:status} restore={()=>setMinimized(false)}>
        <button aria-label={isAudioMuted?'Unmute':'Mute'} aria-pressed={isAudioMuted} onClick={toggleAudio}>
            <ActionIcon name={isAudioMuted?'micOff':'mic'} size={19}/>
        </button>
        {isScreenSharing ? <button aria-label="Stop sharing" onClick={toggleScreenShare}><MonitorOff size={18}/></button> :
            video && <button aria-label={isVideoOff?'Cam on':'Cam off'} aria-pressed={isVideoOff}
                disabled={mediaBusy||securing} onClick={toggleVideo}><ActionIcon name={isVideoOff?'videoOff':'video'} size={19}/></button>}
        <button aria-label="End call" onClick={endCall}><ActionIcon name="hangup" size={20}/></button>
    </MiniVideo>;
    const audioPrompt = play && <button className="vc-play" onClick={play}><Volume2 size={18}/>Tap to hear the call</button>;
    if (isMinimized) return <>{audioPrompt}<div className="mini-call spring-in">
        <i className="mini-call-dot" aria-hidden="true" />
        <button type="button" onClick={()=>setMinimized(false)} aria-label="Restore call">
            <span className="truncate">{title}</span><small>{isScreenSharing?'Sharing · ':''}{status}</small>
        </button>
        {isScreenSharing && <button type="button" aria-label="Stop sharing" onClick={toggleScreenShare}><MonitorOff size={18}/></button>}
        <button type="button" aria-label={isAudioMuted?'Unmute':'Mute'} onClick={toggleAudio}>{isAudioMuted?<MicOff size={18}/>:<Mic size={18}/>}</button>
        <button type="button" aria-label="End call" onClick={endCall}><ActionIcon name="hangup" size={19}/></button>
    </div></>;

    return <section className="vc-room" data-immersive={immersive} data-quiet={quiet} role="dialog" aria-modal="true" aria-label="Active call">
        {audioPrompt}
        {call.videoRequest && <VideoRequest name={title} stage={call.videoRequest.stage} respond={switchMode}/>}
        <header className="vc-head" inert={quiet ? '' : undefined}>
            <button type="button" autoFocus aria-label="Minimize call" onClick={()=>setMinimized(true)}><Minimize2 size={19}/></button>
            <div className="vc-title"><strong>{title}</strong><small><i data-live={isInCall && !securing}/>{status}</small></div>
            <button type="button" className="vc-route" aria-label="Connection quality" onClick={()=>open('Security')}>
                <Signal size={16}/><span>{mediaServer?'Encrypted room':peer?.relayed?'Relay':peer?.relayed===false?'Direct':'Connecting'}
                    {Number.isFinite(peer?.latency)?' · '+peer.latency+' ms':''}</span>
            </button>
            {isInCall && <button type="button" aria-label="Add people" className="vc-add" disabled={blocked || people.length>=32}
                onClick={()=>open('Add people')}><ActionIcon name="invite" size={21}/></button>}
            <button type="button" aria-label="Participants" onClick={()=>open('Participants')}><Users size={19}/></button>
        </header>
        <div className="vc-stage" onClick={event=>{
            if (event.target.closest('button,[role="button"]')) return;
            if (panel) setPanel('');
            else if (immersive) setHidden(v=>!v);
        }}>
            {group ? <div className="vc-grid" data-single={tiles.length===1} style={{'--rows':rows}}>
                {tiles.map((p,index)=><Tile key={p.userId} span={6/(index>=tiles.length-lastRow ? lastRow : columns)} person={p} local={p===self}
                    multiple={tiles.length>1} focus={()=>setFocus(p.userId)} calling={!isInCall && p!==self}/>)}
            </div> : <Tile person={main} local={swapped} calling={!isInCall && !swapped}/>}
            {pip && <div className="vc-pip-area" ref={stage}><DraggablePiP localVideoRef={preview} remoteParticipant={peer} isVideoCall={video||isScreenSharing}
                isVideoOff={self.isVideoOff} isAudioMuted={isAudioMuted} isScreenSharing={isScreenSharing} mirror={self.mirror}
                isSwapped={swapped} onSwap={()=>peer && setSwapped(s=>!s)} containerRef={stage}/></div>}
            {selected ? <button className="vc-page" onClick={()=>setFocus('')}>Show grid</button> : group && pages>1 &&
                <div className="vc-page"><button aria-label="Previous page" onClick={()=>setPage((currentPage+pages-1)%pages)}><ChevronLeft/></button>
                    {currentPage+1} / {pages}<button aria-label="Next page" onClick={()=>setPage((currentPage+1)%pages)}><ChevronRight/></button></div>}
        </div>
        <footer className="vc-footer" inert={quiet ? '' : undefined}>
            <div className="vc-note">
                {isScreenSharing ? <><MonitorUp size={15}/>Sharing screen
                    {hasDisplayAudio() ? <button onClick={toggleSharedAudio}>{call.sharingAudio?'Mute shared audio':'Share audio'}</button> : ' · No system audio'}</> :
                    <button onClick={()=>open('Security')}><ShieldCheck size={15}/>{securing?'Securing call…':'End-to-end encrypted'}</button>}
                {!group && isInCall && !isScreenSharing && <button className="vc-mode" disabled={blocked || !!call.videoRequest || (!video && peer?.sharing)}
                    aria-label={video?'Switch to audio':'Switch to video'} onClick={()=>switchMode(video?'audio':'request')}>
                    <ActionIcon name={video?'videoOff':'video'} size={16}/>{video?'Audio only':'Switch to video'}
                </button>}
            </div>
            <div className="vc-dock" role="group" aria-label="Call controls" data-video={video}>
                <Tool icon={isAudioMuted?'micOff':'mic'} label={isAudioMuted?'Unmute':'Mute'} onClick={toggleAudio} active={isAudioMuted}/>
                {video ? <Tool icon={isVideoOff?'videoOff':'video'} label={isVideoOff?'Cam on':'Cam off'} onClick={toggleVideo}
                    disabled={mediaBusy||securing||isScreenSharing} active={isVideoOff}/> :
                    <Tool icon={silenced?'silent':'sound'} label={silenced?'Listen':'Silence'} onClick={toggleSound} active={silenced}/>}
                {video && <Tool icon="flip" label="Flip" disabled={blocked||isScreenSharing} onClick={flip}/>}
                {video && <Tool icon="effects" label="Effects" active={panel==='Effects'||call.cameraEffect!=='Natural'}
                    disabled={blocked||isScreenSharing||isVideoOff} onClick={()=>open('Effects')}/>}
                <Tool icon={isScreenSharing?'stop':'share'} label={isScreenSharing?'Stop':'Share'} active={isScreenSharing}
                    onClick={isScreenSharing?toggleScreenShare:()=>open('Share screen')} disabled={mediaBusy||(!isScreenSharing&&blocked)}/>
                <Tool icon="hangup" label="End call" danger onClick={endCall}/>
            </div>
        </footer>
        {panel && <aside className="vc-panel spring-in" aria-label={panel}>
            <header><h3>{panel}</h3><button aria-label="Close panel" onClick={()=>setPanel('')}><X size={18}/></button></header>
            {panel==='Add people' && <InvitePeople call={call} me={me} people={people}/>}
            {panel==='Choose camera' && lenses.map((lens,index)=>
                <button key={lens.deviceId} className="vc-row" disabled={blocked} aria-pressed={activeCamera()===lens.deviceId}
                    onClick={()=>{setPanel('');if (activeCamera()!==lens.deviceId) switchCamera(lens.deviceId);}}>
                    <ActionIcon name="camera" size={20}/><span>{lens.label || 'Camera '+(index+1)}</span>
                    {activeCamera()===lens.deviceId && <Check size={18}/>}
                </button>)}
            {panel==='Share screen' && (navigator.mediaDevices?.getDisplayMedia ? <>
                <p>Choose a tab, window or screen. Turn on audio in the browser picker to share sound when available.</p>
                <button className="vc-primary" onClick={()=>{setPanel('');toggleScreenShare();}}><MonitorUp size={17}/>Choose screen</button>
            </> : <p>Screen sharing is unavailable in this browser. You can still watch another person’s presentation.</p>)}
            {panel==='Effects' && <>
                <p>Processed on this device and visible to everyone on the call.</p>
                <div className="vc-effects">{effects.map(effect=>
                    <button key={effect} disabled={blocked} aria-pressed={call.cameraEffect===effect}
                        onClick={()=>selectCamera(effect)}><i data-effect={effect}>{call.cameraEffect===effect&&<Check size={20}/>}</i>{effect}</button>)}</div>
                {mediaBusy && <p role="status">Preparing camera…</p>}
            </>}
            {panel==='Participants' && people.map(p=>
                <button key={p.userId} className="vc-row" onClick={()=>{if(group)setFocus(p.userId);else setSwapped(p===self&&video);setPanel('');}}>
                    <Portrait person={p}/><span>{p.name}</span>{p.sharing&&<MonitorUp size={15}/>}{p.isMuted?<MicOff size={16}/>:<Mic size={16}/>}
                </button>)}
            {panel==='Security' && <>
                <strong className="vc-secure"><Lock size={16}/>End-to-end encrypted</strong>
                <p>{mediaServer && !group ? 'Your devices encrypt the call before it reaches the relay. Only the two participating devices receive the call key.' :
                    mediaServer?'Your devices encrypt media before it reaches the group server. The host refreshes the key whenever people join or leave.':
                    'Your browser encrypts media for each participant. Compare the matching code with each person over a trusted channel.'}</p>
                {!mediaServer && peers.map(p=>p.safetyCode&&<div className="vc-code" key={p.userId}>{p.name}<code>{p.safetyCode}</code></div>)}
                {!mediaServer && <p>Direct connections may reveal your IP address to other participants.</p>}
            </>}
        </aside>}
    </section>;
}
