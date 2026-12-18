// client/src/components/chat/MessageArea.jsx
// Main chat message area with header, messages, and input

import { Fragment, useEffect, useRef, useCallback, useState, useLayoutEffect } from 'react';
import usePlanning from '../plans/usePlanning';
import PlanCard, { PlanStrip } from '../plans/PlanCard';
import { PlanningPanel } from '../plans/Planning';
import { CalendarDays, ArrowLeft, Phone, Video, MoreVertical, Pin, Trash2, Search, Users, UserPlus, Check, X as CloseIcon, UserRoundMinus, Archive, ArchiveRestore, Bookmark, Clock3, Shield } from 'lucide-react';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import useStatusStore from '../../store/useStatusStore';
import { getSocket } from '../../hooks/useSocket';
import useOutbox from '../../store/useOutbox';
import ContactSafety from './ContactSafety';
import ConversationSearch from './ConversationSearch';
import CallSetup from '../call/CallSetup';
import useCallStore from '../../store/useCallStore';
import MessageBubble from './MessageBubble';
import MessageInput from './MessageInput';
import TypingIndicator from './TypingIndicator';
import AvatarFallback from '../ui/AvatarFallback';
import { getDisplayName } from '../../utils/userDisplay';

export default function MessageArea({ onBack, onProfileClick }) {
    const {
        activeChat,
        messages,
        isLoadingMessages,
        hasMoreMessages,
        loadMoreMessages,
        typingUsers,
        onlineUsers,
        markAsSeen,
        togglePin,
        toggleArchiveChat,
        deleteChat,
        respondToRequest,
        pinnedMessages,
    } = useChatStore();
    const { user, removeContact } = useAuthStore();
    const { fetchStatuses } = useStatusStore();
    const planning = usePlanning(activeChat);
    const plan = planning.board?.plan;
    const connected = useOutbox(state => state.connected);
    const [safetyAction, setSafetyAction] = useState(null);
    const [callSetup, setCallSetup] = useState(null);
    const callBusy = useCallStore(state => state.isInCall || state.isCalling || state.isReceivingCall);
    const messagesContainerRef = useRef(null);
    const messageRefs = useRef({});
    const messageInputWrapperRef = useRef(null);
    const previousChatIdRef = useRef(null);
    const previousMessagesLengthRef = useRef(0);
    const previousScrollHeightRef = useRef(0);
    const loadingOlderRef = useRef(false);
    const shouldStickToBottomRef = useRef(true);
    const [showMenu, setShowMenu] = useState(false);
    const [showSearch, setShowSearch] = useState(false);
    const [contextId, setContextId] = useState(null);
    const highlightTimer = useRef(null);
    const lastRow = useRef(null);
    const [highlightedMessageId, setHighlightedMessageId] = useState(null);
    const [showScrollFab, setShowScrollFab] = useState(false);

    // Defensive check
    if (!user || !activeChat) return null;

    // Filter out null participants (e.g. deleted users)
    const participants = (activeChat?.participants || []).filter(p => p);
    const otherUser = participants.find((p) => p._id !== user._id);
    const direct = !activeChat.isGroup && !activeChat.isSavedMessages && !!otherUser;
    const blocked = direct && user.blockedUsers?.includes(otherUser._id);
    const otherUserDisplayName = getDisplayName(otherUser, user);
    const isSavedMessagesChat = !!activeChat?.isSavedMessages;

    const chatInfo = isSavedMessagesChat ? {
        name: 'Saved Messages',
        avatar: '',
        isGroup: false,
        isSavedMessages: true,
        onlineStatus: 'Personal cloud',
        _id: user._id,
    } : activeChat?.isGroup ? {
        name: activeChat.groupName || 'Group Chat',
        avatar: activeChat.groupAvatar,
        isGroup: true,
        isSavedMessages: false,
        onlineStatus: `${participants.length} members`
    } : {
        name: otherUserDisplayName,
        avatar: otherUser?.avatar,
        isGroup: false,
        isSavedMessages: false,
        onlineStatus: ((onlineUsers instanceof Set && onlineUsers.has(otherUser?._id)) || otherUser?.isOnline) ? 'Online' : otherUser?.username ? '@' + otherUser.username : 'Direct message',
        _id: otherUser?._id
    };

    const isOnline = !chatInfo.isGroup && !isSavedMessagesChat && ((onlineUsers instanceof Set ? onlineUsers.has(otherUser?._id) : false) || !!otherUser?.isOnline);
    const isTyping = typingUsers?.[activeChat?._id];
    const isPinned = activeChat?.pinnedBy?.includes(user._id);
    const isArchived = activeChat?.archivedBy?.includes(user._id);
    const isPendingRequest = !activeChat?.isGroup && !isSavedMessagesChat && activeChat?.requestStatus === 'pending';
    const isRequester = activeChat?.requestedBy?._id === user._id || activeChat?.requestedBy === user._id;
    const groupOwnerId = activeChat?.groupOwner?._id || activeChat?.groupOwner || activeChat?.groupAdmin?._id || activeChat?.groupAdmin || null;
    const groupAdminIds = Array.from(new Set([
        ...((activeChat?.groupAdmins || []).map((entry) => `${entry?._id || entry || ''}`).filter(Boolean)),
        ...(groupOwnerId ? [`${groupOwnerId}`] : []),
    ]));
    const isCurrentUserGroupAdmin = !!activeChat?.isGroup && groupAdminIds.some((adminId) => `${adminId}` === `${user._id}`);
    const groupSettings = activeChat?.groupSettings || {};
    const disappearingMessages = activeChat?.disappearingMessages || {};
    const formatDisappearingLabel = (hours) => {
        if (!hours) return 'Disappearing off';
        if (hours === 24) return '24h disappear';
        if (hours === 168) return '7d disappear';
        if (hours === 2160) return '90d disappear';
        return `${hours}h disappear`;
    };
    const formatSlowModeLabel = (seconds) => {
        if (!seconds) return '';
        if (seconds < 60) return `${seconds}s slow mode`;
        if (seconds % 3600 === 0) return `${seconds / 3600}h slow mode`;
        if (seconds % 60 === 0) return `${seconds / 60}m slow mode`;
        return `${seconds}s slow mode`;
    };
    const openChatDetails = () => onProfileClick?.(
        isSavedMessagesChat
            ? { mode: 'self' }
            : chatInfo.isGroup
            ? { mode: 'group', chat: activeChat }
            : { mode: 'user', user: otherUser, chat: activeChat }
    );
    const groupPolicyBadges = [];
    if (chatInfo.isGroup && disappearingMessages?.enabled) {
        groupPolicyBadges.push({
            key: 'disappearing',
            icon: Clock3,
            label: formatDisappearingLabel(disappearingMessages.durationHours),
            tone: 'primary',
        });
    }
    if (chatInfo.isGroup && groupSettings?.slowModeSeconds > 0) {
        groupPolicyBadges.push({
            key: 'slow-mode',
            icon: Clock3,
            label: formatSlowModeLabel(groupSettings.slowModeSeconds),
            tone: 'neutral',
        });
    }
    if (chatInfo.isGroup && groupSettings?.adminOnlyMessages) {
        groupPolicyBadges.push({
            key: 'admin-posting',
            icon: Shield,
            label: 'Admins post only',
            tone: 'warning',
        });
    }
    if (chatInfo.isGroup && groupSettings?.joinApprovalEnabled) {
        groupPolicyBadges.push({
            key: 'join-approval',
            icon: Users,
            label: 'Join approval on',
            tone: 'neutral',
        });
    }

    const getPinnedPreview = (message) => {
        if (!message) return 'Pinned message';
        if (message.isDeleted) return 'Deleted message';
        if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
        if (message.type === 'poll') return message.poll?.question || 'Pinned poll';
        if (message.type === 'image') return message.text || 'Pinned photo';
        if (message.type === 'video') return message.text || 'Pinned video';
        if (message.type === 'audio') return 'Pinned voice message';
        if (message.type === 'document') return message.fileName || 'Pinned document';
        return message.text || 'Pinned message';
    };

    const closeSearch = useCallback(() => { setShowSearch(false); setContextId(null); }, []);
    useEffect(() => {
        if (!callBusy) return;
        setCallSetup(null);
        closeSearch();
    }, [callBusy, closeSearch]);
    const jumpToMessage = useCallback(message => {
        const id = message?._id;
        if (!id) return;
        const target = messageRefs.current[id];
        if (!target) {
            setContextId(id);
            setShowSearch(true);
            return;
        }
        closeSearch();
        setHighlightedMessageId(id);
        requestAnimationFrame(() => {
            target.scrollIntoView({
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                block: 'center',
            });
        });
        clearTimeout(highlightTimer.current);
        highlightTimer.current = setTimeout(() => setHighlightedMessageId(null), 2200);
    }, [closeSearch]);
    const openSender = useCallback(person => {
        if (person?._id) onProfileClick?.({ mode: 'user', user: person, chat: useChatStore.getState().activeChat });
    }, [onProfileClick]);
    useEffect(() => {
        const shortcut = e => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' &&
                !document.querySelector('dialog[open]') && !callBusy) {
                e.preventDefault();
                setShowSearch(true);
            }
        };
        window.addEventListener('keydown', shortcut);
        return () => {
            window.removeEventListener('keydown', shortcut);
            clearTimeout(highlightTimer.current);
        };
    }, [callBusy]);

    const scrollToBottom = useCallback((behavior = 'smooth') => {
        const container = messagesContainerRef.current;
        if (!container) return;

        container.scrollTo({
            top: container.scrollHeight,
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : behavior,
        });
    }, []);

    const requestOlderMessages = useCallback(() => {
        const container = messagesContainerRef.current;
        if (!container || !hasMoreMessages || isLoadingMessages || loadingOlderRef.current) return;

        previousScrollHeightRef.current = container.scrollHeight;
        loadingOlderRef.current = true;
        loadMoreMessages();
    }, [hasMoreMessages, isLoadingMessages, loadMoreMessages]);

    const latestMessage = messages[messages.length - 1];
    const latestMessageId = latestMessage?._id || null;
    const latestMessageSenderId = latestMessage?.senderId?._id || latestMessage?.senderId || null;

    // Keep the conversation stable when older messages load, but still follow live sending near the bottom.
    useLayoutEffect(() => {
        if (plan && shouldStickToBottomRef.current) scrollToBottom('auto');
    }, [plan?.id, scrollToBottom]);

    useLayoutEffect(() => {
        const container = messagesContainerRef.current;
        if (!container || !activeChat?._id) return;

        const appended = lastRow.current && lastRow.current !== latestMessageId &&
            messages.length > previousMessagesLengthRef.current && !isLoadingMessages && !loadingOlderRef.current;
        lastRow.current = latestMessageId;
        if (appended && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            messageRefs.current[latestMessageId]?.animate?.([
                { opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'translateY(0)' },
            ], { duration: 190, easing: 'cubic-bezier(.2,.75,.3,1)' });
        }
        const currentChatId = activeChat._id;
        const previousChatId = previousChatIdRef.current;
        const chatChanged = previousChatId !== currentChatId;

        if (chatChanged) {
            previousChatIdRef.current = currentChatId;
            previousMessagesLengthRef.current = messages.length;
            scrollToBottom('auto');
            return;
        }

        if (loadingOlderRef.current) {
            const heightDelta = container.scrollHeight - previousScrollHeightRef.current;
            container.scrollTop += heightDelta;
            loadingOlderRef.current = false;
            previousScrollHeightRef.current = 0;
            previousMessagesLengthRef.current = messages.length;
            return;
        }

        if (messages.length !== previousMessagesLengthRef.current) {
            const sentByCurrentUser = `${latestMessageSenderId || ''}` === `${user._id}`;
            if (shouldStickToBottomRef.current || sentByCurrentUser) {
                scrollToBottom(appended ? 'smooth' : 'auto');
            }
        }

        previousMessagesLengthRef.current = messages.length;
    }, [activeChat?._id, messages.length, latestMessageId, latestMessageSenderId, scrollToBottom, user._id]);

    useEffect(() => {
        shouldStickToBottomRef.current = true;
        loadingOlderRef.current = false;
        previousScrollHeightRef.current = 0;
        previousMessagesLengthRef.current = 0;
    }, [activeChat?._id]);

    useEffect(() => {
        if (!isLoadingMessages && loadingOlderRef.current) {
            loadingOlderRef.current = false;
            previousScrollHeightRef.current = 0;
        }
    }, [isLoadingMessages, messages.length]);

    // When the input area grows (multi-line, reply previews, etc.), keep the
    // messages list stuck to the bottom so the latest message stays visible.
    useEffect(() => {
        const wrapper = messageInputWrapperRef.current;
        if (!wrapper) return undefined;

        const observer = new ResizeObserver(() => {
            if (shouldStickToBottomRef.current) {
                scrollToBottom('auto');
            }
        });

        observer.observe(wrapper);
        return () => observer.disconnect();
    }, [scrollToBottom]);

    // Loading history is a delivery confirmation, even in a background tab.
    const receipts = useRef(new Set());
    useEffect(() => {
        if (!connected || blocked) {
            receipts.current.clear();
            return;
        }
        const ids = messages.filter(m => (m.senderId?._id || m.senderId) !== user._id
            && !m.deliveredTo?.includes(user._id) && !receipts.current.has(m._id)).map(m => m._id);
        ids.forEach(id => receipts.current.add(id));
        for (let i = 0; i < ids.length; i += 100) {
            getSocket()?.emit('delivered', { chatId: activeChat._id, messageIds: ids.slice(i, i + 100) });
        }
    }, [connected, blocked, messages, activeChat._id, user._id]);

    useEffect(() => {
        const container = messagesContainerRef.current;
        if (!latestMessageId || !container || !connected || blocked || showSearch || isLoadingMessages) return;
        if (latestMessageSenderId === user._id && !activeChat.unreadCount?.[user._id]) return;
        let sent = false;
        const check = () => {
            const latest = messageRefs.current[latestMessageId];
            if (sent || document.visibilityState !== 'visible' || !document.hasFocus() ||
                !latest?.getClientRects().length || document.querySelector('dialog[open]')) return;
            const bottom = latest.getBoundingClientRect().bottom;
            const bounds = container.getBoundingClientRect();
            if (bottom <= bounds.bottom + 1 && bottom > bounds.top) {
                sent = true;
                markAsSeen(activeChat._id);
            }
        };
        const frame = requestAnimationFrame(check);
        document.addEventListener('visibilitychange', check);
        window.addEventListener('focus', check);
        container.addEventListener('scroll', check);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('focus', check);
            container.removeEventListener('scroll', check);
        };
    }, [activeChat._id, latestMessageId, latestMessageSenderId, user._id, connected, blocked, isLoadingMessages, showSearch, markAsSeen]);

    // Infinite scroll handler
    const handleScroll = useCallback((e) => {
        const container = e.currentTarget;
        const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
        shouldStickToBottomRef.current = distanceFromBottom < 120;
        setShowScrollFab(distanceFromBottom > 300);

        if (container.scrollTop < 50) {
            requestOlderMessages();
        }
    }, [requestOlderMessages]);

    // Group messages by date
    const anchor = plan && messages.findLast(message => Date.parse(message.createdAt) <= Date.parse(plan.createdAt));
    const groupedMessages = messages.reduce((groups, msg) => {
        const date = new Date(msg.createdAt).toDateString();
        if (!groups[date]) groups[date] = [];
        groups[date].push(msg);
        return groups;
    }, {});

    // Use fallback if name is missing but it's a valid chat (e.g. group with no name)
    if (!chatInfo.name && !otherUser && !activeChat.isGroup && !isSavedMessagesChat) return null;

    return (
        <div onKeyDown={e => { if (e.key === 'Escape') setShowMenu(false); }} className="thread flex-1 min-h-0 flex flex-col h-full relative overflow-hidden">
            {/* Chat Header */}
            <div className="thread-header flex items-center justify-between flex-shrink-0 relative z-10">
                <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <button aria-label="Back to chats" onClick={onBack} className="md:hidden icon-button !w-10 !h-10 flex-shrink-0">
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <button
                        type="button"
                        onClick={openChatDetails}
                        className="min-w-0 flex-1 flex items-center gap-3 rounded-2xl px-1.5 py-1.5 -ml-1.5 text-left transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400/40"
                    >
                        <div className={`w-11 h-11 rounded-full overflow-hidden cursor-pointer flex-shrink-0 ${
                            isOnline ? 'ring-[2.5px] ring-emerald-400/70 animate-pulse-online' : 'ring-1 ring-white/10'
                        }`}>
                            {chatInfo.avatar ? (
                                <img src={chatInfo.avatar} alt={chatInfo.name} className="w-full h-full object-cover" />
                            ) : (
                                <AvatarFallback
                                    name={chatInfo.name}
                                    className="text-sm"
                                    variant={chatInfo.isGroup ? 'group' : chatInfo.isSavedMessages ? 'saved' : 'person'}
                                    icon={chatInfo.isSavedMessages ? <Bookmark className="w-5 h-5" /> : chatInfo.isGroup ? <Users className="w-5 h-5" /> : null}
                                />
                            )}
                        </div>

                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                                <h3 className="font-bold text-base truncate">{chatInfo.name || 'Chat'}</h3>

                            </div>
                            <p className="text-xs muted truncate mt-0.5">
                                {isTyping
                                    ? 'typing...'
                                    : chatInfo.onlineStatus}
                            </p>
                        </div>
                    </button>
                </div>

                <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                    <button
                        aria-label="Search conversation" onClick={() => setShowSearch(!showSearch)}
                        className="hidden md:inline-flex icon-button"
                    >
                        <Search className="w-4 h-4 opacity-65" />
                    </button>
                    {!isSavedMessagesChat && !blocked && !isPendingRequest && <>
                        {['audio', 'video'].map(type => {
                            const label = type === 'audio' ? 'Audio' : 'Video';
                            return <button key={type} disabled={callBusy}
                                onClick={() => setCallSetup(type)}
                                className="icon-button !w-10 !h-10 sm:!w-[42px] sm:!h-[42px]"
                                title={chatInfo.isGroup ? 'Start group ' + type + ' call' : label + ' call'}>
                                {type === 'audio' ? <Phone /> : <Video />}
                            </button>;
                        })}
                    </>}
                    <div className="relative">
                        <button
                            aria-label="Conversation options" aria-expanded={showMenu} onClick={() => setShowMenu(!showMenu)}
                            className="icon-button !w-10 !h-10 sm:!w-[42px] sm:!h-[42px]"
                        >
                            <MoreVertical className="w-4 h-4 opacity-65" />
                        </button>
                        {showMenu && (
                            <div className="pop-menu absolute right-0 top-full mt-1 glass-card p-1 w-52 z-20 animate-slide-up">
                                <button className="md:hidden" onClick={() => { setShowSearch(!showSearch); setShowMenu(false); }}>
                                    <Search size={16} /> Search
                                </button>
                                {isCurrentUserGroupAdmin && <button onClick={() => { setShowMenu(false); planning.open('settings'); }}>
                                    <CalendarDays size={16} /> {activeChat.plansEnabled ? 'Planning settings' : 'Enable planning'}
                                </button>}
                                {direct && [blocked ? 'Unblock' : 'Block', 'Report'].map(action => (
                                    <button key={action} onClick={() => { setShowMenu(false); setSafetyAction(action); }}>
                                        <Shield size={16} /> {action}
                                    </button>
                                ))}
                                <button
                                    onClick={() => { togglePin(activeChat._id); setShowMenu(false); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-white/5 transition-colors"
                                >
                                    <Pin className="w-4 h-4" />
                                    {isPinned ? 'Unpin Chat' : 'Pin Chat'}
                                </button>
                                <button
                                    onClick={async () => {
                                        await toggleArchiveChat(activeChat._id);
                                        setShowMenu(false);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-white/5 transition-colors"
                                >
                                    {isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                                    {isArchived ? 'Move to Inbox' : 'Archive Chat'}
                                </button>
                                {chatInfo.isGroup && isCurrentUserGroupAdmin && (
                                    <button
                                        onClick={() => {
                                            openChatDetails();
                                            setShowMenu(false);
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-white/5 transition-colors"
                                    >
                                        <UserPlus className="w-4 h-4" />
                                        Add Members
                                    </button>
                                )}
                                {!chatInfo.isGroup && !isSavedMessagesChat && (
                                    <button
                                        onClick={async () => {
                                            if (window.confirm('Remove this contact?')) {
                                                await removeContact(otherUser._id);
                                                await fetchStatuses();
                                            }
                                            setShowMenu(false);
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-red-500/10 text-red-300 transition-colors"
                                    >
                                        <UserRoundMinus className="w-4 h-4" />
                                        Remove Contact
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        if (window.confirm('Are you sure you want to delete this chat?')) {
                                            deleteChat(activeChat._id);
                                            onBack(); // Go back to list on mobile/desktop
                                        }
                                        setShowMenu(false);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-red-500/10 text-red-400 transition-colors"
                                >
                                    <Trash2 className="w-4 h-4" />
                                    Delete Chat
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {groupPolicyBadges.length > 0 && (
                <div className="px-3.5 sm:px-5 pt-3 animate-slide-up">
                    <div className="flex gap-2 overflow-x-auto no-scrollbar">
                        {groupPolicyBadges.map(({ key, icon: Icon, label, tone }) => (
                            <span
                                key={key}
                                className={`badge-pill whitespace-nowrap ${
                                    tone === 'primary'
                                        ? '!bg-primary-500/12 !text-primary-200'
                                        : tone === 'warning'
                                            ? '!bg-amber-500/10 !text-amber-200'
                                            : ''
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                {label}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {pinnedMessages.length > 0 && (
                <button
                    type="button"
                    onClick={openChatDetails}
                    className="mx-3.5 sm:mx-5 mt-3 rounded-2xl border border-primary-400/12 bg-primary-500/8 px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-primary-500/12 transition-colors animate-slide-up"
                >
                    <div className="min-w-0 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-primary-500/14 text-primary-200 flex items-center justify-center flex-shrink-0">
                            <Pin className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-semibold">
                                {pinnedMessages.length} pinned message{pinnedMessages.length === 1 ? '' : 's'}
                            </p>
                            <p className="text-xs opacity-55 truncate">
                                {getPinnedPreview(pinnedMessages[0])}
                            </p>
                        </div>
                    </div>
                    <span className="badge-pill">Board</span>
                </button>
            )}

            {activeChat.plansEnabled && <PlanStrip model={planning} />}
            <PlanningPanel model={planning} />
            {showSearch && <ConversationSearch chat={activeChat} title={chatInfo.name} contextId={contextId}
                close={closeSearch} jump={jumpToMessage} />}
            {callSetup && !callBusy && !blocked && <CallSetup type={callSetup} name={chatInfo.name}
                target={chatInfo.isGroup ? { chatId: activeChat._id, chatName: chatInfo.name, chatAvatar: chatInfo.avatar } : otherUser?._id}
                person={chatInfo.isGroup ? null : otherUser} onClose={() => setCallSetup(null)} />}

            {/* Messages */}
            <div
                ref={messagesContainerRef}
                role="log"
                aria-label="Message history"
                onScroll={handleScroll}
                className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain thread-history"
                style={{ scrollbarGutter: 'stable', overflowAnchor: 'none' }}
                onLoadCapture={() => { if (shouldStickToBottomRef.current) scrollToBottom('auto'); }}
            >
                {isPendingRequest && !isRequester && (
                    <div className="mb-4 glass-card p-4 rounded-2xl border border-primary-500/20">
                        <p className="text-sm font-medium mb-2">{otherUser?.name} wants to chat with you</p>
                        <p className="text-xs opacity-55 mb-3">Accept to reply, or reject to remove this request.</p>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <button
                                onClick={async () => {
                                    await respondToRequest(activeChat._id, 'accept');
                                }}
                                className="btn-primary px-4 py-2 text-sm"
                            >
                                <span className="flex items-center gap-2"><Check className="w-4 h-4" /> Accept</span>
                            </button>
                            <button
                                onClick={async () => {
                                    await respondToRequest(activeChat._id, 'reject');
                                    onBack?.();
                                }}
                                className="btn-glass px-4 py-2 text-sm"
                            >
                                <span className="flex items-center gap-2"><CloseIcon className="w-4 h-4" /> Reject</span>
                            </button>
                        </div>
                    </div>
                )}

                {isPendingRequest && isRequester && (
                    <div className="mb-4 glass-card p-4 rounded-2xl border border-white/10">
                        <p className="text-sm font-medium">Chat request sent</p>
                        <p className="text-xs opacity-55 mt-1">They need to accept before replying.</p>
                    </div>
                )}

                {isLoadingMessages && messages.length === 0 && (
                    <div className="flex justify-center py-8">
                        <div className="w-6 h-6 border-2 border-primary-400/30 border-t-primary-400 rounded-full animate-spin" />
                    </div>
                )}

                {hasMoreMessages && (
                    <div className="flex justify-center py-2">
                        <button
                            onClick={requestOlderMessages}
                            className="text-xs text-primary-400 hover:text-primary-300 transition-colors"
                        >
                            Load older messages
                        </button>
                    </div>
                )}

                {plan && !anchor && !hasMoreMessages && <PlanCard model={planning} inline />}
                {Object.entries(groupedMessages).map(([date, msgs]) => (
                    <div key={date}>
                        {/* Date divider */}
                        <div className="flex items-center justify-center my-5 pointer-events-none">
                            <span className="floating-separator">
                                {new Date(date).toDateString() === new Date().toDateString()
                                    ? 'Today'
                                    : new Date(date).toDateString() === new Date(Date.now() - 86400000).toDateString()
                                        ? 'Yesterday'
                                        : new Date(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                            </span>
                        </div>

                        {msgs.map((message, index) => (
                            <Fragment key={message._id}>
                                <div
                                    ref={(node) => {
                                        if (node) {
                                            messageRefs.current[message._id] = node;
                                        } else delete messageRefs.current[message._id];
                                    }}
                                    className={highlightedMessageId === message._id ? 'jump-highlight' : ''}
                                >
                                    <MessageBubble
                                        message={message}
                                        jumpToMessage={jumpToMessage}
                                        isOwn={
                                            (message.senderId?._id || message.senderId) === user._id
                                        }
                                        otherUser={otherUser}
                                        isGroup={chatInfo.isGroup}
                                        showAvatar={
                                            index === 0 || (new Date(message.createdAt) - new Date(msgs[index - 1]?.createdAt) > 300000) ||
                                            (msgs[index - 1]?.senderId?._id || msgs[index - 1]?.senderId) !==
                                            (message.senderId?._id || message.senderId)
                                        }
                                        onOpenUserProfile={openSender}
                                        onPlanAction={activeChat.plansEnabled ? planning.open : null}
                                        planActionType={!plan ? 'create' : plan.canEdit ? 'edit' : null}
                                    />
                                </div>
                                {anchor?._id === message._id && plan && <PlanCard model={planning} inline />}
                            </Fragment>
                        ))}
                    </div>
                ))}

                {isTyping && <TypingIndicator />}
            </div>

            {/* Scroll-to-bottom FAB */}
            {showScrollFab && (
                <button
                    onClick={() => { scrollToBottom('smooth'); setShowScrollFab(false); }}
                    className="absolute bottom-[100px] right-4 sm:right-6 z-20 w-10 h-10 rounded-full text-white flex items-center justify-center shadow-[0_8px_24px_rgba(124,109,255,0.40)] animate-fab-in hover:scale-110 active:scale-95 transition-transform"
                    style={{ background: 'var(--gradient-primary)' }}
                    title="Scroll to bottom"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                </button>
            )}

            {/* Message Input */}
            <div ref={messageInputWrapperRef} className="flex-shrink-0">
                {safetyAction && <ContactSafety action={safetyAction} person={otherUser} close={() => setSafetyAction(null)} />}
                {blocked ? <p className="p-5 text-center text-sm">You blocked this account. <button className="underline" onClick={() => setSafetyAction('Unblock')}>Unblock</button></p> :
                <MessageInput
                    chatId={activeChat._id}
                    recipientId={isSavedMessagesChat ? null : otherUser?._id}
                    isGroup={chatInfo.isGroup}
                    isGroupAdmin={isCurrentUserGroupAdmin}
                    groupSettings={groupSettings}
                    disappearingMessages={disappearingMessages}
                    disabled={isPendingRequest && !isRequester}
                />}
            </div>
        </div>
    );
}
