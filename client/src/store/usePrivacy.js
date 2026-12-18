import { create } from 'zustand';
import api from '../api/axios';
import { prepareDevice } from '../utils/deviceIdentity';
import useAuthStore from './useAuthStore';

export const keyStatus = mode => ({
    ready: 'Key ready · Back up this browser’s key',
    manual: 'Passphrase-protected key',
    restore: 'Restore your key on this browser',
    error: 'Key setup paused · Retry',
})[mode] || 'Preparing your key…';

let timer;
let enrollment;
const initial = { identity: null, view: null, mode: 'idle', keyId: null };
const usePrivacy = create((set, get) => ({
    ...initial,
    open: view => set({ view }),
    close: () => {
        if (get().identity?.automatic) get().lock();
        set({ view: null });
    },
    lock: () => { clearTimeout(timer); set({ identity: null }); },
    unlock: identity => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (identity.automatic) get().close();
            else get().lock();
        }, 10 * 60000);
        set({ identity, keyId: identity.keyId, mode: identity.automatic ? 'ready' : 'manual' });
    },
    prepare: uid => {
        if (!uid) return;
        if (enrollment?.uid === uid) return enrollment.promise;
        const job = { uid };
        enrollment = job;
        const current = () => enrollment === job && useAuthStore.getState().user?._id === uid;
        set({ mode: 'loading' });
        job.promise = (async () => {
            try {
                const { data } = await api.get('/security', { timeout: 10000 });
                if (!current()) return;
                const result = await prepareDevice(uid, data.keyId, async publicKey => {
                    const response = await api.post('/security/key', { publicKey }, { timeout: 15000 });
                    return response.data.keyId;
                }, current);
                if (current() && result) set(result);
            } catch (err) {
                if (!current()) return;
                // Another browser may have won the first enrollment. Never replace its key.
                if (err.response?.status === 409) {
                    const latest = await api.get('/security', {timeout:10000}).catch(() => null);
                    if (current() && latest?.data.keyId) {
                        set({ mode:'restore', keyId:latest.data.keyId });
                        return;
                    }
                }
                if (current()) set({ mode: 'error' });
            } finally {
                if (enrollment === job) enrollment = null;
            }
        })();
        return job.promise;
    },
}));

if (typeof window !== 'undefined') {
    window.addEventListener('vibely:logout', () => {
        enrollment = null;
        clearTimeout(timer);
        usePrivacy.setState(initial);
    });
    window.addEventListener('pagehide', () => {
        usePrivacy.getState().lock();
        usePrivacy.getState().close();
    });
    window.addEventListener('online', () => {
        if (usePrivacy.getState().mode === 'error') {
            usePrivacy.getState().prepare(useAuthStore.getState().user?._id);
        }
    });
}
export default usePrivacy;
