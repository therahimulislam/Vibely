// client/src/components/chat/ChatList.jsx
// Chat list showing all conversations

import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import { useState } from 'react';
import { InboxCatchUp } from '../plans/Planning';
import ChatItem from './ChatItem';
import { Archive, Folder, MessageCircle, MessageSquareDot, Pin, Sparkles, Users } from 'lucide-react';
import { getDisplayName } from '../../utils/userDisplay';

const emptyViews = {
    all: [MessageCircle, 'No conversations yet', 'Use New chat to find a friend.'],
    unread: [MessageSquareDot, 'All caught up', 'New unread chats will appear here.'],
    groups: [Users, 'No group chats yet', 'Create or join a group from New chat.'],
    pinned: [Pin, 'No pinned chats', 'Hold or double-click a chat and choose Pin chat.'],
    archived: [Archive, 'No archived chats yet', 'Chats you archive will appear here.'],
};

export default function ChatList({ latestCalls = [], filterMode = 'all', showSavedMessages = true, onSelect }) {
    const { chats, activeChat, setActiveChat, searchQuery, isLoadingChats, onlineUsers, typingUsers } = useChatStore();
    const [catchUpId, setCatchUpId] = useState(null);
    const { user } = useAuthStore();
    const chatFolders = Array.isArray(user?.preferences?.chatFolders) ? user.preferences.chatFolders : [];
    const chatDrafts = Array.isArray(user?.preferences?.chatDrafts) ? user.preferences.chatDrafts : [];

    if (!user?._id) {
        return (
            <div className="flex items-center justify-center py-12 text-sm opacity-50">
                Loading conversations...
            </div>
        );
    }
    const isArchivedChat = (chat) => chat.archivedBy?.some((id) => String(id) === String(user?._id));
    const activeFolderId = filterMode.startsWith('folder:') ? filterMode.slice('folder:'.length) : '';
    const activeFolder = chatFolders.find((folder) => folder.folderId === activeFolderId) || null;
    const getFoldersForChat = (chatId) => chatFolders.filter((folder) =>
        (folder.chatIds || []).some((id) => String(id) === String(chatId))
    );
    const getDraftTextForChat = (chatId) =>
        chatDrafts.find((entry) => `${entry.chatId}` === `${chatId}`)?.text || '';

    // Filter chats based on search
    const safeChats = Array.isArray(chats) ? chats : [];
    const recap = safeChats.find(chat => chat._id === catchUpId && chat.plansEnabled);
    const filteredBySearch = searchQuery
        ? safeChats.filter((chat) => {
            const normalizedQuery = searchQuery.trim().replace(/^@/,'').toLowerCase();
            if (chat.isSavedMessages) {
                return 'saved messages'.includes(normalizedQuery) || 'personal cloud'.includes(normalizedQuery);
            }
            if (chat.isGroup) {
                return `${chat.groupName || 'group chat'}`.toLowerCase().includes(normalizedQuery);
            }
            const validParticipants = (chat.participants || []).filter(p => p);
            return validParticipants.some(
                (p) => p._id !== user._id && (
                    getDisplayName(p, user).toLowerCase().includes(normalizedQuery)
                    || `${p.name || ''}`.toLowerCase().includes(normalizedQuery)
                    || `${p.username || ''}`.toLowerCase().includes(normalizedQuery)
                )
            );
        })
        : safeChats;

    const filteredChats = filteredBySearch.filter((chat) => {
        const archived = isArchivedChat(chat);
        const matchesFolder = !activeFolderId || getFoldersForChat(chat._id).some((folder) => folder.folderId === activeFolderId);

        if (!showSavedMessages && chat.isSavedMessages) {
            return false;
        }

        if (activeFolderId) {
            return matchesFolder;
        }

        if (filterMode === 'archived') {
            return archived;
        }
        if (archived) {
            return false;
        }
        if (filterMode === 'requests') return chat.requestStatus === 'pending';
        if (filterMode === 'unread') {
            return (chat.unreadCount?.[user._id] || 0) > 0;
        }
        if (filterMode === 'groups') {
            return !!chat.isGroup;
        }
        if (filterMode === 'all' && chat.isSavedMessages) {
            return true;
        }
        if (filterMode === 'pinned') {
            return chat.pinnedBy?.includes(user._id);
        }
        return true;
    });

    // Sort: newest first inside each section
    const lastCall = new Map();
    for (const call of latestCalls) {
        if (!lastCall.has(call.chatId)) lastCall.set(call.chatId, call);
    }
    const lastActivity = chat => Math.max(Date.parse(chat.updatedAt), Date.parse(lastCall.get(chat._id)?.startedAt) || 0);
    const sortedChats = [...filteredChats].sort((a,b) => lastActivity(b) - lastActivity(a));
    const pinnedChats = sortedChats.filter((chat) => chat.pinnedBy?.includes(user._id));
    const recentChats = sortedChats.filter((chat) => !chat.pinnedBy?.includes(user._id));

    if (isLoadingChats && !safeChats.length) {
        return (
            <div className="flex items-center justify-center py-12">
                <div className="w-6 h-6 border-2 border-primary-400/30 border-t-primary-400 rounded-full animate-spin" />
            </div>
        );
    }

    if (sortedChats.length === 0) {
        if (searchQuery.trim()) return null;
        const [Icon, title, detail] = activeFolder
            ? [Folder, 'No chats in ' + activeFolder.name + ' yet', 'Assign chats to this folder from the folder manager.']
            : emptyViews[filterMode] || emptyViews.all;
        return (
            <div className="v-empty inbox-empty" role="status">
                <Icon size={26}/>
                <b>{title}</b>
                <span>{detail}</span>
            </div>
        );
    }

    const renderChat = (chat) => {
        let displayUser;
        let isOnline = false;

        if (chat.isSavedMessages) {
            displayUser = {
                _id: chat._id,
                name: 'Saved Messages',
                avatar: '',
                isSavedMessages: true,
            };
        } else if (chat.isGroup) {
            displayUser = {
                _id: chat._id,
                name: chat.groupName,
                avatar: chat.groupAvatar,
                isGroup: true
            };
        } else {
            const validParticipants = (chat.participants || []).filter(p => p);
            const participant = validParticipants.find((p) => p._id !== user._id);
            displayUser = participant
                ? {
                    ...participant,
                    originalName: participant.name,
                    name: getDisplayName(participant, user),
                }
                : null;
            if (!displayUser) return null;
            isOnline = onlineUsers instanceof Set ? onlineUsers.has(displayUser._id) : !!displayUser.isOnline;
        }

        const isTyping = typingUsers?.[chat._id];
        const unread = chat.unreadCount?.[user._id] || 0;
        const isPinned = chat.pinnedBy?.includes(user._id);
        const chatFolder = getFoldersForChat(chat._id)[0] || null;
        const draftText = getDraftTextForChat(chat._id);

        return (
            <div className="relative" key={chat._id}>
                <ChatItem
                    chat={chat}
                    latestCall={lastCall.get(chat._id)}
                    displayUser={displayUser}
                    isActive={activeChat?._id === chat._id}
                    isOnline={isOnline}
                    isTyping={!!isTyping}
                    unreadCount={unread}
                    isPinned={isPinned}
                    folderLabel={chatFolder?.name || ''}
                    folderColor={chatFolder?.color || ''}
                    draftText={draftText}
                    currentUserId={user?._id}
                    onClick={() => { onSelect?.(); if (activeChat?._id !== chat._id) setActiveChat(chat); }}
                />
                {chat.plansEnabled && <button className="catch-shortcut" aria-label="Catch up" aria-description={chat.groupName} title="Review changes without opening chat"
                    onClick={() => setCatchUpId(chat._id)}><Sparkles size={13} /> Catch up</button>}
            </div>
        );
    };

    return (
        <div className="chat-list" onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
            const rows = Array.from(event.currentTarget.querySelectorAll('.chat-row'));
            const index = rows.indexOf(event.target);
            if (index === -1) return;
            event.preventDefault();
            if (!index && event.key === 'ArrowUp') event.currentTarget.closest('.inbox')?.querySelector('input[type="search"]')?.focus();
            else rows[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
        }}>
            {pinnedChats.map(renderChat)}
            {recentChats.map(renderChat)}
            {recap && <InboxCatchUp key={recap._id} chat={recap} dismiss={() => setCatchUpId(null)} />}
        </div>
    );
}
