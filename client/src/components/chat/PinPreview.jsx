import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import { peekChat, readChat } from '../../utils/privateChat';
import { attachmentLabel, resolveAttachmentMime } from '../../utils/media';

function PinContent({ message, compact }) {
    const target = useRef(null);
    const [preview, setPreview] = useState(null);

    useEffect(() => {
        let controller, url;
        async function load() {
            if (controller) return;
            controller = new AbortController();
            const { signal } = controller;
            let thumbnail;
            try {
                const body = message.inlineEncrypted ? peekChat(message) || await readChat(message, signal, {
                    onThumbnail: src => { thumbnail = src; },
                }) : message;
                if (signal.aborted) return;
                if (!body) return setPreview({text:'Open message to view'});
                const file = body.file;
                const info = file && resolveAttachmentMime(file);
                const kind = file ? (file.asDocument ? 'document' : info.kind) :
                    body.type || (body.imageUrl ? 'image' : body.videoUrl ? 'video' : undefined);
                const name = file?.name || body.fileName;
                const caption = body.text !== name && body.text;
                const visual = kind === 'image' || kind === 'video';
                const label = kind === 'audio' ? 'Voice note' : attachmentLabel(kind, name);
                let src;
                if (visual && !compact) {
                    if (thumbnail) src = thumbnail;
                    else if (file?.blob) {
                        url = URL.createObjectURL(file.blob.slice(0, file.blob.size, info.mime));
                        src = url;
                    } else if (!message.inlineEncrypted) src = body.fileUrl || body.imageUrl || body.videoUrl;
                }
                setPreview({src, video:kind === 'video' && !thumbnail, kind,
                    text:body.poll?.question || caption || (!src && label) || ''});
            } catch {
                if (!signal.aborted) setPreview({text:'Open message to view'});
            }
        }
        function release() {
            controller?.abort();
            controller = null;
            if (url) URL.revokeObjectURL(url);
            url = null;
        }
        if (compact || !window.IntersectionObserver) { load(); return release; }
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) load();
            else { release(); setPreview(null); }
        }, {rootMargin:'120px'});
        observer.observe(target.current);
        return () => { observer.disconnect(); release(); };
    }, [message, compact]);

    return <span ref={target} className="pin-content">
        {preview?.src && <span className="pin-visual">
            {preview.video ? <video aria-label="Pinned video" src={preview.src + '#t=0.1'} preload="metadata" muted playsInline/> :
                <img src={preview.src} alt={preview.kind === 'video' ? 'Pinned video' : 'Pinned photo'}/>}
            {preview.kind === 'video' && <Play size={26} fill="currentColor" aria-hidden="true"/>}
        </span>}
        {preview?.text && <span className="pin-text" dir="auto">{preview.text}</span>}
        {!preview && 'Loading…'}
    </span>;
}

export default function PinPreview({ message, compact = false }) {
    const ready = usePrivacy(state => state.mode === 'ready' || !!state.identity);
    const keyId = usePrivacy(state => state.keyId);
    if (message.isDeleted || Date.parse(message.expiresAt) <= Date.now()) return 'Message unavailable';
    if (message.viewOnce?.enabled) return 'View once media';
    if (message.type === 'sealed' && !message.inlineEncrypted) return 'Private message';
    if (message.inlineEncrypted && !ready) return 'Unlock to view';
    return <PinContent key={message._id + ':' + keyId} message={message} compact={compact}/>;
}
