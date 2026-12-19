import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import ImagePreview from './ImagePreview';
import VoicePlayer from './VoicePlayer';
import { SentDocumentCard } from './DocumentPreview';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import toast from 'react-hot-toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, Download, RotateCw } from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import { isTemporaryReadError, peekChat, readChat } from '../../utils/privateChat';
import { downloadAttachment, resolveAttachmentMime } from '../../utils/media';

function Attachment({ file, isOwn, messageId }) {
    const [url, setUrl] = useState('');
    const [showImage, setShowImage] = useState(false);
    const [imgFailed, setImgFailed] = useState(false);

    const info = useMemo(() => resolveAttachmentMime(file), [file]);
    const blob = useMemo(() => {
        if (file?.blob instanceof Blob) {
            return info.mime && file.blob.type !== info.mime
                ? file.blob.slice(0, file.blob.size, info.mime)
                : file.blob;
        }
        return null;
    }, [file, info.mime]);

    useEffect(() => {
        setImgFailed(false);
        if (!blob) {
            setUrl('');
            return undefined;
        }
        const src = URL.createObjectURL(blob);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [blob]);

    if (!blob || !url) return null;

    if (info.kind === 'document' || (info.kind === 'image' && imgFailed)) {
        return (
            <SentDocumentCard
                file={blob}
                fileName={file.name || 'Document'}
                fileSizeBytes={blob.size}
                fileUrl={url}
                mime={info.kind === 'image' ? 'application/octet-stream' : info.mime}
                isOwn={isOwn}
            />
        );
    }

    const handleDownload = e => {
        e.stopPropagation();
        downloadAttachment(url, file.name || 'attachment', blob);
    };

    // Only render bounded recorder metadata from an encrypted attachment.
    const {voice} = file;
    const isNote = info.kind === 'audio' && Number.isFinite(voice?.duration) &&
        voice.duration > 0 && voice.duration <= 3600 && Array.isArray(voice.peaks) &&
        voice.peaks.length <= 48 && voice.peaks.every(n => Number.isFinite(n) && n >= 0 && n <= 100);
    const isVisualMedia = info.kind === 'image' || info.kind === 'video';

    return (
        <div className={isVisualMedia ? 'msg-media-card' : 'max-w-full'}>
            {info.kind === 'image' && (
                <button
                    type="button"
                    aria-label="Open photo"
                    className="message-image block w-full"
                    onClick={() => setShowImage(true)}
                >
                    <img
                        src={url}
                        alt={file.name || 'Shared photo'}
                        className="block w-full max-h-[min(44dvh,380px)] object-cover rounded-[14px]"
                        onError={() => setImgFailed(true)}
                    />
                </button>
            )}
            {info.kind === 'video' && (
                <div className="rounded-[14px] overflow-hidden bg-black/20">
                    <video className="block w-full max-h-[min(44dvh,360px)] object-contain" playsInline controls preload="metadata" src={url} />
                </div>
            )}
            {info.kind === 'audio' && (isNote
                ? <VoicePlayer src={url} voice={voice} id={messageId}/>
                : <audio className="max-w-full mb-1" controls src={url} />
            )}
            {info.kind !== 'image' && <button
                type="button"
                className={`msg-file-row flex items-center gap-2 text-xs opacity-85 hover:opacity-100 transition-opacity w-full min-w-0 ${isVisualMedia ? 'px-1.5 pt-1.5 pb-0.5' : 'py-1'}`}
                onClick={handleDownload}
                aria-label={`Download ${file.name || 'file'}`}
            >
                <span className="truncate flex-1 text-left">{isNote ? 'Voice note' : file.name || 'Download'}</span>
                <Download size={14} className="flex-shrink-0 opacity-90" />
            </button>}
            {showImage && (
                <ImagePreview
                    imageUrl={url}
                    fileName={file.name}
                    onClose={() => setShowImage(false)}
                />
            )}
        </div>
    );
}

function EncryptedOnce({ message }) {
    const uid = useAuthStore(state => state.user?._id);
    const own = (message.senderId?._id || message.senderId) === uid;
    const [viewer, setViewer] = useState(null);
    const [pending, setPending] = useState(false);
    const [opened, setOpened] = useState(message.viewOnce.hasViewed);
    useEffect(() => () => { if (viewer) URL.revokeObjectURL(viewer.mediaUrl); }, [viewer]);
    const show = async () => {
        setPending(true);
        try {
            const { file, text } = await readChat(message);
            setOpened(true);
            const info = resolveAttachmentMime(file);
            if (!['image', 'video'].includes(info.kind)) throw Error('Unsupported format');
            const blob = file.blob.slice(0, file.blob.size, info.mime);
            setViewer({ mediaUrl: URL.createObjectURL(blob), type: info.kind, caption: text });
        } catch (error) {
            if (error.response?.status === 410) setOpened(true);
            toast.error(error.response?.data?.error || 'Could not open the encrypted attachment.');
        } finally { setPending(false); }
    };
    return <>
        <button className="once-card" disabled={own || pending || opened} onClick={show}>
            <Lock size={16} />{own ? 'View once · Sent' : opened ? 'Already viewed' : pending ? 'Opening…' : 'View once · 10s'}
        </button>
        {viewer && <ViewOnceMediaViewer {...viewer} onClose={() => setViewer(null)} />}
    </>;
}

function EncryptedPoll({ message, content }) {
    const uid = useAuthStore(state => state.user?._id);
    const vote = useChatStore(state => state.votePoll);
    const options = message.poll.options;
    if (!Array.isArray(content.poll) || options.length !== content.poll.length ||
        options.some((row, i) => row.optionId !== content.poll[i]?.optionId || typeof content.poll[i]?.text !== 'string')) {
        return <small>Poll verification failed</small>;
    }
    return <div className="grid gap-2 min-w-[220px]">
        <b>{content.text}</b>
        {options.map(({ optionId, votes }, i) =>
            <button className="flex justify-between gap-3 rounded-xl p-3 bg-white/10 aria-pressed:ring-1"
                key={optionId} aria-pressed={votes.some(v => (v._id || v) === uid)}
                onClick={() => vote(message._id, optionId)}>
                <span>{content.poll[i].text}</span><b>{votes.length}</b>
            </button>)}
        <small>Encrypted poll · Votes visible to the group</small>
    </div>;
}

function MessageRecovery({ message, retry }) {
    const label = retry ? 'Retry loading message' : 'Open encrypted message';
    const open = () => usePrivacy.getState().open({tab:'letter', chatId:message.chatId, message});
    return <button type="button" className="inline-flex items-center justify-center min-w-10 min-h-10 rounded-full hover:bg-current/10"
        aria-label={label} title={label} onClick={retry || open}>
        {retry ? <RotateCw size={17}/> : <Lock size={16}/>}
    </button>;
}

function InlineMessage({ message, isOwn }) {
    const { _id, chatId, clientMessageId, inlineEncrypted } = message;
    const senderId = message.senderId?._id || message.senderId;
    const [content, setContent] = useState(() => peekChat(message));
    const [failure, setFailure] = useState(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const reference = { _id, chatId, clientMessageId, senderId, inlineEncrypted };
        const cached = peekChat(reference);
        if (cached) {
            setContent(cached);
            return;
        }
        const controller = new AbortController();
        readChat(reference, controller.signal)
            .then(body => { if (!controller.signal.aborted) setContent(body); })
            .catch(err => {
                if (controller.signal.aborted) return;
                // The sender's upload may have been acknowledged while a socket
                // echo was still loading. Prefer the confirmed local copy.
                const sent = peekChat(reference);
                if (sent) setContent(sent);
                else setFailure(isTemporaryReadError(err) ? 'retry' : 'locked');
            });
        return () => controller.abort();
    }, [attempt, inlineEncrypted, _id, chatId, clientMessageId, senderId]);

    const retry = useCallback(() => {
        setFailure(null);
        setAttempt(n => n + 1);
    }, []);
    useEffect(() => {
        if (failure !== 'retry') return;
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [failure, retry]);

    if (!content && failure) return <MessageRecovery message={message} retry={failure === 'retry' ? retry : null}/>;
    if (!content) return <span className="msg-decrypt-skeleton" aria-hidden="true" />;
    if (message.type === 'poll') return <EncryptedPoll message={message} content={content} />;
    return <>
        {content.file && <Attachment file={content.file} isOwn={isOwn} messageId={_id} />}
        {content.text && <p dir="auto" className="msg-encrypted-caption text-[15px] leading-[1.48] whitespace-pre-wrap break-words">{content.text}</p>}
        {!content.file && <small className="encrypted-meta inline-flex items-center gap-1 opacity-80"><Lock size={11} />End-to-end encrypted</small>}
    </>;
}

export default function EncryptedBubble({ message, isOwn = false, children }) {
    const mode = usePrivacy(state => state.mode);
    const unlocked = usePrivacy(state => !!state.identity);
    const keyId = usePrivacy(state => state.keyId);
    const ready = mode === 'ready' || unlocked;
    if (message.viewOnce?.enabled) return ready ? <EncryptedOnce message={message}/> :
        <small className="inline-flex items-center gap-1 opacity-75 py-0.5"><Lock size={11}/>View once</small>;
    if (!message.inlineEncrypted) return children;
    if (ready) return <InlineMessage key={keyId} message={message} isOwn={isOwn}/>;
    if (mode === 'idle' || mode === 'loading') return <span className="msg-decrypt-skeleton" aria-hidden="true"/>;
    return <MessageRecovery message={message}/>;
}
