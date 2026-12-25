import useClock from '../../hooks/useClock';
// client/src/components/chat/ChatItem.jsx


import { useEffect, useRef, useState } from 'react';
import useLongPress from '../../hooks/useLongPress';
import ChatActions from './ChatActions';
import usePrivacy from '../../store/usePrivacy';
import { onChatDecrypted, peekChat, readChat } from '../../utils/privateChat';
import { resolveAttachmentMime } from '../../utils/media';
import { formatMessagePreview } from '../../utils/formatters';
import { MapPin, Phone, PhoneMissed, Pin, Archive, Bookmark, Users, Camera, Mic, FileText, Video, BarChart3, Forward, Check, CheckCheck } from 'lucide-react';
import AvatarFallback from '../ui/AvatarFallback';


const MessageTypeIcon = ({ lastMsg }) => {
    if (!lastMsg) return null;
    if (lastMsg.type === 'location') return <MapPin size={13}/>;
    if (lastMsg.viewOnce?.enabled) return <Camera className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.type === 'image' || lastMsg.imageUrl) return <Camera className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.type === 'video' || lastMsg.videoUrl) return <Video className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.type === 'audio') return <Mic className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.type === 'document') return <FileText className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.type === 'poll') return <BarChart3 className="w-3 h-3 flex-shrink-0 opacity-70" />;
    if (lastMsg.forwardedFrom?.senderName) return <Forward className="w-3 h-3 flex-shrink-0 opacity-70" />;
    return null;
};

function summarize({ text, file }, type) {
    if (file) type = file.asDocument ? 'document' : resolveAttachmentMime(file).kind;
    const caption = text?.trim().replace(/\s+/g, ' ');
    const label = { image: 'Photo', video: 'Video', audio: 'Voice message', document: file?.name || 'Document', poll: 'Poll' };
    return { type, text: caption ? formatMessagePreview(caption) : label[type] || 'Message' };
}

// Mounted only for ordinary inline messages. Changing accounts, keys or the
// latest message remounts this row before an older result can be displayed.
function InlinePreview({ message, active }) {
    const target = useRef(null);
    const { _id, chatId, clientMessageId, type, expiresAt } = message;
    const senderId = message.senderId?._id || message.senderId;
    const [preview, setPreview] = useState(() => {
        const body = peekChat(message);
        return body ? summarize(body, type) : null;
    });
    useEffect(() => {
        if (!target.current) return;
        const reference = { _id, chatId, clientMessageId, senderId, type, expiresAt, inlineEncrypted: true };
        const controller = new AbortController();
        const update = body => setPreview(summarize(body, type));
        const unsubscribe = onChatDecrypted(_id, update);
        let observer;
        const load = () => {
            observer?.disconnect();
            readChat(reference, controller.signal, { previewOnly: true }).then(body => {
                if (controller.signal.aborted) return;
                if (body) update(body);
                else setPreview({ text: 'Attachment' });
            }).catch(() => {
                if (controller.signal.aborted) return;
                setPreview({ text: 'Message' });
                window.addEventListener('online', load, { once: true });
            });
        };
        const cached = peekChat(reference);
        if (cached) update(cached);
        else if (!active) {
            // The active thread already decrypts its messages. Only request
            // previews for other rows when they approach the visible list.
            if (typeof IntersectionObserver === 'undefined') load();
            else {
                observer = new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting)) load();
                }, { rootMargin: '120px' });
                observer.observe(target.current);
            }
        }
        const expiry = Date.parse(expiresAt);
        const timer = Number.isFinite(expiry) && expiry - Date.now() <= 2147483647
            ? setTimeout(() => setPreview(null), Math.max(0, expiry - Date.now())) : null;
        return () => {
            clearTimeout(timer);
            controller.abort();
            unsubscribe();
            observer?.disconnect();
            window.removeEventListener('online', load);
        };
    }, [_id, chatId, clientMessageId, senderId, type, expiresAt, active]);
    if (Date.parse(expiresAt) <= Date.now()) return <span>Message expired</span>;
    return <span ref={target} className="flex items-center gap-1 truncate">
        <MessageTypeIcon lastMsg={preview} />
        <span className="truncate" dir="auto">{preview?.text || (active ? 'Message' : '…')}</span>
    </span>;
}

const MessageStatusIcon = ({ msg, isOwn }) => {
    if (!isOwn || !msg || msg.viewOnce?.enabled) return null;
    if (msg.status === 'seen') return <CheckCheck className="w-3 h-3 text-primary-400 flex-shrink-0" />;
    if (msg.status === 'delivered') return <CheckCheck className="w-3 h-3 opacity-40 flex-shrink-0" />;
    return <Check className="w-3 h-3 opacity-40 flex-shrink-0" />;
};

export default function ChatItem({
    chat,
    latestCall,
    displayUser,
    isActive,
    isOnline,
    isTyping,
    unreadCount,
    isPinned,
    folderLabel = '',
    folderColor = '',
    draftText = '',
    currentUserId,
    onClick,
}) {
    const formatTime = useClock();
    const [options,setOptions] = useState(false);
    const clickTimer = useRef();
    const showOptions = () => {
        clearTimeout(clickTimer.current);
        setOptions(true);
    };
    const press = useLongPress(showOptions);
    useEffect(()=>()=>clearTimeout(clickTimer.current),[]);
    const select = event => {
        if (event.detail > 1) return showOptions();
        // Touch and keyboard actions are immediate. Let a mouse double-click finish before opening an unread chat.
        if (event.detail === 1 && event.nativeEvent.pointerType !== 'touch' && matchMedia('(pointer:fine)').matches) {
            clearTimeout(clickTimer.current);
            // Warm, already-read chats can open immediately without changing read receipts.
            if (!unreadCount && !chat.requestedBy && !event.currentTarget.closest('.inbox')?.querySelector('input[type=search]')?.value) {
                onClick();
            } else clickTimer.current = setTimeout(onClick,230);
        } else onClick();
    };
    const lastMsg = chat.lastMessage;
    const previewKey = usePrivacy(state => (state.mode === 'ready' || state.identity) && state.keyId ? state.keyId + ':' + state.historyVersion : null);
    const loadingKey = usePrivacy(state => state.mode === 'idle' || state.mode === 'loading');
    const showCall = latestCall && chat.requestStatus !== 'pending' &&
        (!lastMsg || Date.parse(latestCall.startedAt) > Date.parse(lastMsg.createdAt));
    const CallIcon = latestCall?.result === 'missed' ? PhoneMissed : latestCall?.kind === 'video' ? Video : Phone;
    const requestedById = chat.requestedBy?._id || chat.requestedBy;
    const isIncomingRequest = chat.requestStatus === 'pending' && requestedById === displayUser._id;
    const emptyChatLabel = displayUser.isSavedMessages
        ? 'Your private notes & forwards'
        : displayUser.isGroup
            ? 'Group created'
             : chat.acceptedAt
                ? (chat.acceptedBy?._id || chat.acceptedBy) === displayUser._id ? 'Accepted your request' : 'Request accepted'
                : 'Say hello 👋';
    const isArchived = chat.archivedBy?.includes(currentUserId);
    const hasDraft = !!draftText.trim() && chat.requestStatus !== 'pending';
    const isOwnLastMsg = lastMsg && (
        (lastMsg.senderId?._id || lastMsg.senderId) === currentUserId
    );

    const getPreviewText = () => {
        if (isTyping) return null;
        if (hasDraft) return draftText;
        if (showCall) {
            const direction = latestCall.outgoing ? 'Outgoing' : 'Incoming';
            const outcome = {missed:'Missed', declined:'Declined', unanswered:'Unanswered'}[latestCall.result];
            return (outcome || direction) + (latestCall.kind === 'video' ? ' video call' : ' voice call');
        }
        if (!lastMsg) return emptyChatLabel;
        if (lastMsg.isDeleted) return 'Message deleted';
        if (lastMsg.viewOnce?.enabled) {
            const label = lastMsg.type === 'sealed' ? 'View once' : lastMsg.type === 'video' ? 'View once video' : 'View once photo';
            if (isOwnLastMsg && chat.isGroup) return label;
            const opened = isOwnLastMsg ? lastMsg.viewOnce.views?.length : lastMsg.viewOnce.hasViewed;
            return label + ' · ' + (opened ? (isOwnLastMsg ? 'Opened' : 'Already seen') : 'Unseen');
        }
        if (lastMsg.inlineEncrypted) return loadingKey ? '…' : 'Locked message';
        if (lastMsg.type === 'sealed') return 'Private message';
        if (lastMsg.type === 'poll') return lastMsg.poll?.question || 'New poll';
        if ((lastMsg.type === 'image' || lastMsg.imageUrl) && !lastMsg.text) return 'Photo';
        if (lastMsg.type === 'audio' && !lastMsg.text) return 'Voice message';
        if (lastMsg.type === 'video' && !lastMsg.text) return 'Video';
        if (lastMsg.type === 'document' && !lastMsg.text) return lastMsg.fileName || 'Document';
        if (lastMsg.forwardedFrom?.senderName) return lastMsg.text || `Forwarded from ${lastMsg.forwardedFrom.senderName}`;
        return formatMessagePreview(lastMsg.text) || emptyChatLabel;
    };

    const previewText = getPreviewText();

    return (
        <>
        <button {...press} onClick={select} onDoubleClick={showOptions}
            onContextMenu={event=>{event.preventDefault();showOptions();}}
            onKeyDown={event=>{if(event.key==='ContextMenu' || (event.shiftKey && event.key==='F10')){event.preventDefault();showOptions();}}}
            aria-description="Hold, double-click or press Shift+F10 for chat options" aria-current={isActive ? 'true' : undefined}
            className="chat-row w-full flex items-center gap-3 text-left relative">
            <div className="relative flex-shrink-0">
                <div className="w-12 h-12 rounded-full overflow-hidden">
                    {displayUser.avatar ? (
                        <img src={displayUser.avatar} alt={displayUser.name} className="w-full h-full object-cover" />
                    ) : (
                        <AvatarFallback
                            name={displayUser.name}
                            variant={displayUser.isSavedMessages ? 'saved' : displayUser.isGroup ? 'group' : 'person'}
                            icon={displayUser.isSavedMessages ? <Bookmark className="w-5 h-5" /> : displayUser.isGroup ? <Users className="w-5 h-5" /> : null}
                        />
                    )}
                </div>
                {isOnline && (
                    <div className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2"
                        style={{ borderColor: 'var(--pane)' }}
                    />
                )}
            </div>

            {/* Content */}
            <div className="flex-1 min-w-0">
                {/* Top row: name + timestamp */}
                <div className="flex items-center justify-between gap-2 mb-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className={`text-[15px] font-semibold truncate leading-tight ${
                            unreadCount > 0 ? 'opacity-100' : 'opacity-100'
                        }`}>
                            {displayUser.name}
                        </h3>
                        {isArchived && <Archive className="w-3 h-3 opacity-35 flex-shrink-0" />}
                        {isPinned && <Pin className="w-3 h-3 text-primary-300/70 flex-shrink-0" />}
                    </div>
                    {chat.plansEnabled ? <span className="w-20 shrink-0" /> :
                    <div className="flex items-center gap-1 flex-shrink-0">
                        {!showCall && isOwnLastMsg && <MessageStatusIcon msg={lastMsg} isOwn={true} />}
                        {(showCall || lastMsg) && (
                            <span className={`text-[11px] tabular-nums ${
                                unreadCount > 0 ? 'text-primary-300 font-semibold' : 'muted'
                            }`}>
                                {formatTime(showCall ? latestCall.startedAt : lastMsg.createdAt || chat.updatedAt)}
                            </span>
                        )}
                    </div>}
                </div>

                {/* Bottom row: preview + unread */}
                <div className="flex items-center justify-between gap-2">
                    <div className={`text-[13px] truncate flex items-center gap-1 min-w-0 ${
                        isTyping
                            ? 'text-primary-300'
                            : hasDraft
                                ? 'draft-color'
                                : 'muted'
                    }`}>
                        {isTyping ? (
                            <span className="flex items-center gap-1.5">
                                <span className="flex items-center gap-0.5 mt-0.5">
                                    <span className="typing-dot w-1 h-1 rounded-full bg-primary-400 inline-block" />
                                    <span className="typing-dot w-1 h-1 rounded-full bg-primary-400 inline-block" />
                                    <span className="typing-dot w-1 h-1 rounded-full bg-primary-400 inline-block" />
                                </span>
                                <span>typing</span>
                            </span>
                        ) : hasDraft ? (
                            <span className="flex items-center gap-1 truncate">
                                <span className="font-semibold flex-shrink-0">Draft:</span>
                                <span className="truncate opacity-80">{previewText}</span>
                            </span>
                        ) : chat.requestStatus === 'pending' ? (
                            <span className="request-label">{isIncomingRequest ? 'Message request' : 'Request sent'}</span>
                        ) : !showCall && lastMsg?.inlineEncrypted && !lastMsg.isDeleted && !lastMsg.viewOnce?.enabled && previewKey ? (
                            <InlinePreview key={currentUserId + ':' + previewKey + ':' + lastMsg._id} message={lastMsg} active={isActive} />
                        ) : (
                            <span className="flex items-center gap-1 truncate">
                                {showCall ? <CallIcon size={14} className="shrink-0" aria-hidden="true"
                                    style={{color:latestCall.result === 'missed' ? 'var(--gold)' : 'var(--green)'}}/> :
                                    previewText && <MessageTypeIcon lastMsg={lastMsg} />}
                                <span className="truncate">{previewText}</span>
                            </span>
                        )}
                    </div>

                    {/* Unread badge */}
                    {unreadCount > 0 && (
                        <span
                            className="ml-1 min-w-[20px] h-[20px] px-1.5 rounded-full text-[10px] font-bold text-white flex items-center justify-center flex-shrink-0"
                            style={{ background: 'var(--gradient-primary)' }}
                        >
                            {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                    )}
                </div>

                {/* Folder label */}
                {folderLabel && (
                    <div className="mt-1 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: folderColor || '#7c6dff' }} />
                        <p className="text-[10px] opacity-40 truncate">{folderLabel}</p>
                    </div>
                )}
            </div>
        </button>
        {options && <ChatActions chat={chat} person={displayUser} open={onClick} close={()=>setOptions(false)}/>}
        </>
    );
}
