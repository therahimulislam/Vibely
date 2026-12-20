// client/src/store/useChatStore.js
// Chat and messaging state management

import { isOffline, offlineOwner, readLocal, removeLocal } from '../utils/offlineStore';
import { cancelPrefetch, membership, prefetchRecent, readHistory, recordVisit, rememberHistory, rememberInbox, syncHistory } from '../utils/offlineHistory';
import { eligible } from '../utils/offlineMessages';
import { create } from 'zustand';
import toast from 'react-hot-toast';
import api from '../api/axios';
import useAuthStore from './useAuthStore';
import { clearPrivateCaches, encryptChat, evictDecryptedChat, evictDecryptedMessage, peekChat, primeChat, stageSentContent, unstageSentContent } from '../utils/privateChat';

const typingTimeouts = {};
const sameId = (left, right) => String(left || '') === String(right || '');
const applyPresenceToParticipants = (participants = [], onlineUsers = new Set(), fallbackLastSeen = null) =>
    (participants || []).map((participant) => {
        if (!participant) return participant;
        const isOnline = onlineUsers instanceof Set ? onlineUsers.has(participant._id) : false;
        return {
            ...participant,
            isOnline,
            lastSeen: isOnline ? participant.lastSeen : (fallbackLastSeen || participant.lastSeen),
        };
    });

const applyPresenceToChat = (chat, onlineUsers, targetUserId = null, isOnline = null, lastSeen = null) => {
    if (!chat) return chat;

    if (!targetUserId) {
        return {
            ...chat,
            participants: applyPresenceToParticipants(chat.participants, onlineUsers),
        };
    }

    return {
        ...chat,
        participants: (chat.participants || []).map((participant) => {
            if (!participant || participant._id !== targetUserId) return participant;
            return {
                ...participant,
                isOnline,
                lastSeen: isOnline ? participant.lastSeen : (lastSeen || participant.lastSeen),
            };
        }),
    };
};

const sortChatsByUpdatedAt = (chats = []) =>
    [...chats].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
const sortScheduledMessagesByDate = (messages = []) =>
    [...messages].sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor));
const sortPinnedMessagesByDate = (messages = []) =>
    [...messages].sort((a, b) => new Date(b.pinnedAt || b.createdAt) - new Date(a.pinnedAt || a.createdAt));
const sortBookmarkCollections = (collections = []) =>
    [...collections].sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

const getCurrentUserId = () => useAuthStore.getState().user?._id || null;
const extractInviteCode = (value = '') =>
    `${value}`.trim().replace(/\/+$/, '').split('/').filter(Boolean).pop() || '';

const toggleUserInIdList = (list = [], userId, enabled) => {
    if (!userId) return list || [];
    const filtered = (list || []).filter((id) => !sameId(id, userId));
    return enabled ? [...filtered, userId] : filtered;
};

const updateChatPreviewWithMessage = (chat, message) => {
    if (!chat || !message || !sameId(chat._id, message.chatId)) return chat;

    return {
        ...chat,
        lastMessage: message,
        updatedAt: message.createdAt || new Date().toISOString(),
        archivedBy: [],
    };
};

const updateChatLastMessageIfMatching = (chat, message) => {
    if (!chat || !message || !sameId(chat._id, message.chatId)) return chat;
    if (!sameId(chat.lastMessage?._id, message._id)) return chat;

    return {
        ...chat,
        lastMessage: message,
    };
};

const withUnreadCount = (chat, viewerId, unreadValue) => {
    if (!chat || !viewerId) return chat;

    return {
        ...chat,
        unreadCount: {
            ...(chat.unreadCount || {}),
            [viewerId]: Math.max(0, unreadValue),
        },
    };
};

const upsertChat = (chats = [], nextChat) => {
    if (!nextChat) return chats;
    const exists = chats.some((chat) => sameId(chat._id, nextChat._id));
    return sortChatsByUpdatedAt(
        exists
            ? chats.map((chat) => (sameId(chat._id, nextChat._id) ? nextChat : chat))
            : [nextChat, ...chats]
    );
};
const replaceChatEverywhere = (state, nextChat) => ({
    chats: upsertChat(state.chats, nextChat),
    activeChat: sameId(state.activeChat?._id, nextChat?._id) ? nextChat : state.activeChat,
});

const sortMessagesByCreatedAt = (messages = []) =>
    [...messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a._id).localeCompare(String(b._id)));

// First paint in this tab, backed by the encrypted IndexedDB replica.
const recent = new Map();
function cachePage(chat, messages) {
    if (!chat || !getCurrentUserId()) return;
    const rows = messages.slice(-30).filter(eligible);
    recent.delete(chat._id);
    if (!rows.length) return;
    recent.set(chat._id, { rows, members:membership(chat), until:Date.now() + 180000 });
    if (recent.size > 12) recent.delete(recent.keys().next().value);
}
function readPage(chat) {
    const entry = recent.get(chat?._id);
    if (!entry) return [];
    if (entry.until <= Date.now() || entry.members !== membership(chat)) {
        recent.delete(chat._id);
        return [];
    }
    return entry.rows.filter(row => !row.inlineEncrypted || peekChat(row));
}
function revisePages(edit) {
    for (const [id,entry] of recent) {
        if (entry.until <= Date.now()) recent.delete(id);
        else entry.rows = edit(entry.rows,id).slice(-30).filter(eligible);
    }
}
const reads = new Map();
const received = new Set();
const removed = new Set();
let inboxVersion = 0;
const redact = row => ({
    _id: row._id, chatId: row.chatId, senderId: row.senderId, createdAt: row.createdAt, isDeleted: true,
});
const redactReference = (row, id) => sameId(row.replyTo?._id, id) ? { ...row, replyTo: redact(row.replyTo) } : row;
const cancelRead = key => {
    reads.get(key)?.abort();
    reads.delete(key);
};
const cancelConversation = () => {
    for (const key of ['history', 'search', 'scheduled', 'pins']) cancelRead(key);
    removed.clear();
};
const beginRead = (key, chatId) => {
    cancelRead(key);
    const controller = new AbortController();
    reads.set(key, controller);
    const owner = getCurrentUserId();
    return {
        config: { signal: controller.signal },
        current: () => reads.get(key) === controller && getCurrentUserId() === owner &&
            (!chatId || sameId(useChatStore.getState().activeChat?._id, chatId)),
    };
};

const mergePage = (rows, live) => {
    const byId = new Map(rows.filter(m => !removed.has(m._id)).map(m => [
        m._id, removed.has(m.replyTo?._id) ? redactReference(m, m.replyTo._id) : m,
    ]));
    for (const m of live) {
        const saved = byId.get(m._id);
        if (!saved || !saved.updatedAt || !m.updatedAt || saved.updatedAt <= m.updatedAt) byId.set(m._id, m);
    }
    return sortMessagesByCreatedAt([...byId.values()]);
};

const useChatStore = create((set, get) => ({
    clearCachedHistory: () => { recent.clear(); clearPrivateCaches(); },
    connected: false,
    chats: [],
    activeChat: null,
    messages: [],
    replyingTo: null,
    messageSearchResults: [], searchCursor: null,
    isSearchingChatMessages: false,
    scheduledMessages: [],
    pinnedMessages: [],
    bookmarkCollections: [],
    typingUsers: {},
    onlineUsers: new Set(),
    searchQuery: '',
    isLoadingChats: false,
    isLoadingMessages: false,
    isLoadingScheduledMessages: false,
    isLoadingPinnedMessages: false,
    isLoadingBookmarkCollections: false,
    hasMoreMessages: false,
    currentPage: 1,
    error: null,

    // Fetch all chats for current user
    fetchChats: async (retry = true) => {
        cancelPrefetch();
        const startingVersion = inboxVersion;
        set({ isLoadingChats: true, error: null });
        const request = beginRead('inbox');
        try {
            if (offlineOwner() && !get().chats.length) {
                const saved = await readLocal('inbox');
                if (!request.current()) return [];
                if (saved && startingVersion === inboxVersion && !get().chats.length) {
                    set({ chats: saved, isLoadingChats: false });
                }
            }
            if (isOffline()) return set({ isLoadingChats: false });
            const { data } = await api.get('/chats', request.config);
            if (!request.current()) return [];
            // The server snapshot may predate a concurrent socket event.
            if (startingVersion !== inboxVersion && retry) return get().fetchChats(false);
            const { onlineUsers, chats: local } = get();
            const changed = startingVersion === inboxVersion ? null : new Map(local.map(c => [c._id, c]));
            const chats = (data.chats || []).map(chat => {
                const newer = changed?.get(chat._id);
                if (newer?.lastMessage?.createdAt > (chat.lastMessage?.createdAt || '')) {
                    return applyPresenceToChat(newer, onlineUsers);
                }
                return applyPresenceToChat(chat, onlineUsers);
            });
            const byId = new Map(chats.map(chat => [chat._id, chat]));
            const known = new Map(local.map(chat => [chat._id, membership(chat)]));
            for (const [id, entry] of recent) known.set(id, entry.members);
            for (const [id, members] of known) {
                const chat = byId.get(id);
                if (!chat || membership(chat) !== members) {
                    recent.delete(id);
                    evictDecryptedChat(id);
                }
            }
            const active = get().activeChat;
            const next = chats.find(chat => sameId(chat._id, active?._id));
            if (active && !next) get().setActiveChat(null);
            set({ chats, activeChat: next || null, isLoadingChats: false });
            rememberInbox(chats);
            prefetchRecent(chats, () => get().activeChat?._id);
        } catch (error) {
            if (!request.current()) return [];
            set({
                isLoadingChats: false,
                error: error.response?.data?.error || 'Failed to fetch chats'
            });
            console.error('Failed to fetch chats:', error);
        }
    },

    // Set active chat and load messages
    setActiveChat: async (chat) => {
        cancelConversation();
        const cached = readPage(chat);
        set({
            activeChat: chat,
            isLoadingMessages: false,
            isLoadingScheduledMessages: false,
            isLoadingPinnedMessages: false,
            isSearchingChatMessages: false,
            messages: cached,
            replyingTo: null,
            messageSearchResults: [], searchCursor: null,
            scheduledMessages: [],
            pinnedMessages: [],
            currentPage: 1,
            hasMoreMessages: false,
            error: null,
        });
        if (chat) {
            recordVisit(chat._id);
            if (isOffline()) return get().fetchMessages(chat._id, 1, cached);
            await Promise.allSettled([
                get().fetchMessages(chat._id, 1, cached),
                get().fetchScheduledMessages(chat._id),
                get().fetchPinnedMessages(chat._id),
            ]);
        }
    },

    // Fetch messages for a chat (paginated)
    fetchMessages: async (chatId, page = 1, cached = []) => {
        const snapshot = new Set(cached);
        set({ isLoadingMessages: true, error: null });
        const request = beginRead('history', chatId);
        try {
            const chat = get().activeChat;
            const saved = offlineOwner() && chat ? await readHistory(chat, page) : null;
            if (!request.current()) return [];
            if (saved && membership(get().activeChat) === saved.members) {
                for (const row of saved.rows) snapshot.add(row);
                set(state => ({
                    messages: mergePage(saved.rows, state.messages),
                    currentPage: page, hasMoreMessages: saved.hasMore,
                }));
            }
            if (isOffline()) return set({ isLoadingMessages: false, hasMoreMessages: !!saved?.hasMore });
            const data = await syncHistory(chatId, page, saved, request.config);
            if (!request.current()) return [];
            set((state) => ({
                // Remove stale snapshot rows absent from the authoritative page,
                // retaining real-time arrivals during the request.
                messages: mergePage(data.messages, state.messages.filter(m => !snapshot.has(m))),
                hasMoreMessages: data.pagination.hasMore,
                currentPage: page,
                isLoadingMessages: false,
            }));
            if (page === 1) cachePage(get().activeChat, get().messages);
            const rows = page === 1 ? get().messages.slice(-30) : mergePage(data.messages, []);
            rememberHistory(get().activeChat, page, rows, data.pagination.hasMore);
            const gone = new Set((saved?.rows || []).filter(row => !row.isDeleted &&
                (!data.pagination.hasMore || row.createdAt >= data.messages[0]?.createdAt) &&
                !data.messages.some(fresh => !fresh.isDeleted && fresh._id === row._id)
            ).map(row => row._id));
            if (gone.size) removeLocal(name => gone.has(name.split('/')[2]));
        } catch (error) {
            if (!request.current()) return [];
            if ([401,403,404].includes(error.response?.status)) {
                recent.delete(chatId);
                evictDecryptedChat(chatId);
                set({messages:[], pinnedMessages:[], scheduledMessages:[]});
            }
            set({
                isLoadingMessages: false,
                error: error.response?.data?.error || 'Failed to fetch messages'
            });
            console.error('Failed to fetch messages:', error);
        }
    },

    // Load more messages (infinite scroll)
    loadMoreMessages: async () => {
        const { activeChat, currentPage, hasMoreMessages, isLoadingMessages } = get();
        if (!activeChat || !hasMoreMessages || isLoadingMessages) return;
        await get().fetchMessages(activeChat._id, currentPage + 1);
    },

    fetchScheduledMessages: async (chatId) => {
        if (!chatId) {
            set({ scheduledMessages: [], isLoadingScheduledMessages: false });
            return [];
        }

        set({ isLoadingScheduledMessages: true });
        const request = beginRead('scheduled', chatId);
        try {
            const { data } = await api.get(`/messages/scheduled/${chatId}`, request.config);
            if (!request.current()) return [];
            const scheduledMessages = sortScheduledMessagesByDate(data.scheduledMessages || []);
            set({ scheduledMessages, isLoadingScheduledMessages: false });
            return scheduledMessages;
        } catch (error) {
            if (!request.current()) return [];
            set({ isLoadingScheduledMessages: false, scheduledMessages: [] });
            console.error('Failed to fetch scheduled messages:', error);
            return [];
        }
    },

    createScheduledMessage: async (payload) => {
        try {
            const {chatId, ...envelope} = payload;
            const { data } = await api.post('/security/letters/' + chatId, envelope);
            if (!sameId(get().activeChat?._id, data.scheduledMessage?.chatId)) return data.scheduledMessage;
            set((state) => ({
                scheduledMessages: sortScheduledMessagesByDate([
                    ...state.scheduledMessages.filter((message) => !sameId(message._id, data.scheduledMessage?._id)),
                    data.scheduledMessage,
                ]),
            }));
            toast.success('Message scheduled');
            return data.scheduledMessage;
        } catch (error) {
            const message = error.response?.data?.error || 'Failed to schedule message';
            toast.error(message);
            throw error;
        }
    },

    deleteScheduledMessage: async (scheduledMessageId) => {
        try {
            await api.delete(`/messages/scheduled/${scheduledMessageId}`);
            set((state) => ({
                scheduledMessages: state.scheduledMessages.filter((message) => !sameId(message._id, scheduledMessageId)),
            }));
            toast.success('Scheduled message removed');
        } catch (error) {
            const message = error.response?.data?.error || 'Failed to remove scheduled message';
            toast.error(message);
            throw error;
        }
    },

    updateScheduledMessage: async (scheduledMessageId, payload) => {
        try {
            const { data } = await api.patch(`/messages/scheduled/${scheduledMessageId}`, payload);
            if (!sameId(get().activeChat?._id, data.scheduledMessage?.chatId)) return data.scheduledMessage;
            set((state) => ({
                scheduledMessages: sortScheduledMessagesByDate([
                    ...state.scheduledMessages.filter((message) => !sameId(message._id, scheduledMessageId)),
                    data.scheduledMessage,
                ]),
            }));
            toast.success('Scheduled message updated');
            return data.scheduledMessage;
        } catch (error) {
            const message = error.response?.data?.error || 'Failed to update scheduled message';
            toast.error(message);
            throw error;
        }
    },

    removeScheduledMessageFromQueue: (scheduledMessageId) => {
        if (!scheduledMessageId) return;
        set((state) => ({
            scheduledMessages: state.scheduledMessages.filter((message) => !sameId(message._id, scheduledMessageId)),
        }));
    },

    fetchPinnedMessages: async (chatId) => {
        if (!chatId) {
            set({ pinnedMessages: [], isLoadingPinnedMessages: false });
            return [];
        }

        set({ isLoadingPinnedMessages: true });
        const request = beginRead('pins', chatId);
        try {
            const { data } = await api.get(`/messages/pins/${chatId}`, request.config);
            if (!request.current()) return [];
            const pinnedMessages = sortPinnedMessagesByDate(data.pinnedMessages || []);
            set({ pinnedMessages, isLoadingPinnedMessages: false });
            return pinnedMessages;
        } catch (error) {
            if (!request.current()) return [];
            set({ isLoadingPinnedMessages: false, pinnedMessages: [] });
            console.error('Failed to fetch pinned messages:', error);
            return [];
        }
    },

    fetchBookmarkCollections: async () => {
        set({ isLoadingBookmarkCollections: true });
        try {
            const { data } = await api.get('/bookmarks');
            const bookmarkCollections = sortBookmarkCollections(data.collections || []);
            set({ bookmarkCollections, isLoadingBookmarkCollections: false });
            return bookmarkCollections;
        } catch (error) {
            set({ isLoadingBookmarkCollections: false });
            toast.error(error.response?.data?.error || 'Failed to load bookmark collections');
            throw error;
        }
    },

    createBookmarkCollection: async ({ name, color }) => {
        try {
            const { data } = await api.post('/bookmarks', { name, color });
            set((state) => ({
                bookmarkCollections: sortBookmarkCollections([
                    data.collection,
                    ...state.bookmarkCollections.filter((collection) => !sameId(collection._id, data.collection?._id)),
                ]),
            }));
            toast.success('Collection created');
            return data.collection;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to create collection');
            throw error;
        }
    },

    updateBookmarkCollection: async (collectionId, payload) => {
        try {
            const { data } = await api.patch(`/bookmarks/${collectionId}`, payload);
            set((state) => ({
                bookmarkCollections: sortBookmarkCollections(
                    state.bookmarkCollections.map((collection) =>
                        sameId(collection._id, collectionId) ? data.collection : collection
                    )
                ),
            }));
            toast.success('Collection updated');
            return data.collection;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update collection');
            throw error;
        }
    },

    deleteBookmarkCollection: async (collectionId) => {
        try {
            await api.delete(`/bookmarks/${collectionId}`);
            set((state) => ({
                bookmarkCollections: state.bookmarkCollections.filter((collection) => !sameId(collection._id, collectionId)),
            }));
            toast.success('Collection deleted');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to delete collection');
            throw error;
        }
    },

    toggleMessageInBookmarkCollection: async (collectionId, messageId) => {
        try {
            const { data } = await api.post(`/bookmarks/${collectionId}/messages`, { messageId });
            set((state) => ({
                bookmarkCollections: sortBookmarkCollections(
                    state.bookmarkCollections.map((collection) =>
                        sameId(collection._id, collectionId) ? data.collection : collection
                    )
                ),
            }));
            toast.success(data.saved ? 'Saved to collection' : 'Removed from collection');
            return data.collection;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update collection');
            throw error;
        }
    },

    // Create or find 1-on-1 chat
    createChat: async (participantId) => {
        set({ error: null });
        try {
            const { data } = await api.post('/chats/create', { participantId });
            const hydratedChat = applyPresenceToChat(data.chat, get().onlineUsers);
            set((state) => ({
                chats: upsertChat(state.chats, hydratedChat),
            }));
            await get().setActiveChat(hydratedChat);
            return hydratedChat;
        } catch (error) {
            const msg = error.response?.data?.error || 'Failed to create chat';
            set({ error: msg });
            console.error('Failed to create chat:', error);
            throw error;
        }
    },

    ensureSavedMessagesChat: async () => {
        set({ error: null });
        try {
            const { data } = await api.post('/chats/saved');
            const hydratedChat = applyPresenceToChat(data.chat, get().onlineUsers);

            set((state) => ({
                chats: upsertChat(state.chats, hydratedChat),
            }));

            return hydratedChat;
        } catch (error) {
            const msg = error.response?.data?.error || 'Failed to open Saved Messages';
            set({ error: msg });
            toast.error(msg);
            throw error;
        }
    },

    openSavedMessages: async () => {
        const hydratedChat = await get().ensureSavedMessagesChat();
        await get().setActiveChat(hydratedChat);
        return hydratedChat;
    },

    // Add message (from socket or API)
    addMessage: (message) => {
        if (!message?._id || received.has(message._id) || removed.has(message._id)) return false;
        received.add(message._id);
        if (recent.has(message.chatId)) revisePages((rows,id) =>
            id === message.chatId ? mergePage([message],rows) : rows);
        inboxVersion++;
        if (received.size > 5000) received.delete(received.values().next().value);
        const existing = get().chats.find(c => sameId(c._id, message.chatId));
        const alreadyListed = sameId(existing?.lastMessage?._id, message._id);
        if (get().messages.some(m => sameId(m._id, message._id))) return false;
        set((state) => {
            const currentUserId = getCurrentUserId();
            const isActiveChatMessage = sameId(state.activeChat?._id, message.chatId);
            const senderId = message.senderId?._id || message.senderId;
            const isOwnMessage = sameId(senderId, currentUserId);
            const nextMessages = isActiveChatMessage ? mergePage([message], state.messages) : state.messages;

            const updatedChats = sortChatsByUpdatedAt(
                state.chats.map((chat) => {
                    if (!sameId(chat._id, message.chatId)) {
                        return chat;
                    }

                    if (alreadyListed) return chat;
                    const previewChat = chat.lastMessage?.createdAt > message.createdAt
                        ? chat : updateChatPreviewWithMessage(chat, message);
                    if (isOwnMessage) {
                        return previewChat;
                    }

                    const nextUnread = (chat.unreadCount?.[currentUserId] || 0) + 1;
                    return withUnreadCount(previewChat, currentUserId, nextUnread);
                })
            );

            return {
                messages: nextMessages,
                chats: updatedChats,
                activeChat: updatedChats.find(c => sameId(c._id, state.activeChat?._id)) || state.activeChat,
                messageSearchResults: state.messageSearchResults.map((entry) =>
                    sameId(entry._id, message._id) ? message : entry
                ),
            };
        });
        if (!recent.has(message.chatId) && get().activeChat?._id === message.chatId) {
            cachePage(get().activeChat, get().messages);
        }
        if (offlineOwner()) {
            cancelPrefetch();
            rememberInbox(get().chats);
            const active = get().activeChat;
            if (active?._id === message.chatId) {
                rememberHistory(active, 1, get().messages.slice(-30), get().hasMoreMessages || get().messages.length > 30);
            } else if (existing && eligible(message)) {
                const owner = offlineOwner();
                readHistory(existing, 1).then(saved => {
                    if (owner !== offlineOwner() || !saved || removed.has(message._id) ||
                        get().chats.find(chat => chat._id === message.chatId)?.lastMessage?._id !== message._id) return;
                    const rows = mergePage([message], saved.rows);
                    rememberHistory(existing, 1, rows.slice(-30), saved.hasMore || rows.length > 30);
                });
            }
            prefetchRecent(get().chats, () => get().activeChat?._id);
        }
        return !alreadyListed;
    },

    // Update message (edit, reaction, status)
    updateMessage: (updatedMessage) => {
        if (removed.has(updatedMessage._id)) return;
        revisePages(rows => rows.map(row => row._id === updatedMessage._id ? updatedMessage :
            row.replyTo?._id === updatedMessage._id ? {...row,replyTo:updatedMessage} : row));
        inboxVersion++;
        set((state) => {
            const shouldSyncPinnedBoard =
                sameId(state.activeChat?._id, updatedMessage.chatId) ||
                state.pinnedMessages.some((message) => sameId(message._id, updatedMessage._id));

            return {
                messages: state.messages.map((m) =>
                    m._id === updatedMessage._id ? updatedMessage : m
                ),
                messageSearchResults: state.messageSearchResults.map((m) =>
                    m._id === updatedMessage._id ? updatedMessage : m
                ),
                pinnedMessages: shouldSyncPinnedBoard
                    ? (updatedMessage.isPinned
                        ? sortPinnedMessagesByDate([
                            ...state.pinnedMessages.filter((message) => !sameId(message._id, updatedMessage._id)),
                            updatedMessage,
                        ])
                        : state.pinnedMessages.filter((message) => !sameId(message._id, updatedMessage._id)))
                    : state.pinnedMessages,
                chats: state.chats.map((chat) => updateChatLastMessageIfMatching(chat, updatedMessage)),
                activeChat: updateChatLastMessageIfMatching(state.activeChat, updatedMessage),
            };
        });
        rememberInbox(get().chats);
        if (get().activeChat?._id === updatedMessage.chatId) {
            rememberHistory(get().activeChat, 1, get().messages.slice(-30), get().hasMoreMessages || get().messages.length > 30);
        }
    },

    markViewOnceOpened: (chatId, messageId, view) => {
        const apply = row => {
            if (row?._id !== messageId || !row.viewOnce?.enabled) return row;
            const {views = [], hasViewed} = row.viewOnce;
            if (view) {
                if (views.some(item => sameId(item.userId, view.userId))) return row;
                return {...row, viewOnce:{...row.viewOnce, views:[...views, view]}};
            }
            return hasViewed ? row : {...row, viewOnce:{...row.viewOnce, hasViewed:true}};
        };
        const preview = chat => chat?.lastMessage?._id === messageId
            ? {...chat, lastMessage:apply(chat.lastMessage)} : chat;
        revisePages((rows,id) => id === chatId ? rows.map(apply) : rows);
        inboxVersion++;
        set(state => ({
            messages:state.messages.map(apply),
            chats:state.chats.map(preview),
            activeChat:preview(state.activeChat),
        }));
    },

    openViewOnceMessage: async (messageId) => {
        try {
            const { data } = await api.post(`/messages/${messageId}/view-once/open`);
            if (data.message) {
                get().updateMessage(data.message);
            }
            return data;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to open protected media');
            throw error;
        }
    },

    fetchMessageInfo: async (messageId) => {
        try {
            const { data } = await api.get(`/messages/${messageId}/info`);
            return data.messageInfo;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to load message info');
            throw error;
        }
    },

    // Delete message
    removeMessage: (messageId, type = 'me') => {
        removed.add(messageId);
        cancelPrefetch();
        evictDecryptedMessage(messageId);
        inboxVersion++;
        const clean = rows => rows
            .filter(row => type === 'everyone' || row._id !== messageId)
            .map(row => row._id === messageId ? redact(row) : redactReference(row, messageId));
        revisePages(clean);
        const preview = chat => chat?.lastMessage?._id === messageId
            ? { ...chat, lastMessage: type === 'everyone' ? redact(chat.lastMessage) : null }
            : chat;
        set(state => ({
            messages: clean(state.messages),
            messageSearchResults: clean(state.messageSearchResults),
            pinnedMessages: clean(state.pinnedMessages.filter(row => row._id !== messageId)),
            scheduledMessages: state.scheduledMessages.map(row => redactReference(row, messageId)),
            replyingTo: state.replyingTo?._id === messageId ? null : state.replyingTo,
            chats: state.chats.map(preview),
            activeChat: preview(state.activeChat),
        }));
        rememberInbox(get().chats);
        if (get().activeChat) rememberHistory(get().activeChat, 1, get().messages.slice(-30), get().hasMoreMessages || get().messages.length > 30);
    },

    // Mark messages as seen
    markAsSeen: async (chatId) => {
        try {
            const latest = get().messages.at(-1)?._id;
            if (!latest || !sameId(get().activeChat?._id, chatId)) return;
            await api.patch('/messages/seen', { chatId, through: latest });
            if (!sameId(get().activeChat?._id, chatId) || get().messages.at(-1)?._id !== latest) return;
            get().clearUnread(chatId);
        } catch (error) {
            console.error('Failed to mark as seen:', error);
        }
    },

    clearUnread: chatId => {
        inboxVersion++;
        set(state => ({
            chats: state.chats.map(c => sameId(c._id, chatId) ? withUnreadCount(c, getCurrentUserId(), 0) : c),
            activeChat: sameId(state.activeChat?._id, chatId) ? withUnreadCount(state.activeChat, getCurrentUserId(), 0) : state.activeChat,
        }));
    },

    applyReceipt: (chatId, ids = [], status) => {
        const keys = new Set(ids);
        const apply = m => m && keys.has(m._id) && m.status !== 'seen' ? { ...m, status } : m;
        revisePages((rows,id) => id === chatId ? rows.map(apply) : rows);
        const preview = c => sameId(c?._id, chatId) ? { ...c, lastMessage: apply(c.lastMessage) } : c;
        set(state => ({
            messages: state.messages.map(apply),
            chats: state.chats.map(preview),
            activeChat: preview(state.activeChat),
        }));
    },

    // Toggle pin chat
    togglePin: async (chatId) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/pin`);
            const userId = getCurrentUserId();
            set((state) => ({
                chats: state.chats.map((chat) =>
                    chat._id === chatId
                        ? { ...chat, pinnedBy: toggleUserInIdList(chat.pinnedBy, userId, data.pinned) }
                        : chat
                ),
                activeChat: state.activeChat?._id === chatId
                    ? { ...state.activeChat, pinnedBy: toggleUserInIdList(state.activeChat.pinnedBy, userId, data.pinned) }
                    : state.activeChat,
            }));
        } catch (error) {
            toast.error(error.response?.data?.error || 'Could not update pinned chats');
        }
    },

    toggleArchiveChat: async (chatId) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/archive`);
            const userId = getCurrentUserId();
            set((state) => ({
                chats: state.chats.map((chat) => {
                    if (chat._id !== chatId) return chat;
                    return {
                        ...chat,
                        archivedBy: toggleUserInIdList(chat.archivedBy, userId, data.archived),
                    };
                }),
                activeChat: state.activeChat?._id === chatId
                    ? {
                        ...state.activeChat,
                        archivedBy: toggleUserInIdList(state.activeChat.archivedBy, userId, data.archived),
                    }
                    : state.activeChat,
            }));
            toast.success(data.archived ? 'Chat archived' : 'Chat moved back to inbox');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update chat archive');
        }
    },

    historyCleared: chatId => {
        cancelPrefetch();
        recent.delete(chatId);
        set(state => ({chats:state.chats.map(chat => chat._id === chatId ? {...chat, lastMessage:null} : chat)}));
        rememberInbox(get().chats);
        evictDecryptedChat(chatId);
        const active = get().activeChat;
        if (active?._id === chatId) get().setActiveChat(active);
        get().fetchChats();
    },

    clearHistory: async chatId => {
        await api.delete('/chats/'+chatId+'/history');
        get().historyCleared(chatId);
    },

    // Delete chat
    deleteChat: async (chatId) => {
        try {
            await api.delete(`/chats/${chatId}`);
            cancelPrefetch();
            recent.delete(chatId);
            evictDecryptedChat(chatId);
            set((state) => ({
                chats: state.chats.filter((c) => c._id !== chatId),
                activeChat: state.activeChat?._id === chatId ? null : state.activeChat,
                messages: state.activeChat?._id === chatId ? [] : state.messages,
            }));
            rememberInbox(get().chats);
        } catch (error) {
            throw error;
        }
    },

    // Add user to group
    addToGroup: async (chatId, userId, username) => {
        try {
            const { data } = await api.put('/chats/group/add', { chatId, userId, username });
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('User added to group');
            return data.chat;
        } catch (error) {
            console.error('Failed to add to group:', error);
            toast.error(error.response?.data?.error || 'Failed to add user');
            throw error;
        }
    },

    removeFromGroup: async (chatId, userId) => {
        try {
            const { data } = await api.delete(`/chats/${chatId}/members/${userId}`);
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('Member removed from group');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to remove member');
            throw error;
        }
    },

    updateGroupMemberRole: async (chatId, userId, role) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/members/${userId}/role`, { role });
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success(role === 'admin' ? 'Member promoted to admin' : 'Admin changed to member');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update member role');
            throw error;
        }
    },

    updateGroupProfile: async (chatId, payload) => {
        try {
            const config = payload instanceof FormData
                ? { headers: { 'Content-Type': 'multipart/form-data' } }
                : undefined;
            const { data } = await api.patch(`/chats/${chatId}/profile`, payload, config);
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('Group updated');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update group');
            throw error;
        }
    },

    updateGroupSettings: async (chatId, payload) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/group-settings`, payload);
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('Group settings updated');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update group settings');
            throw error;
        }
    },

    createInviteLink: async (chatId) => {
        try {
            const { data } = await api.post(`/chats/${chatId}/invite-links`);
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('Invite link created');
            return data;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to create invite link');
            throw error;
        }
    },

    revokeInviteLink: async (chatId, code) => {
        try {
            const { data } = await api.delete(`/chats/${chatId}/invite-links/${code}`);
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success('Invite link revoked');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to revoke invite link');
            throw error;
        }
    },

    getInviteInfo: async (codeOrUrl, { silent = false } = {}) => {
        try {
            const inviteCode = extractInviteCode(codeOrUrl);
            const { data } = await api.get(`/chats/invite/${inviteCode}`);
            return data.invite;
        } catch (error) {
            if (!silent) {
                toast.error(error.response?.data?.error || 'Failed to load invite');
            }
            throw error;
        }
    },

    joinGroupViaInvite: async (codeOrUrl) => {
        try {
            const inviteCode = extractInviteCode(codeOrUrl);
            const { data } = await api.post(`/chats/invite/${inviteCode}/join`);
            const currentUserId = getCurrentUserId();
            const userIsParticipant = (data.chat?.participants || []).some((participant) =>
                sameId(participant?._id || participant, currentUserId)
            );

            if (data.chat && (data.joined || userIsParticipant)) {
                set((state) => replaceChatEverywhere(state, data.chat));
            }

            if (data.joined && data.chat) {
                await get().setActiveChat(data.chat);
                toast.success('Joined group');
            } else if (data.pending) {
                toast.success('Join request sent');
            }

            return data;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to join group');
            throw error;
        }
    },

    reviewJoinRequest: async (chatId, userId, action) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/join-requests`, { userId, action });
            set((state) => replaceChatEverywhere(state, data.chat));
            toast.success(action === 'accept' ? 'Member approved' : 'Request rejected');
            return data.chat;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to review join request');
            throw error;
        }
    },

    // Typing indicators
    setTyping: (chatId, userId) => {
        if (typingTimeouts[chatId]) {
            clearTimeout(typingTimeouts[chatId]);
        }
        typingTimeouts[chatId] = setTimeout(() => {
            get().clearTyping(chatId);
        }, 3000);

        set((state) => ({
            typingUsers: { ...state.typingUsers, [chatId]: userId },
        }));
    },

    clearTyping: (chatId) => {
        if (typingTimeouts[chatId]) {
            clearTimeout(typingTimeouts[chatId]);
            delete typingTimeouts[chatId];
        }

        set((state) => {
            const { [chatId]: _, ...rest } = state.typingUsers;
            return { typingUsers: rest };
        });
    },

    // Online status
    setUserOnline: (userId) => {
        set((state) => {
            const newSet = new Set(state.onlineUsers);
            newSet.add(userId);
            return {
                onlineUsers: newSet,
                chats: state.chats.map((chat) => applyPresenceToChat(chat, newSet, userId, true)),
                activeChat: applyPresenceToChat(state.activeChat, newSet, userId, true),
            };
        });
    },

    setOnlineUsers: (userIds = []) => {
        const onlineUsers = new Set(userIds);
        set((state) => ({
            onlineUsers,
            chats: state.chats.map((chat) => applyPresenceToChat(chat, onlineUsers)),
            activeChat: applyPresenceToChat(state.activeChat, onlineUsers),
        }));
    },

    setUserOffline: (userId, lastSeen = null) => {
        set((state) => {
            const newSet = new Set(state.onlineUsers);
            newSet.delete(userId);
            return {
                onlineUsers: newSet,
                chats: state.chats.map((chat) => applyPresenceToChat(chat, newSet, userId, false, lastSeen)),
                activeChat: applyPresenceToChat(state.activeChat, newSet, userId, false, lastSeen),
            };
        });
    },

    // Search
    setSearchQuery: (query) => set({ searchQuery: query }),

    setReplyingTo: (message) => set({ replyingTo: message }),

    clearReplyingTo: () => set({ replyingTo: null }),

    searchChatMessages: async (chatId, params = {}) => {
        if (!chatId) return [];

        set({ isSearchingChatMessages: true });
        const request = beginRead('search', chatId);
        try {
            const searchParams = new URLSearchParams();
            Object.entries(params).forEach(([key, value]) => {
                if (value !== undefined && value !== null && `${value}`.trim() !== '') {
                    searchParams.set(key, value);
                }
            });

            const { data } = await api.get(`/messages/${chatId}/search?${searchParams.toString()}`, request.config);
            if (!request.current()) return [];
            set(state => ({
                messageSearchResults: params.before ? [...state.messageSearchResults, ...data.results] : data.results || [],
                isSearchingChatMessages: false,
                searchCursor: data.next || null,
            }));
            return data.results || [];
        } catch (error) {
            if (!request.current()) return [];
            set({ isSearchingChatMessages: false });
            toast.error(error.response?.data?.error || 'Failed to search messages');
            throw error;
        }
    },

    clearChatSearch: () => {
        cancelRead('search');
        set({ messageSearchResults: [], searchCursor: null, isSearchingChatMessages: false });
    },

    insertMessageIfMissing: (message) => {
        if (!message) return;
        set((state) => {
            if (!sameId(state.activeChat?._id, message.chatId)) {
                return state;
            }

            const exists = state.messages.some((entry) => sameId(entry._id, message._id));
            if (exists) {
                return state;
            }

            return {
                messages: sortMessagesByCreatedAt([...state.messages, message]),
            };
        });
    },

    respondToRequest: async (chatId, action) => {
        try {
            const { data } = await api.patch(`/chats/${chatId}/request`, { action });
            set((state) => {
                const chats = action === 'reject'
                    ? state.chats.filter((chat) => chat._id !== chatId)
                    : state.chats.map((chat) => chat._id === chatId ? data.chat : chat);

                return {
                    chats,
                    activeChat: action === 'reject'
                        ? (state.activeChat?._id === chatId ? null : state.activeChat)
                        : (state.activeChat?._id === chatId ? data.chat : state.activeChat),
                    messages: action === 'reject' && state.activeChat?._id === chatId ? [] : state.messages,
                };
            });
            return data.chat;
        } catch (error) {
            throw error;
        }
    },

    createPoll: async (chatId, question, options) => {
        let clientMessageId;
        try {
            const poll = options.map(text => ({optionId:crypto.randomUUID(), text}));
            const payload = await encryptChat(chatId,question,null,undefined,{poll});
            clientMessageId = payload.clientMessageId;
            const body = { text: question, poll, inline: true, once: false };
            stageSentContent(chatId, clientMessageId, body);
            const { data } = await api.post('/security/letters/' + chatId, payload);
            primeChat(data.message, body, payload);
            get().addMessage(data.message);
            return data.message;
        } catch (error) {
            if (clientMessageId && error.response?.status >= 400 && error.response.status < 500) {
                unstageSentContent(chatId, clientMessageId);
            }
            toast.error(error.response?.data?.error || error.message || 'Failed to create poll');
            throw error;
        }
    },

    votePoll: async (messageId, optionId) => {
        try {
            const { data } = await api.post(`/messages/poll/${messageId}/vote`, { optionId });
            get().updateMessage(data.message);
            return data.message;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to vote on poll');
            throw error;
        }
    },

    toggleStarMessage: async (messageId) => {
        try {
            const { data } = await api.post(`/messages/${messageId}/star`);
            get().updateMessage(data.message);
            toast.success(data.starred ? 'Message starred' : 'Message unstarred');
            return data.message;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update starred message');
            throw error;
        }
    },

    togglePinMessage: async (messageId) => {
        try {
            const { data } = await api.post(`/messages/${messageId}/pin`);
            get().updateMessage(data.message);
            toast.success(data.pinned ? 'Message pinned' : 'Message unpinned');
            return data.message;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to update pinned message');
            throw error;
        }
    },

    forwardMessage: async (messageId, chatId) => {
        try {
            const { data } = await api.post(`/messages/${messageId}/forward`, { chatId });
            get().addMessage(data.message);
            toast.success('Message forwarded');
            return data.message;
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to forward message');
            throw error;
        }
    },

    // Filtered chats
    getFilteredChats: () => {
        const { chats, searchQuery } = get();
        if (!searchQuery) return chats;
        return chats.filter((chat) =>
            (chat.participants || []).some((p) =>
                p &&
                (p.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                    p.username?.toLowerCase().includes(searchQuery.toLowerCase()))
            )
        );
    },
}));

useAuthStore.subscribe((next, previous) => {
    if (next.user?._id !== previous.user?._id ||
        String(next.user?.blockedUsers || []) !== String(previous.user?.blockedUsers || [])) recent.clear();
    if (next.user?._id === previous.user?._id) return;
    cancelPrefetch();
    cancelConversation();
    cancelRead('inbox');
    received.clear();
    Object.values(typingTimeouts).forEach(clearTimeout);
    useChatStore.setState(useChatStore.getInitialState(), true);
});

export default useChatStore;
