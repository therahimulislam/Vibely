import {ChatWallpaper} from '../../wallpapers/Wallpaper';
import { MAX_MEMBERS } from '../../utils/vault';
// client/src/components/chat/MessageArea.jsx
// Main chat message area with header, messages, and input

import { Fragment, useEffect, useMemo, useRef, useCallback, useState, useLayoutEffect } from 'react';
import usePlanning from '../plans/usePlanning';
import PlanCard, { PlanStrip } from '../plans/PlanCard';
import { PlanningPanel } from '../plans/Planning';
import usePrivacy from '../../store/usePrivacy';
import { Eraser, Lock, CalendarDays, ArrowLeft, Phone, Video, MoreHorizontal, Ban, Flag, UserRoundCheck, Pin, Trash2, Search, Users, UserPlus, UserRoundMinus, Archive, ArchiveRestore, Bookmark, Clock3, Shield } from 'lucide-react';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import ContactEditor from '../user/ContactEditor';
import { getSocket } from '../../hooks/useSocket';
import useOutbox from '../../store/useOutbox';
import ContactSafety from './ContactSafety';
import ConversationSearch from './ConversationSearch';
import CallSetup from '../call/CallSetup';
import CallRecord from '../call/CallRecord';
import useCallHistory from '../../hooks/useCallHistory';
import useCallStore from '../../store/useCallStore';
import { PinnedStrip } from './MessageDetails';
import ChatActions from './ChatActions';
import ChatDetailsDrawer from '../user/ChatDetailsDrawer';
import ChatRequest from './ChatRequest';
import MessageBubble from './MessageBubble';
import MessageInput from './MessageInput';
import TypingIndicator from './TypingIndicator';
import AvatarFallback from '../ui/AvatarFallback';
import { MessageListSkeleton } from '../layout/AppSkeleton';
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
        pinnedMessages,
    } = useChatStore();
    const user = useAuthStore(s => s.user);
    const [editingContact, setEditingContact] = useState(false);
    const planning = usePlanning(activeChat);
    const plan = planning.board?.plan;
    const connected = useOutbox(state => state.connected);
    const [safetyAction, setSafetyAction] = useState(null);
    const [callSetup, setCallSetup] = useState(null);
    const callBusy = useCallStore(state => state.isInCall || state.isCalling || state.isReceivingCall);
    const history = useCallHistory({
        chatId:activeChat && !activeChat.isSavedMessages &&
            (activeChat.isGroup || activeChat.requestStatus === 'accepted') ? activeChat._id : null,
    });
    const callScroll = useRef(null);
    const messagesContainerRef = useRef(null);
    const messageRefs = useRef({});
    const headerRef = useRef(null);
    const menuRef = useRef(null);
    const messageInputWrapperRef = useRef(null);
    const previousChatIdRef = useRef(null);
    const previousMessagesLengthRef = useRef(0);
    const previousScrollHeightRef = useRef(0);
    const loadingOlderRef = useRef(false);
    const shouldStickToBottomRef = useRef(true);
    const [manage,setManage]=useState('');
    const [showMenu, setShowMenu] = useState(false);
    const [details, setDetails] = useState(null);
    const [showSearch, setShowSearch] = useState(false);
    const [contextId, setContextId] = useState(null);
    const highlightTimer = useRef(null);
    const jumpFrame = useRef(null);
    const lastRow = useRef(null);
    const [highlightedMessageId, setHighlightedMessageId] = useState(null);
    const [showScrollFab, setShowScrollFab] = useState(false);

    // Defensive check
    if (!user || !activeChat) return null;

    // Filter out null participants (e.g. deleted users)
    const participants = (activeChat?.participants || []).filter(p => p);
    const otherUser = participants.find((p) => p._id !== user._id);
    const direct = !activeChat.isGroup && !activeChat.isSavedMessages && !!otherUser;
    const savedContact = direct && user.contacts?.some(item => (item._id || item) === otherUser._id);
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
    const openChatDetails = () => {
        if (isSavedMessagesChat) return onProfileClick?.();
        setDetails({ user:direct ? otherUser : null });
    };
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

    const closeSearch = useCallback(() => { setShowSearch(false); setContextId(null); }, []);
    useEffect(() => {
        if (!showMenu && !showSearch) return;
        const dismiss = event => {
            if (showMenu && !menuRef.current?.contains(event.target)) setShowMenu(false);
            if (showSearch && !headerRef.current?.contains(event.target)) closeSearch();
        };
        document.addEventListener('pointerdown', dismiss);
        return () => document.removeEventListener('pointerdown', dismiss);
    }, [showMenu, showSearch, closeSearch]);
    useEffect(() => {
        if (!callBusy) return;
        setCallSetup(null);
        setDetails(null);
        setEditingContact(false);
        closeSearch();
    }, [callBusy, closeSearch]);
    const jumpToMessage = useCallback(message => {
        const id = message?._id;
        if (!id) return;
        if (!messageRefs.current[id]) {
            setContextId(id);
            setShowSearch(true);
            return;
        }
        // Closing search resizes the header. Stop following the latest message
        // before that resize can cancel the jump back into history.
        if (showSearch) shouldStickToBottomRef.current = false;
        closeSearch();
        setHighlightedMessageId(id);
        cancelAnimationFrame(jumpFrame.current);
        jumpFrame.current = requestAnimationFrame(() => {
            messageRefs.current[id]?.scrollIntoView({
                behavior: showSearch || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                block: 'center',
            });
            const list = messagesContainerRef.current;
            if (showSearch && list) {
                shouldStickToBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 1;
            }
        });
        clearTimeout(highlightTimer.current);
        highlightTimer.current = setTimeout(() => setHighlightedMessageId(null), 2200);
    }, [closeSearch, showSearch]);
    const openSender = useCallback(person => {
        if (person?._id) setDetails({user:person});
    }, []);
    useEffect(() => {
        const shortcut = e => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' &&
                !document.querySelector('dialog[open]') && !callBusy) {
                e.preventDefault();
                setShowMenu(false);
                setContextId(null);
                setShowSearch(true);
                headerRef.current?.querySelector('input[type=search]')?.focus();
            }
        };
        window.addEventListener('keydown', shortcut);
        return () => {
            window.removeEventListener('keydown', shortcut);
            cancelAnimationFrame(jumpFrame.current);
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

    const followLoadedMedia = () => {
        if (shouldStickToBottomRef.current && !loadingOlderRef.current) scrollToBottom('auto');
    };

    useLayoutEffect(() => {
        const container = messagesContainerRef.current;
        if (!container) return;
        if (callScroll.current != null && !history.loading) {
            container.scrollTop += container.scrollHeight - callScroll.current;
            callScroll.current = null;
        } else if (shouldStickToBottomRef.current && !loadingOlderRef.current) {
            scrollToBottom('auto');
        }
    }, [history.calls, history.loading, scrollToBottom]);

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

    // Keep the first and last messages readable at rest while the history
    // scrolls under both floating controls. Re-measure on search changes so
    // the new scroll padding is in place before a result jump runs.
    useLayoutEffect(() => {
        const wrapper = messageInputWrapperRef.current;
        const header = headerRef.current;
        if (!wrapper || !header) return;
        const thread = wrapper.parentElement;
        let height = header.offsetHeight;
        const measure = () => {
            const list = messagesContainerRef.current;
            const delta = header.offsetHeight - height;
            height += delta;
            thread.style.setProperty('--header-space', height + 'px');
            if (delta && list?.scrollTop && !shouldStickToBottomRef.current) list.scrollTop += delta;
            const space = wrapper.classList.contains('composer-layer') ? wrapper.offsetHeight : 0;
            thread.style.setProperty('--composer-space', space + 'px');
            if (shouldStickToBottomRef.current) scrollToBottom('auto');
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(wrapper);
        observer.observe(header);
        return () => observer.disconnect();
    }, [scrollToBottom, blocked, isPendingRequest, showSearch]);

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
            const visibleTop = headerRef.current?.getBoundingClientRect().bottom ?? bounds.top;
            const visibleBottom = messageInputWrapperRef.current?.getBoundingClientRect().top ?? bounds.bottom;
            if (bottom <= Math.min(bounds.bottom, visibleBottom) + 1 && bottom > Math.max(bounds.top, visibleTop)) {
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
    // Only merge calls into the displayed message window. Receipts, message cursors and
    // planning sources must still operate on the original list of messages.
    const groupedMessages = useMemo(() => {
        const first = hasMoreMessages && messages.length ? Date.parse(messages[0].createdAt) : 0;
        const timeline = history.calls
            .filter(call => Date.parse(call.startedAt) >= first)
            .map(call => ({ call, createdAt:call.startedAt }));
        timeline.push(...messages);
        timeline.sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        const groups = {};
        for (const row of timeline) {
            const day = new Date(row.createdAt).toDateString();
            (groups[day] ??= []).push(row);
        }
        return groups;
    }, [history.calls, messages, hasMoreMessages]);

    // Use fallback if name is missing but it's a valid chat (e.g. group with no name)
    if (!chatInfo.name && !otherUser && !activeChat.isGroup && !isSavedMessagesChat) return null;

    return (
        <div onKeyDown={e => { if (e.key === 'Escape') { setShowMenu(false); closeSearch(); } }} className="thread flex-1 min-h-0 flex flex-col h-full relative overflow-hidden">
            <ChatWallpaper chatId={activeChat._id}/>
            <div ref={headerRef} className="thread-top">
                {showSearch ? <ConversationSearch chat={activeChat} title={chatInfo.name} contextId={contextId}
                    close={closeSearch} jump={jumpToMessage} loadOlder={requestOlderMessages} /> : <>
                    <div className="thread-header">
                        <button aria-label="Back to chats" onClick={onBack} className="md:hidden icon-button">
                            <ArrowLeft />
                        </button>
                        <button type="button" onClick={openChatDetails} className="thread-identity">
                            <span className="thread-portrait" data-online={isOnline && !blocked}>
                                <span className="thread-avatar">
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
                                </span>
                            </span>
                            <div className="min-w-0">
                                <h3 className="truncate">{chatInfo.name || 'Chat'}</h3>
                                <p className="truncate" data-active={!blocked && (isTyping || isOnline)}>
                                    {blocked ? 'Blocked' : isTyping ? 'typing…' : chatInfo.onlineStatus}
                                </p>
                            </div>
                        </button>
                        <div className="thread-actions">
                            <button aria-label="Search conversation" onClick={() => setShowSearch(true)} className="icon-button">
                                <Search />
                            </button>
                            {!isSavedMessagesChat && !blocked && !isPendingRequest && <>
                                {['audio', 'video'].map(type => {
                                    const label = type === 'audio' ? 'Audio' : 'Video';
                                    return <button key={type} disabled={callBusy}
                                        onClick={() => setCallSetup(type)}
                                        className="icon-button"
                                        title={chatInfo.isGroup ? 'Start group ' + type + ' call' : label + ' call'}>
                                        {type === 'audio' ? <Phone /> : <Video />}
                                    </button>;
                                })}
                            </>}
                            <div className="relative" ref={menuRef}>
                                <button
                                    aria-label="Conversation options" aria-expanded={showMenu} onClick={() => setShowMenu(!showMenu)}
                                    className="icon-button"
                                >
                                    <MoreHorizontal />
                                </button>
                                {showMenu && (
                                    <div className="pop-menu absolute right-0 top-full mt-1 glass-card p-1 w-52 z-20 animate-slide-up">
                                        <button className="md:hidden" onClick={() => { setShowSearch(true); setShowMenu(false); }}>
                                            <Search size={16} /> Search
                                        </button>
                                        {!blocked && !isPendingRequest && participants.length <= MAX_MEMBERS &&
                                            <button onClick={()=>{ setShowMenu(false); usePrivacy.getState().open({tab:'letter',chatId:activeChat._id}); }}>
                                                <Lock size={16}/> Encrypted message
                                            </button>}
                                        {isCurrentUserGroupAdmin && <button onClick={() => { setShowMenu(false); planning.open('settings'); }}>
                                            <CalendarDays size={16} /> {activeChat.plansEnabled ? 'Planning settings' : 'Enable planning'}
                                        </button>}
                                        {direct && [[blocked ? 'Unblock' : 'Block', blocked ? UserRoundCheck : Ban], ['Report', Flag]].map(([action, Icon]) => (
                                            <button key={action} onClick={() => { setShowMenu(false); setSafetyAction(action); }}>
                                                <Icon size={16} className={action === 'Block' ? 'text-red-400' : undefined} /> {action}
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
                                                    setDetails({ addMembers:true });
                                                    setShowMenu(false);
                                                }}
                                                className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-white/5 transition-colors"
                                            >
                                                <UserPlus className="w-4 h-4" />
                                                Add Members
                                            </button>
                                        )}
                                        {direct && (
                                            <button onClick={() => { setShowMenu(false); setEditingContact(true); }}>
                                                {savedContact ? <UserRoundMinus size={16}/> : <UserPlus size={16}/>}
                                                {savedContact ? 'Remove contact' : 'Add to contacts'}
                                            </button>
                                        )}
                                        <button onClick={()=>{setShowMenu(false);setManage('clear');}}>
                                            <Eraser size={16}/> Clear chat
                                        </button>
                                        <button className="text-red-400" onClick={()=>{setShowMenu(false);setManage('delete');}}>
                                            <Trash2 size={16}/> Delete chat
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

                    <PinnedStrip messages={pinnedMessages} jump={jumpToMessage}
                        canPin={!activeChat.isGroup || isCurrentUserGroupAdmin}/>

                    {activeChat.plansEnabled && <PlanStrip model={planning} />}
                </>}
            </div>
            <PlanningPanel model={planning} />
            {callSetup && !callBusy && !blocked && <CallSetup type={callSetup} name={chatInfo.name}
                target={chatInfo.isGroup ? { chatId: activeChat._id, chatName: chatInfo.name, chatAvatar: chatInfo.avatar } : otherUser?._id}
                person={chatInfo.isGroup ? null : otherUser} onClose={() => setCallSetup(null)} />}

            {editingContact && direct && <ContactEditor person={otherUser} saved={savedContact}
                close={() => setEditingContact(false)} onSaved={() => setEditingContact(false)}/>}
            {details && <ChatDetailsDrawer chat={activeChat} user={details.user} addMembers={details.addMembers}
                onClose={() => setDetails(null)}
                onSearch={() => { setDetails(null); setContextId(null); setShowSearch(true); }}
                onJump={message => { setDetails(null); jumpToMessage(message); }}
                callBusy={callBusy}
                onCall={blocked || isPendingRequest || (activeChat.isGroup && details.user)
                    ? null : type => { setDetails(null); setCallSetup(type); }}/>}
            {manage && <ChatActions chat={activeChat} person={direct?otherUser:chatInfo} initial={manage} close={()=>setManage('')}/>}
            {/* Messages */}
            <div
                ref={messagesContainerRef}
                role="log"
                aria-label="Message history"
                onScroll={handleScroll}
                className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain thread-history"
                style={{ scrollbarGutter: 'stable', overflowAnchor: 'none' }}
                onLoadCapture={followLoadedMedia}
                onLoadedMetadataCapture={followLoadedMedia}
            >
                {direct && !blocked && (isPendingRequest || !hasMoreMessages) &&
                    <ChatRequest chat={activeChat} person={otherUser} outgoing={isRequester}/>}
                {isLoadingMessages && messages.length === 0 && <MessageListSkeleton />}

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

                {!connected && !navigator.onLine && <p className="text-center text-xs muted py-3" role="status">
                    {messages.length ? 'Offline · Showing saved messages' : 'Connect to load this chat'}
                </p>}
                {connected && history.error && <button className="older-calls" onClick={history.reload}>Couldn’t load calls · Retry</button>}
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

                        {msgs.map((message, index) => message.call ? (
                            <Fragment key={'call-' + message.call._id}>
                                {history.next && message.call === history.calls.at(-1) &&
                                    <button className="older-calls" disabled={history.loading} onClick={()=>{
                                        callScroll.current = messagesContainerRef.current.scrollHeight;
                                        history.older();
                                    }}>Load older calls</button>}
                                <CallRecord call={message.call} canCall={!callBusy && !blocked && !isPendingRequest}
                                    onCall={setCallSetup}/>
                            </Fragment>
                        ) : (
                            <Fragment key={message._id}>
                                <div
                                    data-history-row=""
                                    ref={(node) => {
                                        if (node) {
                                            messageRefs.current[message._id] = node;
                                        } else delete messageRefs.current[message._id];
                                    }}
                                    className={highlightedMessageId === message._id ? 'jump-highlight' : ''}
                                >
                                    <MessageBubble
                                        canPin={!activeChat.isGroup || isCurrentUserGroupAdmin}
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

                <button className="history-sync" onClick={() => usePrivacy.getState().open({tab:'history'})}>
                    Sync earlier messages
                </button>
                {isTyping && <TypingIndicator />}
            </div>

            {/* Scroll-to-bottom FAB */}
            {showScrollFab && (
                <button
                    onClick={() => { scrollToBottom('smooth'); setShowScrollFab(false); }}
                    className="jump-to-latest absolute right-4 sm:right-6 z-20 w-10 h-10 rounded-full text-white flex items-center justify-center shadow-[0_8px_24px_rgba(124,109,255,0.40)] animate-fab-in hover:scale-110 active:scale-95 transition-transform"
                    style={{ background: 'var(--gradient-primary)' }}
                    title="Scroll to bottom"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                </button>
            )}

            {/* Message Input */}
            <div ref={messageInputWrapperRef} className={blocked || isPendingRequest ? 'flex-shrink-0' : 'composer-layer'}>
                {safetyAction && <ContactSafety action={safetyAction} person={otherUser} close={() => setSafetyAction(null)} />}
                {blocked ? <p className="thread-blocked">
                    <Ban size={17} /> You blocked this account.
                    <button onClick={() => setSafetyAction('Unblock')}>Unblock</button>
                </p> :
                !isPendingRequest && <MessageInput
                    chatId={activeChat._id}
                    recipientId={isSavedMessagesChat ? null : otherUser?._id}
                    isGroup={chatInfo.isGroup}
                    isGroupAdmin={isCurrentUserGroupAdmin}
                    groupSettings={groupSettings}
                    disappearingMessages={disappearingMessages}
                />}
            </div>
        </div>
    );
}
