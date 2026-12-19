import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import toast from 'react-hot-toast';
import {useEffect, useState} from 'react';
import {Lock, Download} from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import {readChat} from '../../utils/privateChat';
import {unpack} from '../../utils/vault';

function Attachment({file}) {
    const [url, setUrl] = useState('');
    const mediaType = typeof file.mime === 'string' ? file.mime.split(';')[0] : '';
    const mime = /^(image\/(png|jpeg|webp|gif)|audio\/(webm|ogg|mp4|mpeg)|video\/(webm|mp4))$/.test(mediaType)
        ? mediaType : 'application/octet-stream';
    useEffect(() => {
        const src = URL.createObjectURL(new Blob([unpack(file.bytes)], {type:mime}));
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [file, mime]);
    if (!url) return null;
    return <div className="max-w-full">
        {mime.startsWith('image/') && <img className="rounded-xl max-h-72" src={url} alt={file.name}/>}
        {mime.startsWith('video/') && <video className="rounded-xl max-h-72" controls src={url}/>}
        {mime.startsWith('audio/') && <audio className="max-w-full" controls src={url}/>}
        <a className="flex items-center gap-2 py-2 text-sm" download={file.name} href={url}>
            <Download size={16}/><span className="truncate">{file.name}</span>
        </a>
    </div>;
}

function EncryptedOnce({message}) {
    const uid = useAuthStore(state => state.user?._id);
    const own = (message.senderId?._id || message.senderId) === uid;
    const [viewer,setViewer] = useState(null);
    const [pending,setPending] = useState(false);
    const [opened,setOpened] = useState(message.viewOnce.hasViewed);
    useEffect(() => () => { if (viewer) URL.revokeObjectURL(viewer.mediaUrl); }, [viewer]);
    const show = async () => {
        setPending(true);
        try {
            const {file,text} = await readChat(message);
            setOpened(true);
            if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/.test(file.mime)) throw Error('Unsupported format');
            const blob = new Blob([unpack(file.bytes)], {type:file.mime});
            setViewer({mediaUrl:URL.createObjectURL(blob), type:file.mime.split('/')[0], caption:text});
        } catch (error) {
            if (error.response?.status === 410) setOpened(true);
            toast.error(error.response?.data?.error || 'Could not open the encrypted attachment.');
        } finally { setPending(false); }
    };
    return <>
        <button className="once-card" disabled={own || pending || opened} onClick={show}>
            <Lock size={16}/>{own ? 'View once · Sent' : opened ? 'Already viewed' : pending ? 'Opening…' : 'View once · 10s'}
        </button>
        {viewer && <ViewOnceMediaViewer {...viewer} onClose={() => setViewer(null)}/>}
    </>;
}

function EncryptedPoll({message, content}) {
    const uid = useAuthStore(state => state.user?._id);
    const vote = useChatStore(state => state.votePoll);
    const options = message.poll.options;
    if (!Array.isArray(content.poll) || options.length !== content.poll.length ||
        options.some((row,i) => row.optionId !== content.poll[i]?.optionId || typeof content.poll[i]?.text !== 'string')) {
        return <small>Poll verification failed</small>;
    }
    return <div className="grid gap-2 min-w-[220px]">
        <b>{content.text}</b>
        {options.map(({optionId,votes},i) =>
            <button className="flex justify-between gap-3 rounded-xl p-3 bg-white/10 aria-pressed:ring-1"
                key={optionId} aria-pressed={votes.some(v => (v._id || v) === uid)}
                onClick={() => vote(message._id,optionId)}>
                <span>{content.poll[i].text}</span><b>{votes.length}</b>
            </button>)}
        <small>Encrypted poll · Votes visible to the group</small>
    </div>;
}

export default function EncryptedBubble({message, children}) {
    const mode = usePrivacy(state => state.mode);
    const unlocked = usePrivacy(state => !!state.identity);
    const [content, setContent] = useState(null);
    const { _id, chatId, clientMessageId, inlineEncrypted } = message;
    const senderId = message.senderId?._id || message.senderId;
    const once = message.viewOnce?.enabled;
    const active = !once && inlineEncrypted && (mode === 'ready' || unlocked);
    useEffect(() => {
        setContent(null);
        if (!active) return;
        const controller = new AbortController();
        readChat({_id, chatId, clientMessageId, senderId}, controller.signal)
            .then(body => { if (!controller.signal.aborted) setContent(body); })
            .catch(() => { if (!controller.signal.aborted) setContent(false); });
        return () => controller.abort();
    }, [active, _id, chatId, clientMessageId, senderId]);
    if (once) return mode === 'ready' || unlocked ? <EncryptedOnce message={message}/> :
        <button onClick={() => usePrivacy.getState().open({tab:'key'})}>Unlock your key</button>;
    if (!active || content === false) return children;
    if (!content) return <small>Decrypting…</small>;
    if (message.type === 'poll') return <EncryptedPoll message={message} content={content}/>;
    return <>
        {content.file && <Attachment file={content.file}/>}
        <p dir="auto" className="text-[15px] whitespace-pre-wrap break-words">{content.text}</p>
        <small className="inline-flex items-center gap-1 opacity-80"><Lock size={11}/>End-to-end encrypted</small>
    </>;
}
