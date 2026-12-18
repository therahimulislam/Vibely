import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Crop, Send, Trash2, Check, Clock3 } from 'lucide-react';
import useStatusStore from '../../store/useStatusStore';
import AvatarCropModal from '../user/AvatarCropModal';
import Sheet from '../ui/Sheet';

const themes = [
    ['Pine','#157960','#07423f'], ['Dusk','#ab415d','#562762'], ['Lagoon','#167b94','#17427c'],
    ['Clay','#b65e2c','#873339'], ['Iris','#7950bc','#332372'], ['Slate','#40546a','#1b2330'],
].map(([label,from,to])=>({label,background:'linear-gradient(135deg, '+from+' 0%, '+to+' 100%)'}));
const formats = ['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','video/quicktime'];

export default function StatusComposerModal({onClose}) {
    const createStatus = useStatusStore(s=>s.createStatus);
    const [text,setText] = useState('');
    const [theme,setTheme] = useState(themes[0]);
    const [media,setMedia] = useState(null);
    const [progress,setProgress] = useState(null);
    const [error,setError] = useState('');
    const [crop,setCrop] = useState(false);
    const portal = useRef();
    const picker = useRef();
    const busy = progress!==null;
    const video = media?.file.type.startsWith('video/');
    useEffect(()=>()=>{if(media)URL.revokeObjectURL(media.url);},[media]);

    const choose = file=>{
        if (!file || busy) return;
        if (!formats.includes(file.type) || !file.size || file.size>25*1024**2) {
            return setError('Choose a JPG, PNG, GIF, WebP, MP4, WebM or MOV up to 25 MB.');
        }
        setError('');
        setMedia({file,url:URL.createObjectURL(file)});
    };
    async function post() {
        if(busy || (!text.trim()&&!media)) return;
        setError('');
        setProgress(0);
        try {
            const data = new FormData();
            data.append('text',text.trim());
            data.append('background',theme.background);
            if(media) data.append('media',media.file);
            await createStatus(data,event=>setProgress(Math.round(100*(event.progress||0))));
            onClose();
        } catch (e) {
            setError(e.message);
            setProgress(null);
        }
    }
    return <Sheet title="New status" busy={busy} close={()=>crop?setCrop(false):onClose()} className="status-compose">
        <div className="status-stage" style={{background:theme.background}} onDragOver={e=>e.preventDefault()}
            onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0]);}}>
            {!media?<strong>{text || 'What’s happening?'}</strong>:
                video?<video src={media.url} controls playsInline/>:<img src={media.url} alt="Status preview"/>}
        </div>
        {!media && <div className="status-themes">{themes.map(t=><button key={t.label} style={{background:t.background}}
            aria-label={t.label} aria-pressed={theme===t} disabled={busy} onClick={()=>setTheme(t)}>{theme===t && <Check size={18}/>}</button>)}</div>}
        <input type="file" ref={picker} className="!hidden" aria-label="Status file" accept={formats.join(',')}
            onChange={e=>{choose(e.target.files[0]);e.target.value='';}}/>
        <div className="status-actions">
            <button className="v-subtle" disabled={busy} onClick={()=>picker.current.click()}><ImagePlus size={18}/>{media?'Replace':'Photo or video'}</button>
            {!media?<small>Drop a file · 25 MB</small>:<>
                {!video && media.file.type!=='image/gif' && <button className="v-subtle" disabled={busy} onClick={()=>setCrop(true)}><Crop size={16}/>Crop</button>}
                <button className="icon-button" disabled={busy} aria-label="Remove status file" onClick={()=>setMedia(null)}><Trash2 size={17}/></button>
            </>}
        </div>
        <label>{media?'Caption':'Status text'} <small className="muted">{text.length}/500</small>
            <textarea rows={2} placeholder={media?'Add a caption…':'Share a thought…'} disabled={busy} maxLength={500} value={text} onChange={e=>setText(e.target.value)}/>
        </label>
        {error && <p role="alert">{error}</p>}
        {busy && <progress value={progress} max={100} aria-label="Uploading status"/>}
        <footer><span><Clock3 size={15}/>Mutual contacts · 24h</span>
            <button className="v-primary" disabled={busy || (!text.trim()&&!media)} onClick={post}>{busy?(progress===100?'Posting…':progress+'%'):'Post status'}<Send size={16}/></button></footer>
        <div ref={portal} hidden={!crop}/>
        {crop && <AvatarCropModal portalTarget={portal.current} flexible title="Crop photo" file={media.file} src={media.url}
            onConfirm={file=>{setCrop(false);choose(file);}} onCancel={()=>setCrop(false)}/>}
    </Sheet>;
}
