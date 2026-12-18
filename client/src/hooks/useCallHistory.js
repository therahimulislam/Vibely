import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api/axios';
import { getSocket } from './useSocket';
import useOutbox from '../store/useOutbox';

// Undefined selects the account's Calls tab. Null disables history for notes and pending chats.
export default function useCallHistory({ chatId, latest = false } = {}) {
    const connected = useOutbox(s => s.connected);
    const [calls, setCalls] = useState([]);
    const [next, setNext] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const request = useRef(null);
    const pages = useRef(1);

    const load = useCallback(async before => {
        if (chatId === null) return;
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setError(false);
        try {
            // Reconcile already visible pages after a call changes or a record is removed.
            let cursor = before;
            const rows = [];
            let fetched = 0;
            do {
                const { data } = await api.get('/security/calls', {
                    params: { chatId, before: cursor, latest: latest ? 1 : undefined }, signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                for (const row of data.calls) {
                    if (!chatId || row.chatId === chatId) rows.push(row);
                }
                cursor = data.next;
                fetched++;
            } while (!before && cursor && fetched < pages.current);
            pages.current = before ? pages.current + 1 : fetched;
            setCalls(previous => before ? previous.concat(rows) : rows);
            setNext(cursor);
        } catch {
            if (!controller.signal.aborted) setError(true);
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, [chatId, latest]);

    useEffect(() => {
        if (chatId === null) return;
        const socket = getSocket();
        const refresh = event => {
            if (!chatId || !event?.chatId || event.chatId === chatId) load();
        };
        load();
        socket?.on('historyChanged', refresh);
        if (chatId || latest) socket?.on('historyCleared', refresh);
        return () => {
            request.current?.abort();
            socket?.off('historyChanged', refresh);
            socket?.off('historyCleared', refresh);
        };
    }, [chatId, latest, load, connected]);

    return { calls, loading, error, next, reload: () => load(), older: () => load(next) };
}
