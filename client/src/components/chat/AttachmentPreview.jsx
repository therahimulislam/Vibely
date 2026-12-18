import { EyeOff, FileText, RotateCcw, X } from 'lucide-react';
import { fileSize } from '../../utils/conversation';
import VoicePlayer from './VoicePlayer';

export default function AttachmentPreview({ file, src, type, voice, pending, progress, error,
    remove, retry, viewOnce, toggleViewOnce }) {
    const visual = type === 'image' || type === 'video';
    return <section className="attachment-preview spring-in" aria-label="Attachment preview">
        <div className="attachment-tools">
            {type === 'document' && <FileText size={22} />}
            <strong className="truncate">{voice ? 'Voice note' : file.name}</strong>
            <small>{fileSize(file.size)}</small>
            {visual && <button disabled={pending} aria-pressed={viewOnce} onClick={toggleViewOnce}
                title="Recipients can open once for 10 seconds">
                <EyeOff size={15} /> {viewOnce ? 'Once · 10s' : 'View once'}
            </button>}
            <button disabled={pending} onClick={remove} className="icon-button" aria-label="Remove attachment"><X size={18} /></button>
        </div>
        {type === 'image' && <img src={src} alt="Photo preview" />}
        {type === 'video' && <video controls playsInline src={src} />}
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
