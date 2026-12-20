import { useEffect, useRef, useState } from 'react';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import { X, EyeOff, Volume2, VolumeX } from 'lucide-react';

export default function ViewOnceMediaViewer({ messageId, mediaUrl, type, caption, durationSeconds = 10, onClose, preview=false }) {
    const username=useAuthStore(s=>s.user?.username);
    const dialog = useRef();
    const close = useRef(onClose);
    const confirmed = useRef(false);
    const displayed = () => {
        if (preview || !messageId || confirmed.current || document.hidden) return;
        confirmed.current = true;
        api.post('/messages/'+messageId+'/view-once/displayed').catch(()=>{
            // Do not repeat a claim or reopen media if the receipt cannot be sent.
            confirmed.current = false;
        });
    };
    const [remaining, setRemaining] = useState(durationSeconds);
    const [error, setError] = useState(false);
    const [muted, setMuted] = useState(true);
    useEffect(() => { close.current = onClose; }, [onClose]);
    useEffect(() => {
        const node = dialog.current;
        node.showModal();
        const deadline = Date.now() + durationSeconds * 1000;
        const timeout = setTimeout(() => close.current(), durationSeconds * 1000);
        const countdown = setInterval(() => setRemaining(Math.max(0, Math.ceil((deadline-Date.now())/1000))), 200);
        const shield = () => {
            node.classList.add('obscured');
            close.current();
        };
        const hide = () => { if (document.hidden || Date.now() >= deadline) shield(); };
        const shortcuts = event => {
            const modifier = event.ctrlKey || event.metaKey;
            if (event.key === 'PrintScreen' || (modifier && event.shiftKey && ['3','4','5','s'].includes(event.key.toLowerCase()))) {
                event.preventDefault();
                shield();
            } else if (modifier && ['s','p','c'].includes(event.key.toLowerCase())) event.preventDefault();
        };
        window.addEventListener('keydown', shortcuts, true);
        window.addEventListener('keyup', shortcuts, true);
        window.addEventListener('blur', shield);
        window.addEventListener('pagehide', shield);
        window.addEventListener('beforeprint', shield);
        document.addEventListener('visibilitychange', hide);
        return () => {
            window.removeEventListener('keydown',shortcuts,true);
            window.removeEventListener('keyup',shortcuts,true);
            window.removeEventListener('blur',shield);
            window.removeEventListener('pagehide',shield);
            window.removeEventListener('beforeprint',shield);
            node.close();
            clearInterval(countdown);
            clearTimeout(timeout);
            document.removeEventListener('visibilitychange', hide);
        };
    }, [durationSeconds, mediaUrl]);
    return <dialog ref={dialog} className="media-viewer once-viewer" aria-label="View once" onCancel={onClose}
        onPointerDown={e=>e.stopPropagation()}
        onContextMenu={e=>{ e.preventDefault(); e.stopPropagation(); }} onDragStart={e=>e.preventDefault()} onCopy={e=>e.preventDefault()}
        onClick={e=>{ if(e.target === dialog.current) onClose(); }}>
        <header><EyeOff size={20}/> {preview?'Sender preview':'View once'}
            <span style={{'--remaining':remaining/durationSeconds}} aria-label={'Closing in '+remaining+' seconds'}>{remaining}</span>
            {type==='video' && <button aria-label={muted?'Unmute':'Mute'} onClick={()=>setMuted(!muted)}>{muted?<VolumeX/>:<Volume2/>}</button>}
            <button onClick={onClose} aria-label="Close view once"><X/></button>
        </header>
        {error ? <p role="alert">This file couldn’t load. Ask the sender to share it again.</p>
            : type === 'video' ? <video onLoadedData={displayed} onPlaying={displayed} src={mediaUrl} autoPlay playsInline disablePictureInPicture disableRemotePlayback controlsList="nodownload noremoteplayback" muted={muted} onError={()=>setError(true)}/>
            : <img onLoad={displayed} draggable={false} src={mediaUrl} alt="View once media" onError={()=>setError(true)}/>}
        {!preview && username && <span aria-hidden="true" className="once-attribution">@{username}</span>}
        <footer>{caption || (preview?'This preview won’t use the recipient’s view.':'@'+username+' · Closes when you leave this window')}</footer>
    </dialog>;
}
