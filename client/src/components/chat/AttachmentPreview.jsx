import { useState } from 'react';
import AvatarCropModal from '../user/AvatarCropModal';
import { CalendarClock, Crop, EyeOff, FileText, RotateCcw, X } from 'lucide-react';
import { attachmentLabel } from '../../utils/media';
import { fileSize } from '../../utils/conversation';
import DocumentPreview from './DocumentPreview';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import Sheet from '../ui/Sheet';
import VoicePlayer from './VoicePlayer';

export default function AttachmentPreview({ file, src, type, voice, pending, progress, error,
    remove, retry, verify, viewOnce, toggleViewOnce, replace, schedule, compression, cancelCompression }) {
    const [expanded,setExpanded]=useState(false);
    const [crop, setCrop] = useState(false);
    const visual = type === 'image' || type === 'video';
    return <section className="attachment-preview spring-in" aria-label="Attachment preview">
        <div className="attachment-tools">
            {type === 'document' && <FileText size={22} />}
            <div className="attachment-name">
                <strong className="truncate">{voice ? 'Voice note' : attachmentLabel(type, file.name)}</strong>
            </div>
            {type !== 'video' && <small>{fileSize(file.size)}</small>}
            <button className="attachment-schedule" disabled={pending} onClick={schedule} aria-label="Schedule attachment" title="Schedule attachment">
                <CalendarClock size={17}/> <span>Schedule</span>
            </button>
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
            {viewOnce && <p className="muted text-xs">Each recipient gets one 10-second view. Captions open with the media. Screenshots are possible.</p>}
            {crop && <AvatarCropModal file={file} src={src} flexible title="Crop photo"
                onCancel={()=>setCrop(false)} onConfirm={next=>{replace(next);setCrop(false);}}/>}
        </>}
        {type === 'audio' && <VoicePlayer src={src} voice={voice} />}
        {compression !== null && <CompressionProgress value={compression} cancel={cancelCompression}/>}
        {pending && compression === null && <div className="flex items-center gap-3 text-xs" role="status">
            <progress className="flex-1" max={100} value={progress} />
            {progress === 100 ? 'Processing…' : 'Uploading ' + progress + '%'}
        </div>}
        {error && !pending && <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
            <span className="flex-auto basis-48 min-w-0 break-words">{error.message || error}</span>
            {error.code === 'KEY_REVIEW_REQUIRED' ?
                <button className="v-subtle" onClick={verify}>Verify keys</button> :
                <button className="inline-flex items-center gap-1 font-semibold" onClick={retry}><RotateCcw size={15} /> Retry</button>}
        </div>}
    </section>;
}


export function CompressionProgress({ value, cancel }) {
    return <div className="encode-progress" role="status">
        <progress max={100} value={value}/>
        Compressing {value}%
        <button onClick={cancel}>Cancel</button>
    </div>;
}
