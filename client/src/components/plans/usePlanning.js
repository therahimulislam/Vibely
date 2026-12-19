import { protectPlan, readPlan } from '../../utils/privateChat';
import usePrivacy from '../../store/usePrivacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { getSocket } from '../../hooks/useSocket';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useOutbox from '../../store/useOutbox';
import useCallStore from '../../store/useCallStore';

const refreshError = 'Unable to refresh. Check your connection and try again.';

export default function usePlanning(chat, initial = null) {
    const uid = useAuthStore(state => state.user?._id);
    const unlocked = usePrivacy(state => !!state.identity);
    const connected = useOutbox(state => state.connected);
    const inCall = useCallStore(state => state.isInCall || state.isCalling || state.isReceivingCall);
    const [board, setBoard] = useState(null);
    const [page, setPage] = useState(initial);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);
    const request = useRef(0);
    const chatId = chat?._id;
    const enabled = !!chat?.plansEnabled;
    const url = '/planning/' + chatId;
    const open = useCallback((tab, data = {}) => {
        setError(previous => previous === refreshError ? previous : '');
        setPage({ tab, ...data });
    }, []);
    const close = useCallback(() => { setPage(null); setError(''); }, []);

    const refresh = useCallback(async () => {
        const ticket = ++request.current;
        try {
            const { data } = await api.get(url, { timeout: 12000 });
            await readPlan(chatId, data);
            if (ticket === request.current) {
                setBoard(data);
                setError(previous => previous === refreshError ? '' : previous);
                if (!data.enabled) close();
            }
        } catch (err) {
            if (ticket !== request.current) return;
            if ([403, 404].includes(err.response?.status)) {
                setBoard(null);
                close();
                useChatStore.getState().fetchChats();
            } else setError(refreshError);
        }
    }, [url, close, chatId, unlocked]);

    useEffect(() => { if (inCall) close(); }, [inCall, close]);
    useEffect(() => {
        if (!enabled) {
            setBoard(null);
            setPage(last => last?.tab === 'settings' ? last : null);
            return;
        }
        const socket = getSocket();
        let timer;
        const changed = payload => {
            const group = payload?.chatId || payload?.message?.chatId;
            if (group && group !== chatId) return;
            clearTimeout(timer);
            timer = setTimeout(refresh, 100);
        };
        const removed = payload => {
            if (payload.chatId !== chatId) return;
            setPage(last => last?.source?.id === payload.messageId ? null : last);
            changed(payload);
        };
        const incoming = payload => {
            if (payload.message?.replyTo || payload.message?.text?.includes('@')) changed(payload);
        };
        const listeners = { planningChanged: changed, messageUpdated: changed, messageDeleted: removed,
            receiveMessage: incoming, messageSent: incoming, planReminder: changed };
        for (const [event, handler] of Object.entries(listeners)) socket?.on(event, handler);
        window.addEventListener('focus', refresh);
        refresh();
        return () => {
            ++request.current;
            clearTimeout(timer);
            window.removeEventListener('focus', refresh);
            for (const [event, handler] of Object.entries(listeners)) socket?.off(event, handler);
        };
    }, [enabled, connected, refresh, chatId]);

    useEffect(() => {
        const expiry = board?.questions?.map(item => Date.parse(item.expiresAt)).filter(Number.isFinite);
        if (!expiry?.length) return;
        const timer = setTimeout(() => {
            setBoard(last => last && ({ ...last, questions: last.questions.filter(row =>
                !row.expiresAt || Date.parse(row.expiresAt) > Date.now()) }));
            refresh();
        }, Math.min(2147483647, Math.max(50, Math.min(...expiry) - Date.now() + 50)));
        return () => clearTimeout(timer);
    }, [board, refresh]);

    const submit = async input => {
        if (saving.current) return;
        if (!navigator.onLine) {
            const message = 'You’re offline. Reconnect to review and save this change.';
            if (page) setError(message);
            else toast.error(message);
            return;
        }
        saving.current = true;
        setError('');
        setBusy(true);
        try {
            const { data } = await api.post(url, await protectPlan(chatId, input, board), { timeout: 12000 });
            await readPlan(chatId, data);
            ++request.current;
            setBoard(last => last?.rev > data.rev ? last : data);
            if (['enable', 'disable'].includes(input.action)) {
                await useChatStore.getState().fetchChats();
            }
            return data;
        } catch (err) {
            const status = err.response?.status;
            if (status === 409 || status === 410) await refresh();
            const message = err.response?.data?.error || err.message || 'Couldn’t confirm the change. Reconnect and check before trying again.';
            if (page) setError(message);
            else toast.error(message);
        } finally {
            setBusy(false);
            saving.current = false;
        }
    };
    const name = id => id === uid ? 'You' : chat.participants.find(person => person?._id === id)?.name || 'Former member';
    const updates = board?.events?.filter(event => !event.quiet && event.seq > board.reviewed) || [];
    return { chat, uid, board, page, open, close, submit, busy, error, refresh, name, updates };
}
