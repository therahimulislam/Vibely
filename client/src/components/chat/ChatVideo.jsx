import { useRef, useState } from 'react';
import { Download, Play } from 'lucide-react';
import { downloadAttachment } from '../../utils/media';

export default function ChatVideo({ src, name, blob, onError, onFrame, poster }) {
    const video = useRef(null);
    const [started, setStarted] = useState(false);
    const play = () => {
        // Leave native controls available if autoplay policy rejects playback.
        setStarted(true);
        video.current.play().catch(() => {});
    };
    return <div className="chat-video">
        <video ref={video} poster={poster || undefined} playsInline controls={started} preload="metadata" src={src} onLoadedData={onFrame}
            onPlay={() => setStarted(true)} onEnded={() => setStarted(false)} onError={onError}/>
        {!started && <button type="button" className="video-start" aria-label="Play video" onClick={play}>
            <span className="media-icon"><Play size={20} fill="currentColor"/></span>
        </button>}
        <button type="button" className="media-icon" aria-label="Download video"
            onClick={() => downloadAttachment(src, name || 'video', blob)}><Download size={17}/></button>
    </div>;
}
