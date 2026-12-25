import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import ChatVideo from './ChatVideo';
import ImagePreview from './ImagePreview';
import VoicePlayer from './VoicePlayer';
import { SentDocumentCard } from './DocumentPreview';
import ViewOnceCard from './ViewOnceCard';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import toast from 'react-hot-toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, Download, RotateCw } from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import { isTemporaryReadError, peekChat, readChat } from '../../utils/privateChat';
import { saveThumbnail } from '../../utils/offlineMessages';
import { isOffline } from '../../utils/offlineStore';
import { downloadAttachment, resolveAttachmentMime } from '../../utils/media';

function Attachment({ file, isOwn, message, onFrame, thumbnail }) {
    const messageId = message._id;
    const [url, setUrl] = useState('');
    const [showImage, setShowImage] = useState(false);
    const [mediaFailed, setMediaFailed] = useState(false);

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
        setMediaFailed(false);
        if (!blob) {
            setUrl('');
            return undefined;
        }
        const src = URL.createObjectURL(blob);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [blob]);

    if (!blob || !url) return null;

    if (file.asDocument === true || info.kind === 'document' || mediaFailed) {
        return (
            <SentDocumentCard
                file={blob}
                fileName={file.name || 'Document'}
                fileSizeBytes={blob.size}
                fileUrl={url}
                mime={file.mime || info.mime}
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
                        alt="Shared photo"
                        className="block w-full max-h-[min(44dvh,380px)] object-cover rounded-[14px]"
                        onLoad={onFrame}
                        onError={() => setMediaFailed(true)}
                    />
                </button>
            )}
            {info.kind === 'video' && <ChatVideo poster={thumbnail} onFrame={onFrame} key={url} src={url} name={file.name} blob={blob}
                onError={() => setMediaFailed(true)}/>}
            {info.kind === 'audio' && (isNote
                ? <VoicePlayer src={url} voice={voice} id={messageId}/>
                : <audio className="max-w-full mb-1" controls src={url} />
            )}
            {info.kind === 'audio' && <button
                type="button"
                className="msg-file-row flex items-center gap-2 text-xs opacity-85 hover:opacity-100 transition-opacity w-full min-w-0 py-1"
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

function EncryptedOnce({ message, isGroup }) {
    const uid = useAuthStore(state => state.user?._id);
    const own = (message.senderId?._id || message.senderId) === uid;
    const [viewer, setViewer] = useState(null);
    const [pending, setPending] = useState(false);
    const markOpened = () => useChatStore.getState().markViewOnceOpened(message.chatId, message._id);
    useEffect(() => () => { if (viewer) URL.revokeObjectURL(viewer.mediaUrl); }, [viewer]);
    const show = async () => {
        setPending(true);
        try {
            const { file, text } = await readChat(message, undefined, {onClaim:markOpened});
            const info = resolveAttachmentMime(file);
            if (!['image', 'video'].includes(info.kind)) throw Error('Unsupported format');
            const blob = file.blob.slice(0, file.blob.size, info.mime);
            setViewer({ mediaUrl: URL.createObjectURL(blob), type: info.kind, caption: text });
        } catch (error) {
            if (error.response?.data?.error === 'Already viewed.') markOpened();
            toast.error(error.response?.data?.error || 'Could not open the encrypted attachment.');
        } finally { setPending(false); }
    };
    return <>
        <ViewOnceCard isGroup={isGroup} message={message} own={own} pending={pending} onOpen={show}/>
        {viewer && <ViewOnceMediaViewer messageId={message._id} {...viewer} onClose={() => setViewer(null)} />}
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
    const { _id, chatId, clientMessageId, inlineEncrypted, expiresAt } = message;
    const senderId = message.senderId?._id || message.senderId;
    const [content, setContent] = useState(() => peekChat(message));
    const [failure, setFailure] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [thumbnail, setThumbnail] = useState(null);
    const [download, setDownload] = useState(false);

    useEffect(() => {
        const reference = { _id, chatId, clientMessageId, senderId, inlineEncrypted, expiresAt };
        const cached = peekChat(reference);
        if (cached) {
            setContent(cached);
            return;
        }
        const controller = new AbortController();
        readChat(reference, controller.signal, {
            forceDownload: download,
            onThumbnail: src => { if (!controller.signal.aborted) setThumbnail(src); },
        })
            .then(body => { if (!controller.signal.aborted) setContent(body); })
            .catch(err => {
                if (controller.signal.aborted) return;
                // The sender's upload may have been acknowledged while a socket
                // echo was still loading. Prefer the confirmed local copy.
                const sent = peekChat(reference);
                if (sent) setContent(sent);
                else if (err.code === 'HISTORY_LINK_REQUIRED') setFailure('link');
                else if (err.code === 'DOWNLOAD_REQUIRED') setFailure('download');
                else setFailure(isTemporaryReadError(err) ? 'retry' : 'locked');
            });
        return () => controller.abort();
    }, [attempt, download, expiresAt, inlineEncrypted, _id, chatId, clientMessageId, senderId]);

    const retry = useCallback(() => {
        setFailure(null);
        setAttempt(n => n + 1);
    }, []);
    useEffect(() => {
        if (failure !== 'retry') return;
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [failure, retry]);

    const preview = thumbnail && <img src={thumbnail} alt="" className="w-full max-h-56 object-cover rounded-xl"/>;
    if (!content && failure === 'download') return <button type="button"
        className="flex gap-2 flex-col items-center text-sm p-2" onClick={() => { setDownload(true); setFailure(null); }}>
        {preview}<span className="inline-flex gap-2 items-center"><Download size={16}/>Tap to download</span>
    </button>;
    if (!content && failure === 'retry' && isOffline()) return <>{preview}<small>Available when online</small></>;
    if (!content && !failure && preview) return preview;
    if (!content && failure === 'link') return <button type="button" className="history-pending inline-flex gap-2 items-center text-sm py-2"
        onClick={() => usePrivacy.getState().open({tab:'history'})}>
        <RotateCw size={16}/>Sync earlier messages</button>;
    if (!content && failure) return <MessageRecovery message={message} retry={failure === 'retry' ? retry : null}/>;
    if (!content) return <span className="msg-decrypt-skeleton" aria-hidden="true" />;
    if (message.type === 'poll') return <EncryptedPoll message={message} content={content} />;
    return <>
        {content.file && <Attachment file={content.file} isOwn={isOwn} message={message} thumbnail={thumbnail}
            onFrame={!thumbnail && usePrivacy.getState().mode === 'ready' ? event => saveThumbnail(message, event.currentTarget) : undefined} />}
        {content.text && <p dir="auto" className={`${content.file ? 'msg-encrypted-caption' : 'msg-inline-text'} text-[15px] leading-[1.48] whitespace-pre-wrap break-words`}>{content.text}</p>}
    </>;
}

export default function EncryptedBubble({ message, isOwn = false, isGroup, children }) {
    const mode = usePrivacy(state => state.mode);
    const unlocked = usePrivacy(state => !!state.identity);
    const keyId = usePrivacy(state => state.keyId);
    const historyVersion = usePrivacy(state => state.historyVersion);
    const ready = mode === 'ready' || unlocked;
    if (message.viewOnce?.enabled) return ready ? <EncryptedOnce message={message} isGroup={isGroup}/> :
        <small className="inline-flex items-center gap-1 opacity-75 py-0.5"><Lock size={11}/>View once</small>;
    if (!message.inlineEncrypted) return children;
    if (ready) return <InlineMessage key={keyId + ':' + historyVersion} message={message} isOwn={isOwn}/>;
    if (mode === 'idle' || mode === 'loading') return <span className="msg-decrypt-skeleton" aria-hidden="true"/>;
    return <MessageRecovery message={message}/>;
}
