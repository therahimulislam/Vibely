import { seal, readSealed } from '../utils/tabStorage';
import { create } from 'zustand';
import useChatStore from './useChatStore';
import useAuthStore from './useAuthStore';

const storageKey = 'vibely:pending:v1';
let transport;
let connection = 0;
let revision = 0;
let restoring = false;

// A reload can recover this tab's queue only with the original login.
// This does not protect against scripts running as the signed-in user.
async function save(items) {
    const version = ++revision;
    try {
        if (!items.length) return sessionStorage.removeItem(storageKey);
        const data = await seal(useAuthStore.getState().user?._id, storageKey, items);
        if (version === revision) sessionStorage.setItem(storageKey, data);
    } catch {
        if (version === revision) useOutbox.setState({ memoryOnly: true });
    }
}

async function restore(owner) {
    const version = ++revision;
    restoring = true;
    let recovered = [];
    try {
        recovered = (await readSealed(owner, storageKey)).map(item => ({
            ...item, state: item.state === 'failed' || Date.now() - item.time > 86400000 ? 'failed' : 'queued',
        }));
    } catch { /* Ignore malformed or previous-session ciphertext. */ }
    if (version !== revision) return;
    restoring = false;
    useOutbox.setState(state => ({ items: [...recovered, ...state.items] }));
    flush();
}

const change = (id, patch) => useOutbox.setState(state => ({
    items: state.items.map(item => item.payload.clientMessageId === id ? { ...item, ...patch } : item),
}));

async function flush() {
    const socket = transport;
    const attempt = connection;
    const { items } = useOutbox.getState();
    if (restoring || !socket?.connected || items.some(i => i.state === 'sending')) return;
    const next = items.find(i => i.state === 'queued');
    if (!next) return;
    const id = next.payload.clientMessageId;
    change(id, { state: 'sending' });
    try {
        const result = await socket.timeout(10000).emitWithAck('sendMessage', next.payload);
        if (attempt !== connection || transport !== socket) return;
        if (result?.message) {
            useChatStore.getState().addMessage(result.message);
            useOutbox.getState().remove(id);
        } else {
            change(id, { state: 'failed', error: result?.error || 'Send failed' });
        }
    } catch {
        if (attempt !== connection || socket !== transport) return;
        change(id, { state: socket.connected ? 'failed' : 'queued', error: 'No confirmation' });
    }
    flush();
}

const useOutbox = create(set => ({
    connected: false,
    items: [],
    memoryOnly: false,
    connect(socket) {
        transport = socket;
        set({ connected: true });
        flush();
    },
    disconnect() {
        connection++;
        transport = null;
        set(state => ({ connected: false, items: state.items.map(item =>
            item.state === 'sending' ? { ...item, state: 'queued' } : item) }));
    },
    enqueue({ chatId, text, replyTo = null }) {
        const payload = { clientMessageId: crypto.randomUUID(), chatId, text, replyTo };
        set(state => ({ items: [...state.items, { state: 'queued', time: Date.now(), payload }] }));
        flush();
    },
    retry(id) {
        change(id, { state: 'queued', error: null });
        flush();
    },
    remove(id) {
        set(state => ({ items: state.items.filter(item => item.payload.clientMessageId !== id) }));
    },
}));

useOutbox.subscribe(({ items }, prev) => {
    if (!restoring && items !== prev.items) save(items);
});
useAuthStore.subscribe((next, prev) => {
    if (next.user?._id === prev.user?._id) return;
    if (next.user) {
        if (prev.user) {
            restoring = false;
            connection++;
            transport = null;
            useOutbox.setState(useOutbox.getInitialState(), true);
        }
        restore(next.user._id);
    }
    else {
        restoring = false;
        connection++;
        transport = null;
        useOutbox.setState(useOutbox.getInitialState(), true);
        save([]);
    }
});
export default useOutbox;
