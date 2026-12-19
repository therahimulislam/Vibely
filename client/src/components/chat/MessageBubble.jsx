import EncryptedBubble from './EncryptedBubble';
// client/src/components/chat/MessageBubble.jsx


import { memo, useEffect, useMemo, useState } from 'react';
import {
    CalendarDays, Bookmark, Check, CheckCheck, Download, EyeOff,
    FileText, Forward, Info, Reply, SmilePlus, Star, MoreHorizontal, X, Pin
} from 'lucide-react';
import { Lock } from 'lucide-react';
import usePrivacy from '../../store/usePrivacy';
import useSocket from '../../hooks/useSocket';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useReminderStore from '../../store/useReminderStore';
import useLongPress from '../../hooks/useLongPress';
import { formatTime } from '../../utils/formatters';
import { MessageDetails, ReactionList } from './MessageDetails';
import AvatarFallback from '../ui/AvatarFallback';
import VoicePlayer from './VoicePlayer';
import { fileSize } from '../../utils/conversation';
import ImagePreview from './ImagePreview';
import ViewOnceMediaViewer from './ViewOnceMediaViewer';
import { LocationCard } from './LocationSharing';
import MessageContextSheet from './MessageContextSheet';

const sameId = (l, r) => String(l || '') === String(r || '');
const EDIT_WINDOW_MS = 15 * 60 * 1000;

const getMessageSnippet = (msg) => {
    if (!msg) return 'Message';
    if (msg.isDeleted) return 'Deleted message';
    if (msg.viewOnce?.enabled) return msg.type === 'video' ? 'View once video' : 'View once photo';
    if (msg.type === 'poll') return msg.poll?.question || 'Poll';
    if (msg.type === 'image') return msg.text || 'Photo';
    if (msg.type === 'video') return msg.text || 'Video';
    if (msg.type === 'audio') return 'Voice message';
    if (msg.type === 'document') return msg.fileName || msg.text || 'Document';
    return msg.text || 'Message';
};

const canEditOwnMessage = (message, isOwn) => {
    if (!isOwn || !message || message.type !== 'text' || message.isDeleted) return false;
    const createdAt = new Date(message.createdAt).getTime();
    if (Number.isNaN(createdAt)) return false;
    return Date.now() - createdAt <= EDIT_WINDOW_MS;
};

// Keep quick actions reachable when the message is against the top of the scroll area.
function positionActions(event) {
    const wrapper = event.currentTarget;
    const log = wrapper.closest('.thread-history');
    if (!log) return;
    const top = wrapper.getBoundingClientRect().top - log.getBoundingClientRect().top;
    wrapper.toggleAttribute('data-actions-below', top < 52);
}

export default memo(MessageBubble);

function MessageBubble({ message, canPin, isOwn, otherUser, isGroup, showAvatar, jumpToMessage, onOpenUserProfile, onPlanAction, planActionType }) {
    const formatDateTimeLocal = (d) => {
        const p = (v) => `${v}`.padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    };

    const [showReactions, setShowReactions] = useState(false);
    const [showContextSheet, setShowContextSheet] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editText, setEditText] = useState(message.text);
    const [showImage, setShowImage] = useState(false);
    const [showForwardModal, setShowForwardModal] = useState(false);
    const [showBookmarkModal, setShowBookmarkModal] = useState(false);
    const [showReminderModal, setShowReminderModal] = useState(false);
    const [forwardQuery, setForwardQuery] = useState('');
    const [isForwarding, setIsForwarding] = useState(false);
    const [isCreatingReminder, setIsCreatingReminder] = useState(false);
    const [isOpeningViewOnce, setIsOpeningViewOnce] = useState(false);
    const [newCollectionName, setNewCollectionName] = useState('');
    const [newCollectionColor, setNewCollectionColor] = useState('#7c6dff');
    const [customReminderAt, setCustomReminderAt] = useState(() => formatDateTimeLocal(new Date(Date.now() + 3600000)));
    const [viewOnceViewer, setViewOnceViewer] = useState(null);
    const [showInfoModal, setShowInfoModal] = useState(false);
    const { emitReaction, emitDeleteMessage, emitEditMessage } = useSocket();
    const userId = useAuthStore(state => state.user?._id);
    const {
        votePoll, setReplyingTo, toggleStarMessage, togglePinMessage,
        forwardMessage, ensureSavedMessagesChat, fetchBookmarkCollections,
        createBookmarkCollection, toggleMessageInBookmarkCollection,
        openViewOnceMessage,
    } = useChatStore.getState();
    const chats = useChatStore(state => showForwardModal ? state.chats : null);
    const bookmarkCollections = useChatStore(state => showBookmarkModal ? state.bookmarkCollections : null);
    const isLoadingBookmarkCollections = useChatStore(state => showBookmarkModal && state.isLoadingBookmarkCollections);
    const createReminder = useReminderStore(state => state.createReminder);
    const [selection, setSelection] = useState('');
    const showActions = () => {
        const text = window.getSelection()?.toString().trim();
        setSelection(text && message.text?.includes(text) ? text : '');
        setShowContextSheet(true);
    };
    const longPressHandlers = useLongPress(showActions, 480, () => setReplyingTo(message));
    const bookmarkColorOptions = ['#7c6dff', '#10b981', '#f97316', '#06b6d4', '#ec4899'];

    const sender = message.senderId || {};
    const pollOptions = message.poll?.options || [];
    const totalVotes = pollOptions.reduce((s, o) => s + (o.votes?.length || 0), 0);
    const selectedOptionId = pollOptions.find(o => o.votes?.some(v => sameId(v?._id || v, userId)))?.optionId;
    const isStarred = (message.starredBy || []).some(e => sameId(e?._id || e, userId));
    const isPinnedMessage = !!message.isPinned;
    const isViewOnceMedia = !!message.viewOnce?.enabled && ['image', 'video'].includes(message.type);
    const planAction = onPlanAction && message.type !== 'sealed' && !message.viewOnce?.enabled && !message.expiresAt && /^[a-f0-9]{24}$/i.test(message._id)
        ? tab => onPlanAction(tab, {source: {id:message._id, selected:selection, poll:message.type === 'poll' ? message.poll : null}}) : null;
    const hasViewedViewOnce = !!message.viewOnce?.hasViewed || (message.viewOnce?.views || []).some(e => sameId(e?.userId?._id || e?.userId, userId));
    const viewOnceLabel = message.type === 'video' ? 'View once video' : 'View once photo';
    const canEditMessage = canEditOwnMessage(message, isOwn);

    useEffect(() => {
        if (!showBookmarkModal) return;
        fetchBookmarkCollections().catch(() => {});
    }, [showBookmarkModal, fetchBookmarkCollections]);

    useEffect(() => {
        setEditText(message.text || '');
        if (!canEditMessage) {
            setIsEditing(false);
        }
    }, [message.text, canEditMessage]);

    const forwardTargets = useMemo(() => {
        const q = forwardQuery.trim().toLowerCase();
        return (chats || []).map(chat => {
            if (!chat || chat.requestStatus !== 'accepted' || sameId(chat._id, message.chatId)) return null;
            if (chat.isSavedMessages) return { chatId: chat._id, name: 'Saved Messages', subtitle: 'Personal cloud', avatar: '', isGroup: false, isSavedMessages: true };
            if (chat.isGroup) return { chatId: chat._id, name: chat.groupName || 'Group Chat', subtitle: `${(chat.participants || []).filter(Boolean).length} members`, avatar: chat.groupAvatar, isGroup: true };
            const p = (chat.participants || []).filter(Boolean).find(e => !sameId(e._id, userId));
            if (!p) return null;
            return { chatId: chat._id, name: p.name || 'User', subtitle: p.username ? `@${p.username}` : 'Direct', avatar: p.avatar, isGroup: false };
        }).filter(Boolean).filter(t => !q || t.name.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q));
    }, [chats, forwardQuery, message.chatId, userId]);

    if (message.isDeleted) {
        return (
            <div className={`flex mb-3 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                <p className="text-xs italic opacity-35 px-4 py-1.5 rounded-full border border-white/8 bg-white/4">
                    This message was deleted
                </p>
            </div>
        );
    }

    const handleReaction = (emoji) => { emitReaction(message._id, emoji, otherUser?._id); setShowReactions(false); };
    const handleDelete = (type = 'me') => emitDeleteMessage(message._id, message.chatId, otherUser?._id, type);
    const handleEdit = () => {
        if (!canEditMessage) {
            setIsEditing(false);
            return;
        }
        if (editText.trim() && editText !== message.text) emitEditMessage(message._id, editText, otherUser?._id);
        setIsEditing(false);
    };
    const handleForward = async (chatId) => {
        if (isForwarding) return;
        setIsForwarding(true);
        try { await forwardMessage(message._id, chatId); setShowForwardModal(false); setForwardQuery(''); } finally { setIsForwarding(false); }
    };
    const handleSaveToSaved = async () => {
        if (isForwarding) return;
        setIsForwarding(true);
        try { const c = await ensureSavedMessagesChat(); await forwardMessage(message._id, c._id); } finally { setIsForwarding(false); }
    };
    const handleCreateReminderAt = async (remindAt) => {
        setIsCreatingReminder(true);
        try { await createReminder({ messageId: message._id, remindAt }); setShowReminderModal(false); } finally { setIsCreatingReminder(false); }
    };
    const handleCreateCollection = async () => {
        const name = newCollectionName.trim();
        if (!name) return;
        const col = await createBookmarkCollection({ name, color: newCollectionColor });
        setNewCollectionName('');
        await toggleMessageInBookmarkCollection(col._id, message._id);
    };
    const isBookmarkedIn = (col) => (col?.items || []).some(i => sameId(i.messageId?._id || i.messageId, message._id));
    const handleOpenViewOnce = async () => {
        if (isOwn || hasViewedViewOnce || isOpeningViewOnce) return;
        setIsOpeningViewOnce(true);
        try {
            const d = await openViewOnceMessage(message._id);
            setViewOnceViewer({ mediaUrl: d.mediaUrl, type: d.type, durationSeconds: d.durationSeconds });
        } catch {
            // The store reports expired and already-opened messages.
        } finally { setIsOpeningViewOnce(false); }
    };
    const handleOpenInfo = () => setShowInfoModal(true);
    const selectedReaction=message.reactions?.find(row=>sameId(row.userId?._id || row.userId,userId))?.emoji;
    const pin=canPin && !isViewOnceMedia ? ()=>togglePinMessage(message._id).catch(()=>{}) : null;

    const StatusIcon = () => {
        if (!isOwn) return null;
        if (message.status === 'seen') return <CheckCheck aria-label="Seen" className="w-4 h-4 text-[#a4ffda]" />;
        if (message.status === 'delivered') return <CheckCheck aria-label="Delivered" className="w-4 h-4 opacity-75" />;
        return <Check aria-label="Sent" className="w-4 h-4 opacity-75" />;
    };

    return (
        <>
            <div className={`flex mb-3 ${isOwn ? 'justify-end' : 'justify-start'} group`}>
                {/* Received avatar — clickable → open profile */}
                {isGroup && !isOwn && showAvatar && (
                    <button
                        type="button"
                        className="w-7 h-7 rounded-full overflow-hidden mr-2 mt-auto flex-shrink-0 ring-1 ring-white/10 hover:ring-primary-400/40 transition-all"
                        title={sender.name}
                        onClick={() => onOpenUserProfile?.(sender)}
                    >
                        {sender.avatar
                            ? <img src={sender.avatar} alt={sender.name} className="w-full h-full object-cover" />
                            : <AvatarFallback name={sender.name} className="text-[11px]" />}
                    </button>
                )}
                {isGroup && !isOwn && !showAvatar && <div className="w-7 mr-2 flex-shrink-0" />}

                {/* Long-press wrapper */}
                <div
                    className={`message-touch max-w-[82%] sm:max-w-[72%] lg:max-w-[65%] relative min-w-0 flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                    {...longPressHandlers}
                    onPointerEnter={positionActions}
                    onFocusCapture={positionActions}
                    onContextMenu={e => {
                        if (e.target.closest('input, audio, video, a, textarea')) return;
                        e.preventDefault();
                        showActions();
                    }}
                >

                    <span aria-hidden="true" className="swipe-cue"><Reply size={17} /></span>
                    <div className={`hover-tools ${isOwn ? 'right-0' : 'left-0'}`}>
                        <div className="msg-action-pill" role="group" aria-label="Message actions">
                            <ActionBtn icon={<SmilePlus size={16}/>} title="React" onClick={()=>setShowReactions(true)}/>
                            <ActionBtn icon={<Reply size={16}/>} title="Reply" onClick={()=>setReplyingTo(message)}/>
                            {pin && <ActionBtn icon={<Pin size={16}/>} title={isPinnedMessage?'Unpin':'Pin'} onClick={pin}/>}
                            <ActionBtn icon={<Info size={16}/>} title="Info" onClick={handleOpenInfo}/>
                            {planAction && <ActionBtn icon={<CalendarDays size={16}/>} title="Planning actions" onClick={showActions}/>}
                            <ActionBtn icon={<MoreHorizontal size={16}/>} title="Message options" onClick={showActions}/>
                        </div>
                    </div>

                    {/* Sender name (group) */}
                    {isGroup && !isOwn && showAvatar && sender.name && (
                        <p className="text-xs font-semibold muted ml-1 mb-1">{sender.name}</p>
                    )}

                    {/* Bubble */}
                    <div className={`${isOwn ? 'bubble-sent' : 'bubble-received'} ${message.type === 'text' && !isEditing ? 'text-bubble' : ''} px-3.5 py-2.5`}>

                        {isPinnedMessage && <div className="pin-mark"><Pin size={13}/>Pinned</div>}

                        {message.forwardedFrom?.senderName && (
                            <div className="flex items-center gap-1.5 mb-2 pb-2 border-b border-white/10">
                                <Forward className="w-3 h-3 opacity-50" />
                                <span className="text-[10px] font-semibold uppercase tracking-widest opacity-50">
                                    Forwarded from {message.forwardedFrom.senderName}
                                </span>
                            </div>
                        )}

                        {/* Reply preview */}
                        {message.replyTo && (
                            <button type="button" onClick={() => jumpToMessage?.(message.replyTo)} disabled={message.replyTo.isDeleted}
                                className="mb-2 text-left max-w-full rounded-[14px] overflow-hidden" style={{
                                background: isOwn ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.08)',
                                borderLeft: '3px solid rgba(8,105,84,0.7)',
                            }}>
                                <div className="px-3 py-2">
                                    <p className="text-[11px] font-bold text-primary-300 mb-0.5">
                                        {message.replyTo.senderId?.name || 'Original message'}
                                    </p>
                                    <p className="text-xs opacity-60 truncate">{getMessageSnippet(message.replyTo)}</p>
                                </div>
                            </button>
                        )}

                        {/* Document */}
                        {(message.type === 'document' || (!message.type && message.fileUrl && !message.imageUrl && !message.videoUrl)) && (
                            <div className="flex items-center gap-3 mb-1.5 rounded-[16px] overflow-hidden p-3"
                                style={{ background: isOwn ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.08)' }}>
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                                    style={{ background: 'rgba(8,105,84,0.25)' }}>
                                    <FileText className="w-5 h-5 text-primary-200" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold truncate">{message.fileName || 'Document'}</p>
                                    <p className="text-[11px] opacity-50 mt-0.5">
                                        {message.fileSize ? `${fileSize(message.fileSize)}` : 'File'}
                                    </p>
                                </div>
                                <a href={message.fileUrl} aria-label="Download file" download target="_blank" rel="noopener noreferrer"
                                    className="p-2 rounded-xl hover:bg-white/10 transition-colors flex-shrink-0">
                                    <Download className="w-4 h-4 opacity-60" />
                                </a>
                            </div>
                        )}

                        {/* View-once media */}
                        {isViewOnceMedia && (
                            <button type="button" onClick={handleOpenViewOnce}
                                disabled={isOwn || hasViewedViewOnce || isOpeningViewOnce}
                                className="once-card">
                                <EyeOff/>
                                <span><b>{viewOnceLabel}</b>
                                    <small>{isOwn
                                        ? (message.viewOnce?.views || []).length > 0 ? 'Opened' : 'Once per recipient · '+(message.viewOnce.durationSeconds||10)+'s'
                                        : hasViewedViewOnce ? 'Already viewed' : isOpeningViewOnce ? 'Opening…' : 'Tap to open · '+(message.viewOnce.durationSeconds||10)+'s'}</small>
                                </span>
                            </button>
                        )}

                        {/* Image */}
                        {(message.type === 'image' || message.imageUrl) && !isViewOnceMedia && (
                            <button aria-label="Open photo" className="message-image mb-1.5 -mx-1 -mt-0.5" onClick={() => setShowImage(true)}>
                                <img src={message.fileUrl || message.imageUrl} alt="Shared" className="rounded-[16px] w-full" loading="lazy" />
                            </button>
                        )}

                        {/* Video */}
                        {(message.type === 'video' || message.videoUrl) && !isViewOnceMedia && (
                            <div className="mb-1.5 -mx-1 -mt-0.5 rounded-[16px] overflow-hidden">
                                <video src={message.fileUrl || message.videoUrl} className="w-full max-h-[280px] object-contain" playsInline controls preload="metadata" />
                            </div>
                        )}

                        {message.type === 'audio' && <VoicePlayer src={message.fileUrl} id={message._id} voice={message.voice} />}

                        {/* Poll */}
                        {message.type === 'poll' && !message.inlineEncrypted && message.poll?.question && (
                            <div className="mb-1.5 min-w-[220px] sm:min-w-[260px]">
                                <p className="text-sm font-bold mb-3 leading-snug">{message.poll.question}</p>
                                <div className="space-y-1.5">
                                    {pollOptions.map(option => {
                                        const votes = option.votes?.length || 0;
                                        const pct = totalVotes ? Math.round((votes / totalVotes) * 100) : 0;
                                        const selected = selectedOptionId === option.optionId;
                                        return (
                                            <button key={option.optionId} onClick={() => votePoll(message._id, option.optionId)}
                                                className={`w-full text-left relative overflow-hidden rounded-[14px] border px-3 py-2.5 transition-all ${selected ? 'border-primary-400/55' : 'border-white/10 hover:bg-white/5'}`}
                                                style={selected ? { background: 'rgba(8,105,84,0.12)' } : undefined}
                                            >
                                                <div className="absolute inset-y-0 left-0 rounded-[14px] opacity-50 transition-all duration-500"
                                                    style={{ width: `${pct}%`, background: selected ? 'var(--gradient-primary)' : 'rgba(255,255,255,0.06)' }} />
                                                <div className="relative flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2">
                                                        {selected && <Check className="w-3.5 h-3.5 text-primary-300 flex-shrink-0" />}
                                                        <span className="text-sm font-medium">{option.text}</span>
                                                    </div>
                                                    <span className="text-[11px] opacity-55 flex-shrink-0">{pct}%</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] opacity-40 mt-2">{totalVotes} vote{totalVotes !== 1 ? 's' : ''}</p>
                            </div>
                        )}

                        {message.type === 'location' && <LocationCard message={message} isOwn={isOwn}/>}
                        {(message.type === 'sealed' || message.inlineEncrypted) && <EncryptedBubble key={message._id} message={message}>
                            <button className="flex items-center gap-3 py-2 text-left" aria-label="Open encrypted message"
                                onClick={()=>usePrivacy.getState().open({tab:'letter',chatId:message.chatId,message})}>
                                <Lock size={19}/><span><b className="block text-sm">Encrypted message</b>
                                    <span className="text-xs opacity-80">Open privately</span></span>
                            </button></EncryptedBubble>}
                        {/* Text / editing */}
                        {isEditing ? (
                            <div className="flex items-center gap-2 mt-1">
                                <input value={editText} onChange={e => setEditText(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleEdit()}
                                    className="flex-1 rounded-xl px-3 py-1.5 text-sm outline-none border border-primary-400/30"
                                    style={{ background: 'rgba(255,255,255,0.08)' }}
                                    autoFocus
                                />
                                <button onClick={handleEdit} className="text-xs font-semibold text-primary-300 hover:text-primary-200">Save</button>
                                <button onClick={() => setIsEditing(false)}><X className="w-3.5 h-3.5 opacity-50" /></button>
                            </div>
                        ) : (
                            message.type !== 'location' && message.text && (
                                <p className="text-[15px] leading-[1.48] whitespace-pre-wrap" dir="auto">
                                    {message.text.split(/(https?:\/\/[^\s<>]+|(?<!\S)@[a-z0-9._]+)/ig).map((part, i) =>
                                        /^https?:\/\//i.test(part) ? <a key={i} href={part} className="underline" target="_blank" rel="noreferrer">{part}</a> :
                                        isGroup && part.startsWith('@') ? <strong className="mention" key={i}>{part}</strong> : part)}
                                </p>
                            )
                        )}

                        {/* Timestamp row */}
                        <button type="button" title="Message details" onClick={handleOpenInfo}
                            className="bubble-time flex items-center gap-1 mt-1 justify-end">
                            {isStarred && <Star className="w-3 h-3 text-amber-300 fill-current" />}
                            {isPinnedMessage && <Pin className="w-3 h-3 text-primary-200/70" />}
                            {message.isEdited && <span className="text-[10px] italic opacity-35">edited</span>}
                            <span className={`text-[11px] ${isOwn ? 'opacity-80' : 'muted'} tabular-nums`}>
                                {formatTime(message.createdAt)}
                            </span>
                            <StatusIcon />
                        </button>
                    </div>

                    {/* Reactions row */}
                    {message.reactions?.length > 0 && (
                        <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                            <ReactionList reactions={message.reactions} react={handleReaction} />
                        </div>
                    )}
                </div>
            </div>

            {/* ── Modals ── */}
            {showForwardModal && (
                <PremiumModal title="Forward message" subtitle="Choose a chat to forward to." onClose={() => setShowForwardModal(false)}>
                    <input type="text" value={forwardQuery} onChange={e => setForwardQuery(e.target.value)}
                        placeholder="Search chats…" className="input-glass py-2.5 text-sm mb-3" autoFocus />
                    <div className="max-h-72 overflow-y-auto space-y-2">
                        {forwardTargets.map(t => (
                            <button key={t.chatId} onClick={() => handleForward(t.chatId)} disabled={isForwarding}
                                className="w-full flex items-center gap-3 rounded-[18px] border border-white/8 bg-white/4 px-3 py-3 text-left hover:bg-white/7 transition-colors disabled:opacity-50">
                                <div className="w-10 h-10 rounded-full overflow-hidden ring-1 ring-white/10 flex-shrink-0">
                                    {t.avatar ? <img src={t.avatar} alt={t.name} className="w-full h-full object-cover" />
                                        : <AvatarFallback name={t.name} variant={t.isGroup ? 'group' : 'person'} className="text-sm" />}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold truncate">{t.name}</p>
                                    <p className="text-xs opacity-42 truncate">{t.subtitle}</p>
                                </div>
                                <Forward className="w-4 h-4 opacity-35 flex-shrink-0" />
                            </button>
                        ))}
                        {forwardTargets.length === 0 && <EmptyState text="No other chats to forward to." />}
                    </div>
                </PremiumModal>
            )}

            {showBookmarkModal && (
                <PremiumModal title="Bookmark collections" subtitle="Organise messages or save a quick copy." onClose={() => setShowBookmarkModal(false)}>
                    {message.type !== 'location' && <button onClick={async () => { await handleSaveToSaved(); setShowBookmarkModal(false); }}
                        className="w-full mb-3 rounded-[18px] border border-white/8 bg-white/4 px-4 py-3 text-left hover:bg-white/7 transition-colors">
                        <p className="text-sm font-semibold">Quick save to Saved Messages</p>
                        <p className="text-xs opacity-42 mt-0.5">Keep a personal copy in your private cloud.</p>
                    </button>}
                    <div className="rounded-[18px] border border-white/8 bg-white/4 p-3 mb-3">
                        <p className="text-[10px] uppercase tracking-widest opacity-38 mb-2">New collection</p>
                        <input type="text" value={newCollectionName} onChange={e => setNewCollectionName(e.target.value)}
                            placeholder="Name your collection…" className="input-glass py-2 text-sm mb-3" />
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                {bookmarkColorOptions.map(c => (
                                    <button key={c} onClick={() => setNewCollectionColor(c)}
                                        className={`w-6 h-6 rounded-full border-2 transition-transform ${newCollectionColor === c ? 'scale-110 border-white/70' : 'border-transparent'}`}
                                        style={{ backgroundColor: c }} />
                                ))}
                            </div>
                            <button onClick={handleCreateCollection} disabled={!newCollectionName.trim()} className="btn-primary px-3 py-1.5 text-sm disabled:opacity-40">Create</button>
                        </div>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-2">
                        {isLoadingBookmarkCollections ? (
                            <div className="flex justify-center py-8"><div className="w-5 h-5 border-2 border-primary-400/30 border-t-primary-400 rounded-full animate-spin" /></div>
                        ) : bookmarkCollections.length > 0 ? bookmarkCollections.map(col => {
                            const saved = isBookmarkedIn(col);
                            return (
                                <button key={col._id} onClick={() => toggleMessageInBookmarkCollection(col._id, message._id)}
                                    className={`w-full flex items-center justify-between gap-3 rounded-[18px] border px-3 py-3 text-left transition-colors ${saved ? 'border-primary-400/25 bg-primary-500/8' : 'border-white/8 bg-white/4 hover:bg-white/7'}`}>
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: col.color || '#7c6dff' }} />
                                        <p className="text-sm font-semibold truncate">{col.name}</p>
                                    </div>
                                    {saved ? <Check className="w-4 h-4 text-primary-300 flex-shrink-0" /> : <Bookmark className="w-4 h-4 opacity-32 flex-shrink-0" />}
                                </button>
                            );
                        }) : <EmptyState text="Create a collection to start organising." />}
                    </div>
                </PremiumModal>
            )}

            {showReminderModal && (
                <PremiumModal title="Remind me later" subtitle="Bring this message back exactly when you need it." onClose={() => setShowReminderModal(false)}>
                    <div className="space-y-2 mb-3">
                        {[
                            { label: 'In 1 hour', date: new Date(Date.now() + 3600000) },
                            { label: 'Tonight at 8 pm', date: (() => { const d = new Date(); d.setHours(20,0,0,0); if (d <= Date.now()) d.setDate(d.getDate()+1); return d; })() },
                            { label: 'Tomorrow morning', date: (() => { const d = new Date(); d.setDate(d.getDate()+1); d.setHours(9,0,0,0); return d; })() },
                            { label: 'Next week', date: (() => { const d = new Date(); d.setDate(d.getDate()+7); d.setHours(9,0,0,0); return d; })() },
                        ].map(p => (
                            <button key={p.label} onClick={() => handleCreateReminderAt(p.date.toISOString())} disabled={isCreatingReminder}
                                className="w-full rounded-[18px] border border-white/8 bg-white/4 px-4 py-3 text-left hover:bg-white/7 transition-colors disabled:opacity-50">
                                <p className="text-sm font-semibold">{p.label}</p>
                                <p className="text-xs opacity-42 mt-0.5">{p.date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
                            </button>
                        ))}
                    </div>
                    <div className="rounded-[18px] border border-white/8 bg-white/4 p-3">
                        <label className="text-[10px] uppercase tracking-widest opacity-38 block mb-2">Custom time</label>
                        <input type="datetime-local" value={customReminderAt} min={formatDateTimeLocal(new Date(Date.now() + 60000))}
                            onChange={e => setCustomReminderAt(e.target.value)} className="input-glass py-2.5 text-sm mb-3" />
                        <button onClick={() => handleCreateReminderAt(new Date(customReminderAt).toISOString())}
                            disabled={isCreatingReminder || !customReminderAt}
                            className="btn-primary w-full py-2.5 text-sm disabled:opacity-40">
                            Set reminder
                        </button>
                    </div>
                </PremiumModal>
            )}

            {showImage && <ImagePreview imageUrl={message.fileUrl || message.imageUrl} onClose={() => setShowImage(false)} />}
            {viewOnceViewer && (
                <ViewOnceMediaViewer mediaUrl={viewOnceViewer.mediaUrl} type={viewOnceViewer.type}
                    durationSeconds={viewOnceViewer.durationSeconds} onClose={() => setViewOnceViewer(null)} />
            )}
            {showInfoModal && <MessageDetails message={message} own={isOwn} summary={getMessageSnippet(message)}
                close={()=>setShowInfoModal(false)}/>}
            {(showContextSheet || showReactions) && (
                <MessageContextSheet
                    summary={getMessageSnippet(message)}
                    reactionsOnly={showReactions}
                    selected={selectedReaction}
                    message={message}
                    isOwn={isOwn}
                    isStarred={isStarred}
                    isPinned={isPinnedMessage}
                    onClose={()=>{setShowContextSheet(false);setShowReactions(false);}}
                    onPlan={planAction && planActionType === 'create' ? () => planAction('create') : null}
                    onEditPlan={planAction && planActionType === 'edit' ? () => planAction('edit') : null}
                    onDecision={planAction ? () => planAction('decide') : null}
                    onReact={handleReaction}
                    onReply={() => setReplyingTo(message)}
                    onStar={() => toggleStarMessage(message._id)}
                    onForward={message.type !== 'location' && (() => setShowForwardModal(true))}
                    onPin={pin}
                    onBookmark={() => setShowBookmarkModal(true)}
                    onRemind={() => setShowReminderModal(true)}
                    onInfo={handleOpenInfo}
                    canEdit={canEditMessage}
                    onEdit={() => { setIsEditing(true); setEditText(message.text); setShowContextSheet(false); }}
                    onDeleteMe={() => handleDelete('me')}
                    onDeleteAll={() => handleDelete('everyone')}
                />
            )}
        </>
    );
}

// ── Sub-components ─────────────────────────────────
function ActionBtn({ icon, title, onClick }) {
    return <button onClick={onClick} title={title} aria-label={title}>{icon}</button>;
}

function PremiumModal({ title, subtitle, onClose, children }) {
    return (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4" onClick={onClose}>
            <div className="absolute inset-0 bg-black/55 backdrop-blur-lg" />
            <div className="relative w-full max-w-md glass-panel rounded-[28px] border border-white/10 p-5 animate-slide-up shadow-[0_32px_80px_rgba(0,0,0,0.4)]"
                onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                        <h3 className="font-bold text-base">{title}</h3>
                        <p className="text-xs opacity-42 mt-0.5">{subtitle}</p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-xl hover:bg-white/8 flex-shrink-0">
                        <X className="w-4 h-4 opacity-55" />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}

function EmptyState({ text }) {
    return (
        <div className="rounded-[18px] border border-dashed border-white/10 bg-white/3 px-4 py-5 text-center text-sm opacity-45">
            {text}
        </div>
    );
}
