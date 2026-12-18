import { useState } from 'react';
import AvatarCropModal from '../user/AvatarCropModal';
import { Crop, EyeOff, FileText, RotateCcw, X } from 'lucide-react';
import { fileSize } from '../../utils/conversation';
import DocumentPreview from './DocumentPreview';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import Sheet from '../ui/Sheet';
import VoicePlayer from './VoicePlayer';

export default function AttachmentPreview({ file, src, type, voice, pending, progress, error,
    remove, retry, viewOnce, toggleViewOnce, replace }) {
    const [expanded,setExpanded]=useState(false);
    const [crop, setCrop] = useState(false);
    const visual = type === 'image' || type === 'video';
    return <section className="attachment-preview spring-in" aria-label="Attachment preview">
        <div className="attachment-tools">
            {type === 'document' && <FileText size={22} />}
            <strong className="truncate">{voice ? 'Voice note' : file.name}</strong>
            <small>{fileSize(file.size)}</small>
            <button disabled={pending} onClick={remove} className="icon-button" aria-label="Remove attachment"><X size={18} /></button>
        </div>
        {type==='document' && <DocumentPreview file={file}/>}
        {visual && <>
            <div className="attachment-stage">
                {type === 'image' ? <button onClick={()=>setExpanded(true)} aria-label="Expand photo preview"><img src={src} alt="Photo preview" /></button> :
                    <video controls playsInline src={src} />}
                {viewOnce && <button className="once-preview" onClick={()=>setExpanded(true)}><EyeOff size={14}/>Preview · 10s</button>}
                {expanded && (viewOnce?<ViewOnceMediaViewer preview mediaUrl={src} type={type} onClose={()=>setExpanded(false)}/>:
                    <Sheet title="Photo preview" className="doc-sheet" close={()=>setExpanded(false)}><img src={src} alt="Selected attachment"/></Sheet>)}

            </div>
            <div className="attachment-actions">
                {type === 'image' && file.type !== 'image/gif' && <button disabled={pending} onClick={()=>setCrop(true)}><Crop size={16}/>Crop</button>}
                <button disabled={pending} aria-pressed={viewOnce} onClick={toggleViewOnce} aria-label="View once">
                    <EyeOff size={16}/> {viewOnce ? 'Once · 10s' : 'View once'}
                </button>
            </div>
            {viewOnce && <p className="muted text-xs">Each recipient gets one 10-second view. Captions stay visible. Screenshots are possible.</p>}
            {crop && <AvatarCropModal file={file} src={src} flexible title="Crop photo"
                onCancel={()=>setCrop(false)} onConfirm={next=>{replace(next);setCrop(false);}}/>}
        </>}
        {type === 'audio' && <VoicePlayer src={src} voice={voice} />}
        {pending && <div className="flex items-center gap-3 text-xs" role="status">
            <progress className="flex-1" max={100} value={progress} />
            {progress === 100 ? 'Processing…' : 'Uploading ' + progress + '%'}
        </div>}
        {error && !pending && <div className="flex items-center gap-3 text-sm" role="alert">
            <span className="flex-1">{error}</span>
            <button className="inline-flex items-center gap-1 font-semibold" onClick={retry}><RotateCcw size={15} /> Retry</button>
        </div>}
    </section>;
}
