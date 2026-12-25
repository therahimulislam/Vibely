// Socket.io connection hook with event handling

import { useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import useAuthStore from '../store/useAuthStore';
import useChatStore from '../store/useChatStore';
import useCallStore from '../store/useCallStore';
import useStatusStore from '../store/useStatusStore';
import useReminderStore from '../store/useReminderStore';
import useOutbox from '../store/useOutbox';
import { API_URL, refreshAccess, endSession } from '../api/axios';
import { normalizeSocketUrl } from '../utils/env';
import { getSharedAudioContext } from '../utils/audio';

const SOCKET_URL = normalizeSocketUrl(import.meta.env.VITE_SOCKET_URL, API_URL);

let socketInstance = null;
let renewTimer;
let retryTimer;
let listenersBound = false;

const sameId = (left, right) => String(left || '') === String(right || '');

const getNotificationSettings = (chatId) => {
    const preferences = useAuthStore.getState().user?.preferences || {};
    const saved = (preferences.chatNotifications || []).find((entry) => sameId(entry.chatId, chatId));

    return {
        mutedUntil: null,
        mentionsOnly: false,
        sound: 'default',
        desktop: false,
        ...(saved || {}),
    };
};

const isMuted = (settings) => {
    if (!settings?.mutedUntil) return false;
    const mutedUntil = new Date(settings.mutedUntil);
    return !Number.isNaN(mutedUntil.getTime()) && mutedUntil.getTime() > Date.now();
};

const getIncomingMessagePreview = (message) => {
    if (!message) return 'New message';
    if (message.viewOnce?.enabled) {
        return message.type === 'sealed' ? 'View once media' : message.type === 'video' ? 'View once video' : 'View once photo';
    }
    if (message.type === 'poll') return `Poll: ${message.poll?.question || 'New poll'}`;
    if (message.type === 'audio') return 'Voice message';
    if (message.type === 'video') return message.text || 'Video';
    if (message.type === 'image') return message.text || 'Photo';
    if (message.type === 'document') return message.fileName || 'Document';
    return message.text || 'New message';
};

const shouldNotifyForMessage = (message, currentUser, settings) => {
    if (!currentUser || !message) return false;

    const senderId = message.senderId?._id || message.senderId;
    if (sameId(senderId, currentUser._id)) return false;
    if (isMuted(settings)) return false;

    if (settings.mentionsOnly && message.chatId?.isGroup !== false) {
        const normalizedText = `${message.text || ''}`.toLowerCase();
        const normalizedUsername = `${currentUser.username || ''}`.toLowerCase();
        if (!normalizedUsername || !normalizedText.includes(`@${normalizedUsername}`)) {
            return false;
        }
    }

    const activeChatId = useChatStore.getState().activeChat?._id;
    const isVisible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
    const isCurrentChat = sameId(activeChatId, message.chatId || message.chatId?._id || '');

    return !(isVisible && isCurrentChat);
};

const playNotificationTone = () => {
    const audioContext = getSharedAudioContext();
    if (!audioContext) return;

    try {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();

        oscillator.type = 'sine';
        oscillator.frequency.value = 880;
        gainNode.gain.value = 0.03;

        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);

        const now = audioContext.currentTime;
        oscillator.start(now);
        oscillator.stop(now + 0.12);
    } catch (error) {
        console.error('Notification tone failed:', error);
    }
};

const notifyIncomingMessage = ({ message, chatId }) => {
    const currentUser = useAuthStore.getState().user;
    const settings = getNotificationSettings(chatId);
    if (!shouldNotifyForMessage({ ...message, chatId }, currentUser, settings)) {
        return;
    }

    const hidden = currentUser.hidePreviews !== false || message.type === 'sealed';
    const senderName = hidden ? 'Vibely' : message.senderId?.name || 'New message';
    const preview = hidden ? 'New message' : getIncomingMessagePreview(message);

    toast.success(`${senderName}: ${preview}`);

    if (settings.sound !== 'silent') {
        playNotificationTone();
    }

    if (settings.desktop && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(senderName, {
            body: preview,
            icon: hidden ? '/icons/vibely.svg' : message.senderId?.avatar || '/icons/vibely.svg',
        });
    }
};

export const getSocket = () => socketInstance;

const bindSocketListeners = () => {
    if (!socketInstance || listenersBound) return;

    const socket = socketInstance;
    let connectedBefore = useAuthStore.getState().restoredOffline;
    const renew = async () => {
        if (socket !== socketInstance) return;
        clearTimeout(retryTimer);
        try {
            await refreshAccess();
            if (socket === socketInstance && !socket.connected) socket.connect();
        } catch {
            if (socket === socketInstance) retryTimer = setTimeout(renew, 5000);
        }
    };
    renewTimer = setInterval(renew, 12 * 60 * 1000);
    socket.on('connect', async () => {
        useOutbox.getState().connect(socket);
        if (connectedBefore) {
            window.dispatchEvent(new Event('vibely:history-links'));
            const chatId = useChatStore.getState().activeChat?._id;
            await useChatStore.getState().fetchChats();
            if (socket !== socketInstance) return;
            const state = useChatStore.getState();
            if (chatId && state.activeChat?._id === chatId) state.setActiveChat(state.activeChat);
            useStatusStore.getState().fetchStatuses();
        }
        connectedBefore = true;
    });
    socket.on('disconnect', reason => {
        useOutbox.getState().disconnect();
        useChatStore.getState().setOnlineUsers([]);
        if (reason === 'io server disconnect' && useAuthStore.getState().isAuthenticated) {
            retryTimer = setTimeout(() => { if (socket === socketInstance && !socket.connected) socket.connect(); }, 3000);
        }
    });
    socket.on('connect_error', err => {
        connectedBefore = true;
        if (err.data?.code === 'TOKEN_EXPIRED') renew();
        if (err.data?.code === 'SERVICE_UNAVAILABLE') {
            retryTimer = setTimeout(() => { if (socket === socketInstance) socket.connect(); }, 5000);
        }
        if (['SESSION_REVOKED', 'INVALID_TOKEN'].includes(err.data?.code)) endSession();
    });
    socket.on('tokenExpired', renew);
    socket.on('sessionRevoked', endSession);
    socket.on('requestAccepted', ({name,username}) => {
        toast.success(name+' (@'+username+') accepted your request');
    });
    socket.on('historyCleared', ({chatId}) => useChatStore.getState().historyCleared(chatId));
    socket.on('chatsChanged', () => {
        useChatStore.getState().clearCachedHistory();
        useChatStore.getState().fetchChats();
    });
    socket.on('historyLinksChanged', () => window.dispatchEvent(new Event('vibely:history-links')));
    socket.on('privacyChanged', data => useAuthStore.getState().updateUser(data));
    socket.on('blocksChanged', data => useAuthStore.getState().updateUser(data));
    socket.on('receiveMessage', ({ message, chatId }) => {
        socket.emit('delivered', { chatId, messageIds: [message._id] });
        const chatStore = useChatStore.getState();
        const fresh = chatStore.addMessage(message);
        if (!chatStore.chats.some(chat => sameId(chat._id, chatId))) chatStore.fetchChats();
        if (fresh) notifyIncomingMessage({ message, chatId });
    });
    socket.on('messageDelivered', ({ chatId, messageId }) => {
        useChatStore.getState().applyReceipt(chatId, [messageId], 'delivered');
    });
    socket.on('viewOnceOpened', ({ chatId, messageId, view }) => {
        useChatStore.getState().markViewOnceOpened(chatId, messageId, view);
    });
    socket.on('readSync', ({ chatId, through }) => {
        const state = useChatStore.getState();
        if (state.chats.some(c => c._id === chatId && c.lastMessage?._id === through)) state.clearUnread(chatId);
    });

    socketInstance.on('messageSent', ({ message, scheduledMessageId, tempId }) => {
        if (tempId) useOutbox.getState().remove(tempId);
        const chatStore = useChatStore.getState();
        const knownChat = (chatStore.chats || []).some((chat) => sameId(chat._id, message.chatId));
        chatStore.addMessage(message);
        if (!knownChat) {
            chatStore.fetchChats().catch(() => { });
        }
        if (scheduledMessageId) {
            useChatStore.getState().removeScheduledMessageFromQueue(scheduledMessageId);
        }
    });

    socketInstance.on('messageUpdated', ({ message }) => {
        useChatStore.getState().updateMessage(message);
    });

    socketInstance.on('messageDeleted', ({ messageId, type = 'me' }) => {
        useChatStore.getState().removeMessage(messageId, type);
    });

    socketInstance.on('messagesSeen', ({ chatId, ids }) => {
        useChatStore.getState().applyReceipt(chatId, ids, 'seen');
    });

    socketInstance.on('messageError', ({ error }) => {
        if (error) {
            toast.error(error);
        }
    });

    socketInstance.on('userTyping', ({ chatId, userId }) => {
        useChatStore.getState().setTyping(chatId, userId);
    });

    socketInstance.on('userStopTyping', ({ chatId }) => {
        useChatStore.getState().clearTyping(chatId);
    });

    socketInstance.on('onlineUsers', ({ userIds = [] }) => {
        useChatStore.getState().setOnlineUsers(userIds);
    });

    socketInstance.on('userOnline', ({ userId }) => {
        useChatStore.getState().setUserOnline(userId);
    });

    socketInstance.on('userOffline', ({ userId, lastSeen }) => {
        useChatStore.getState().setUserOffline(userId, lastSeen);
    });

    socketInstance.on('incomingCall', (payload) => {
        useCallStore.getState().receiveCall(payload);
        if (!payload?.isGroupCall && payload?.callId) {
            socket.emit('callReceived', { callId: payload.callId });
        }
    });

    socketInstance.on('callRinging', ({ callId }) => {
        const call = useCallStore.getState();
        if (call.isCalling && call.callId === callId) {
            call.setCallState('ringing');
        }
    });

    socketInstance.on('callStatus', ({ callId, state }) => {
        const call = useCallStore.getState();
        if (call.isCalling && call.callId === callId && state) {
            call.setCallState(state);
        }
    });

    socketInstance.on('mediaToggled', ({ callId, chatId, userId, type, enabled }) => {
        const call = useCallStore.getState();
        if (call.callMode === 'group' ? chatId !== call.chatId : !callId || callId !== call.callId) return;
        call.setParticipantMediaState(userId, type, enabled);
    });

    socketInstance.on('callError', ({ error }) => {
        if (error) {
            toast.error(error);
        }
    });

    socketInstance.on('status:updated', () => {
        useStatusStore.getState().fetchStatuses();
    });

    socketInstance.on('status:viewed', (payload) => {
        useStatusStore.getState().applySeenUpdate(payload);
    });

    const planAlert = text => ({chatId}) => {
        if (isMuted(getNotificationSettings(chatId))) return;
        toast(text, { duration: 6000, id: 'plan-' + chatId });
    };
    socketInstance.on('planReminder', planAlert('A group plan is coming up.'));
    socketInstance.on('followedPlanChanged', planAlert('A plan you follow has changed. Check Catch up for details.'));
    socketInstance.on('reminderDue', ({ reminder }) => {
        useReminderStore.getState().upsertReminder(reminder);
        const senderName = useAuthStore.getState().user?.hidePreviews !== false ? 'a message' : reminder?.messageId?.senderId?.name || 'message';
        toast.success(`Reminder: revisit ${senderName}`);
    });

    listenersBound = true;
};

const disconnectSocket = () => {
    if (socketInstance) {
        socketInstance.disconnect();
        socketInstance.removeAllListeners();
        socketInstance = null;
    }
    clearInterval(renewTimer);
    clearTimeout(retryTimer);
    listenersBound = false;
    useChatStore.getState().setOnlineUsers([]);
};

window.addEventListener('vibely:renew', ({ detail: token }) => {
    if (socketInstance?.connected) socketInstance.emit('renewSession', { token });
});
window.addEventListener('vibely:logout', () => {
    disconnectSocket();
    useCallStore.getState().endCall();
    for (const store of [useStatusStore, useReminderStore]) store.setState(store.getInitialState(), true);
    toast.dismiss();
});

const useSocket = () => {
    const isAuthenticated = useAuthStore(state => state.isAuthenticated);

    useEffect(() => {
        if (!isAuthenticated) {
            disconnectSocket();
            return;
        }

        const token = localStorage.getItem('accessToken');
        if (!token) return;

        if (!socketInstance) {
            disconnectSocket();
            socketInstance = io(SOCKET_URL, {
                auth: done => done({ token: localStorage.getItem('accessToken') }),
                transports: ['websocket', 'polling'],
                reconnectionDelay: 1000,
            });
        }

        bindSocketListeners();
    }, [isAuthenticated]);

    const sendMessage = useCallback((data) => {
        useOutbox.getState().enqueue(data);
    }, []);

    const emitTyping = useCallback((chatId, recipientId) => {
        socketInstance?.volatile.emit('typing', { chatId, recipientId });
    }, []);

    const emitStopTyping = useCallback((chatId, recipientId) => {
        socketInstance?.volatile.emit('stopTyping', { chatId, recipientId });
    }, []);

    const emitReaction = useCallback((messageId, emoji, recipientId) => {
        socketInstance?.emit('messageReaction', { messageId, emoji, recipientId });
    }, []);

    const emitDeleteMessage = useCallback((messageId, chatId, recipientId, type = 'me') => {
        if (!socketInstance) return;
        socketInstance.emit('deleteMessage', { messageId, chatId, recipientId, type });
    }, []);

    const emitEditMessage = useCallback(() => {
        toast.error('Legacy messages cannot be edited. Send a new encrypted message.');
    }, []);

    return {
        socket: socketInstance,
        sendMessage,
        emitTyping,
        emitStopTyping,
        emitReaction,
        emitDeleteMessage,
        emitEditMessage,
    };
};

export default useSocket;
