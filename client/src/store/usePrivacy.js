import { create } from 'zustand';
import api from '../api/axios';
import { isOffline, offlineOwner, readLocal, writeLocal } from '../utils/offlineStore';
import { localDevice, enrollAdditionalDevice, prepareDevice } from '../utils/deviceIdentity';
import useAuthStore from './useAuthStore';

export const keyStatus = mode => ({
    ready: 'Active on this device',
    manual: 'Passphrase-protected',
    restore: 'Active on this device',
    error: 'Encryption paused · Retry',
})[mode] || 'Active on this device';

let timer;
let enrollment;
let deviceRegistration;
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
        if (get().mode !== 'ready') set({ mode: 'loading' });
        job.promise = (async () => {
            const resume = async () => {
                if (uid !== offlineOwner()) return false;
                const device = await localDevice(uid, await readLocal('device')).catch(() => null);
                if (current() && device) set(device);
                return !!device;
            };
            try {
                // A returning device can render its verified copies while the
                // server confirms the current device list in the background.
                const local = await resume();
                if (!current() || (local && (isOffline() || useAuthStore.getState().restoredOffline))) return;
                const { data } = await api.get('/security', { timeout: 10000 });
                if (!current()) return;
                const result = await prepareDevice(uid, data.keyId, async publicKey => {
                    const response = await api.post('/security/key', { publicKey }, { timeout: 15000 });
                    return response.data.keyId;
                }, current, data.deviceKeyIds || [], async publicKey => {
                    const response = await api.post('/security/key', { publicKey, addDevice: true }, { timeout: 15000 });
                    return response.data.keyId;
                });
                if (current() && result) set(result);
            } catch (err) {
                if (!current()) return;
                if (!err.response && await resume()) return;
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
    enrollDevice: uid => {
        if (!uid) return Promise.reject(Error('Sign in again.'));
        if (deviceRegistration?.uid === uid) return deviceRegistration.promise;
        const job = { uid };
        deviceRegistration = job;
        const current = () => deviceRegistration === job && useAuthStore.getState().user?._id === uid;
        job.promise = (async () => {
            try {
                const result = await enrollAdditionalDevice(uid, async publicKey => {
                    const response = await api.post('/security/key', { publicKey, addDevice: true }, { timeout: 15000 });
                    return response.data.keyId;
                }, current);
                if (current() && result) set(result);
                return result;
            } finally {
                if (deviceRegistration === job) deviceRegistration = null;
            }
        })();
        return job.promise;
    },
}));

if (typeof window !== 'undefined') {
    usePrivacy.subscribe(({mode, keyId}, previous) => {
        if (['ready','manual'].includes(mode) && keyId && previous.keyId !== keyId &&
            useAuthStore.getState().user?._id === offlineOwner()) writeLocal('device', keyId);
    });
    useAuthStore.subscribe((state, previous) => {
        if (previous.restoredOffline && !state.restoredOffline && state.user) usePrivacy.getState().prepare(state.user._id);
    });
    window.addEventListener('vibely:logout', () => {
        enrollment = null;
        deviceRegistration = null;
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
