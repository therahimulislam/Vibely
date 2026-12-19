import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import ImagePreview from './ImagePreview';
import { SentDocumentCard } from './DocumentPreview';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import toast from 'react-hot-toast';
import { useEffect, useMemo, useState } from 'react';
import { Lock, Download } from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import { peekChat, readChat } from '../../utils/privateChat';
import { downloadAttachment, resolveAttachmentMime } from '../../utils/media';
import { unpack } from '../../utils/vault';

function Attachment({ file, isOwn }) {
    const [url, setUrl] = useState('');
    const [showImage, setShowImage] = useState(false);
    const [imgFailed, setImgFailed] = useState(false);

    const info = useMemo(() => resolveAttachmentMime(file), [file]);
    const blob = useMemo(() => {
        if (file?.blob instanceof Blob) {
            return info.mime && file.blob.type !== info.mime
                ? new Blob([file.blob], { type: info.mime })
                : file.blob;
        }
        if (typeof file?.bytes === 'string') {
            return new Blob([unpack(file.bytes)], { type: info.mime });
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

    return (
        <div className="max-w-full">
            {info.kind === 'image' && (
                <button
                    type="button"
                    aria-label="Open photo"
                    className="message-image mb-1.5 -mx-1 -mt-0.5 block"
                    onClick={() => setShowImage(true)}
                >
                    <img
                        src={url}
                        alt={file.name || 'Shared photo'}
                        className="rounded-[16px] w-full"
                        onError={() => setImgFailed(true)}
                    />
                </button>
            )}
            {info.kind === 'video' && (
                <div className="mb-1.5 -mx-1 -mt-0.5 rounded-[16px] overflow-hidden">
                    <video className="w-full max-h-[280px] object-contain" playsInline controls preload="metadata" src={url} />
                </div>
            )}
            {info.kind === 'audio' && (
                <audio className="max-w-full mb-1" controls src={url} />
            )}
            <button
                type="button"
                className="flex items-center gap-2 py-1 text-xs opacity-85 hover:opacity-100 transition-opacity max-w-full"
                onClick={handleDownload}
                aria-label={`Download ${file.name || 'file'}`}
            >
                <Download size={14} className="flex-shrink-0" />
                <span className="truncate">{file.name || 'Download'}</span>
            </button>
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
            const blob = new Blob([unpack(file.bytes)], { type: info.mime });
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

export default function EncryptedBubble({ message, isOwn = false, children }) {
    const mode = usePrivacy(state => state.mode);
    const unlocked = usePrivacy(state => !!state.identity);
    const { _id, chatId, clientMessageId, inlineEncrypted } = message;
    const senderId = message.senderId?._id || message.senderId;
    const once = message.viewOnce?.enabled;
    const active = !once && inlineEncrypted && (mode === 'ready' || unlocked);
    const waitingForKey = !once && inlineEncrypted && (mode === 'idle' || mode === 'loading');

    const [content, setContent] = useState(() => (
        active ? peekChat(message) : null
    ));

    useEffect(() => {
        if (once || !inlineEncrypted) return;
        if (!active) {
            setContent(null);
            return;
        }
        const cached = peekChat(message);
        if (cached) {
            setContent(cached);
            return;
        }
        const controller = new AbortController();
        readChat({ _id, chatId, clientMessageId, senderId, inlineEncrypted }, controller.signal)
            .then(body => { if (!controller.signal.aborted) setContent(body); })
            .catch(err => {
                if (err?.name === 'AbortError' || controller.signal.aborted) return;
                setContent(false);
            });
        return () => controller.abort();
    }, [active, once, inlineEncrypted, _id, chatId, clientMessageId, senderId]);

    if (once) return mode === 'ready' || unlocked ? <EncryptedOnce message={message} /> :
        waitingForKey ? <span className="msg-decrypt-skeleton" aria-hidden="true" /> :
            <button className="inline-flex items-center gap-1.5 text-xs opacity-80" onClick={() => usePrivacy.getState().open({ tab: 'key' })}>
                <Lock size={13} />View once · Open on original device
            </button>;
    if (!content && waitingForKey) return <span className="msg-decrypt-skeleton" aria-hidden="true" />;
    if (!content && !active) {
        return inlineEncrypted ? (
            <button type="button" className="inline-flex items-center gap-1.5 text-xs opacity-80 py-1 text-left"
                onClick={() => usePrivacy.getState().open({ tab: 'key' })}>
                <Lock size={13} />Sent before this device joined
            </button>
        ) : children;
    }
    if (content === false) {
        return inlineEncrypted ? (
            <button type="button" className="inline-flex items-center gap-1.5 text-xs opacity-80 py-1 text-left"
                onClick={() => usePrivacy.getState().open({ tab: 'key' })}>
                <Lock size={13} />Sent before this device joined
            </button>
        ) : children;
    }
    if (!content) return <span className="msg-decrypt-skeleton" aria-hidden="true" />;
    if (message.type === 'poll') return <EncryptedPoll message={message} content={content} />;
    return <>
        {content.file && <Attachment file={content.file} isOwn={isOwn} />}
        {content.text && <p dir="auto" className="text-[15px] leading-[1.48] whitespace-pre-wrap break-words">{content.text}</p>}
        <small className="inline-flex items-center gap-1 opacity-80"><Lock size={11} />End-to-end encrypted</small>
    </>;
}
