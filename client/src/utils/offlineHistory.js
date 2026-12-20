import api from '../api/axios';
import { readChat } from './privateChat';
import { eligible } from './offlineMessages';
import { readLocal, writeLocal, offlineOwner, canPrefetch } from './offlineStore';

const revision = new WeakMap();
const path = (id, page) => 'page/' + id + '/' + page;
export const membership = chat => (chat.participants || []).map(p => String(p?._id || p)).sort().join(',');

export function rememberInbox(chats) {
    if (!offlineOwner()) return;
    writeLocal('inbox', chats.map(({ inviteLinks, pendingJoinRequests, lastMessage, participants, ...chat }) => ({
        ...chat,
        participants: (participants || []).map(p => ({ ...p, isOnline: false })),
        lastMessage: eligible(lastMessage) ? lastMessage : null,
    })));
}

export function rememberHistory(chat, page, messages, hasMore) {
    if (!chat || !offlineOwner()) return;
    const rows = messages.filter(eligible);
    const ids = rows.flatMap(row => [row._id, row.replyTo?._id]).filter(Boolean);
    return writeLocal(path(chat._id, page), {
        rows, versions: rows.map(row => revision.get(row)), members: membership(chat), hasMore,
    }, false, ids);
}

export async function readHistory(chat, page) {
    const saved = await readLocal(path(chat._id, page));
    if (!saved || saved.members !== membership(chat)) return null;
    return saved;
}

// Revisions describe complete, viewer-specific rows, including reactions,
// reply redactions and receipts. A fresh socket object has no revision yet.
export async function syncHistory(chatId, page, saved, config = {}) {
    const url = '/messages/' + chatId + '?page=' + page + '&limit=30';
    // Rows that arrived on the socket may not yet have a server revision.
    // Compute the same digest over the received JSON. Any difference (such as
    // a newer server-side receipt) simply results in a fresh copy of that row.
    const versions = saved && await Promise.all(saved.rows.map(async (row, i) => {
        if (saved.versions[i]) {
            revision.set(row, saved.versions[i]);
            return saved.versions[i];
        }
        const bytes = new TextEncoder().encode(JSON.stringify(row));
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const value = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 22);
        revision.set(row, value);
        return value;
    }));
    const { data } = await api.get(url, versions?.length
        ? { ...config, headers: { 'X-Vibely-History': versions.join(',') } } : config);
    if (!data.order) return data;
    const changed = new Map(data.messages.map(row => [row._id, row]));
    const prior = new Map(saved?.rows.map(row => [row._id, row]));
    data.messages = data.order.map((id, i) => {
        const row = changed.get(id) || prior.get(id);
        if (!row || (!changed.has(id) && revision.get(row) !== data.revisions[i])) {
            throw Error('Incomplete history update');
        }
        revision.set(row, data.revisions[i]);
        return row;
    });
    return data;
}

let job;
export function cancelPrefetch() {
    clearTimeout(job?.timer);
    job?.controller.abort();
    job = null;
}

export function prefetchRecent(chats, getActiveId) {
    cancelPrefetch();
    const owner = offlineOwner();
    if (!owner || !canPrefetch()) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => !signal.aborted && offlineOwner() === owner && canPrefetch() && !document.hidden;
    job = { controller, timer: setTimeout(async () => {
        const visits = await readLocal('visits') || {};
        const candidates = chats.filter(chat => chat.requestStatus === 'accepted' &&
            chat.lastMessage?.inlineEncrypted && eligible(chat.lastMessage) && !chat.lastMessage.isDeleted);
        candidates.sort((a,b) => (visits[b._id] || 0) - (visits[a._id] || 0));
        for (const chat of candidates.slice(0, 3)) {
            if (!current()) break;
            if (chat._id === getActiveId()) continue;
            try {
                const saved = await readHistory(chat, 1);
                if (!current() || chat._id === getActiveId()) continue;
                const data = await syncHistory(chat._id, 1, saved, { signal, timeout: 12000 });
                if (!current() || chat._id === getActiveId()) continue;
                rememberHistory(chat, 1, data.messages, data.pagination.hasMore);
                // Bounded batch only. No large downloads, view-once claims or read receipts.
                await Promise.allSettled(data.messages.slice(-10)
                    .filter(row => row.inlineEncrypted && eligible(row) && !row.isDeleted)
                    .map(row => readChat(row, signal, { prefetch: true })));
            } catch { /* Foreground reads retry normally. */ }
        }
    }, 2000) };
}

export async function recordVisit(id) {
    const uid = offlineOwner();
    if (!uid) return;
    const visits = await readLocal('visits') || {};
    if (uid !== offlineOwner()) return;
    visits[id] = Math.min(100, (visits[id] || 0) + 1);
    writeLocal('visits', visits);
}
