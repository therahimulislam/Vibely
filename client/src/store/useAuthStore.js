import { create } from 'zustand';
import api, { clearTokens, endSession, refreshAccess } from '../api/axios';
import { getDeviceId, getDeviceInfo } from '../utils/deviceUtils';

import { startOfflineSession, forgetSession, offlineOwner, readLocal, writeLocal, isOffline } from '../utils/offlineStore';
import { seal, readSealed } from '../utils/tabStorage';


let draftVersion = 0;
const unsynced = new Map();
const draftKey = 'vibely:drafts:v1';
const contactsChanged = 'vibely:contacts-changed';
let contactRevision = 0;

function publishContactChange() {
    contactRevision++;
    // Only a change signal goes into shared storage. Names stay in the encrypted cache.
    try { localStorage.setItem(contactsChanged, crypto.randomUUID()); } catch { /* Storage unavailable */ }
}

async function savePending(owner) {
    const version = ++draftVersion;
    try {
        if (!unsynced.size) return sessionStorage.removeItem(draftKey);
        const data = await seal(owner, draftKey, Array.from(unsynced.values()));
        if (version === draftVersion) sessionStorage.setItem(draftKey, data);
    } catch { /* In-memory drafts remain usable if browser storage is unavailable. */ }
}

async function recoverDrafts(user) {
    const version = draftVersion;
    try {
        const entries = await readSealed(user._id, draftKey);
        if (!entries.length || version !== draftVersion) return;
        const drafts = new Map((user.preferences?.chatDrafts || []).map(d => [d.chatId, d]));
        for (const entry of entries) {
            if (Date.now() - entry.savedAt > 86400000) continue;
            unsynced.set(entry.chatId, entry);
            if (entry.text.trim()) drafts.set(entry.chatId, entry);
            else drafts.delete(entry.chatId);
        }
        user.preferences = { ...user.preferences, chatDrafts: Array.from(drafts.values()) };
    } catch { /* Another login cannot restore these drafts. */ }
}

export function hasStoredSession() {
    if (typeof window === 'undefined') return false;
    try {
        return !!(localStorage.getItem('accessToken') || localStorage.getItem('refreshToken'));
    } catch {
        return false;
    }
}

const useAuthStore = create((set, get) => ({
    user: null,
    isAuthenticated: false,
    isLoading: hasStoredSession(),
    restoredOffline: false,
    error: null,

    // Initialize auth state from localStorage
    initialize: async () => {
        const token = localStorage.getItem('accessToken');
        if (!token && !localStorage.getItem('refreshToken')) {
            set({ isLoading: false, isAuthenticated: false });
            return;
        }

        startOfflineSession();
        const resume = async () => {
            const user = await readLocal('session');
            if (!user || user._id !== offlineOwner()) return false;
            await recoverDrafts(user);
            if (user._id !== offlineOwner()) return false;
            set({ user, isAuthenticated: true, isLoading: false, restoredOffline: true, error: null });
            return true;
        };
        if (isOffline() && await resume()) return;
        try {
            if (!token) await refreshAccess({ restoring: true });
            const { data } = await api.get('/auth/me', { restoring: true, timeout: 10000 });
            const login = localStorage.getItem('refreshToken');
            await recoverDrafts(data.user);
            if (login !== localStorage.getItem('refreshToken')) return;
            set({ user: data.user, isAuthenticated: true, isLoading: false, restoredOffline: false, error: null });
        } catch (error) {
            if (error.code === 'ERR_CANCELED') return;
            // A stale login at startup should resolve the requested public route.
            const expired = [400, 401, 403].includes(error.response?.status);
            if (expired) {
                if (get().restoredOffline) return endSession();
                clearTokens();
                forgetSession();
            } else if ((!error.response || error.response.status >= 500) && await resume()) return;
            set({
                user: null, isLoading: false, isAuthenticated: false,
                error: expired ? null : 'Could not reconnect. Reload to try again.',
            });
        }
    },

    // Signup
    signup: async (name, email, password, termsAccepted) => {
        set({ error: null }); // Removed isLoading: true
        try {
            const { data } = await api.post('/auth/signup', { name, email, password, termsAccepted });
            // isLoading is managed locally in components
            return data;
        } catch (error) {
            const msg = error.response?.data?.error || error.response?.data?.errors?.[0] || 'Signup failed';
            set({ error: msg });
            throw new Error(msg);
        }
    },

    // Verify OTP
    verifyOTP: async (email, otp) => {
        set({ error: null });
        try {
            const deviceId = getDeviceId();
            const deviceInfo = await getDeviceInfo();
            const { data } = await api.post('/auth/verify-otp', { email, otp, deviceId, deviceInfo });
            localStorage.setItem('accessToken', data.accessToken);
            localStorage.setItem('refreshToken', data.refreshToken);
            set({ user: data.user, isAuthenticated: true });
            return data;
        } catch (error) {
            const msg = error.response?.data?.error || error.response?.data?.errors?.[0] || 'Verification failed';
            set({ error: msg });
            throw new Error(msg);
        }
    },

    // Login
    login: async (email, password) => {
        set({ error: null }); // Removed isLoading: true
        try {
            const deviceId = getDeviceId();
            const deviceInfo = await getDeviceInfo();
            const { data } = await api.post('/auth/login', { email, password, deviceId, deviceInfo });
            localStorage.setItem('accessToken', data.accessToken);
            localStorage.setItem('refreshToken', data.refreshToken);
            set({ user: data.user, isAuthenticated: true }); // Removed isLoading: false
            return data;
        } catch (error) {
            const msg = error.response?.data?.error || error.response?.data?.errors?.[0] || 'Login failed';
            const needsVerification = error.response?.data?.needsVerification;
            set({ error: msg }); // Removed isLoading: false
            throw Object.assign(new Error(msg), { needsVerification });
        }
    },

    // Google login
    googleLogin: async (credential, termsAccepted = false) => {
        set({ error: null });
        try {
            const deviceId = getDeviceId();
            const deviceInfo = await getDeviceInfo();
            const { data } = await api.post('/auth/google', { credential, deviceId, deviceInfo, termsAccepted });
            localStorage.setItem('accessToken', data.accessToken);
            localStorage.setItem('refreshToken', data.refreshToken);
            set({ user: data.user, isAuthenticated: true });
            return data;
        } catch (error) {
            if (error.response?.data?.code === 'TERMS_REQUIRED') {
                return { needsTerms: true };
            }
            const msg = error.response?.data?.error || 'Google login failed';
            set({ error: msg });
            throw new Error(msg);
        }
    },

    // Resend OTP
    resendOTP: async (email) => {
        try {
            const { data } = await api.post('/auth/send-otp', { email });
            return data;
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to resend OTP');
        }
    },

    forgotPassword: async (email) => {
        try {
            const { data } = await api.post('/auth/forgot-password', { email });
            return data;
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to send reset OTP');
        }
    },

    resetPasswordWithOTP: async (email, otp, newPassword) => {
        try {
            const { data } = await api.post('/auth/reset-password', { email, otp, newPassword });
            return data;
        } catch (error) {
            throw new Error(error.response?.data?.error || error.response?.data?.errors?.[0] || 'Failed to reset password');
        }
    },

    // Get active sessions
    getSessions: async () => {
        try {
            const { data } = await api.get('/auth/sessions');
            return data.sessions;
        } catch (error) {
            console.error('Failed to fetch sessions', error);
            return [];
        }
    },

    // Revoke session
    revokeSession: async (sessionId) => {
        try {
            await api.delete(`/auth/sessions/${sessionId}`);
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to revoke session');
        }
    },

    // Revoke all other sessions
    revokeAllOtherSessions: async () => {
        try {
            await api.delete('/auth/sessions');
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to revoke other sessions');
        }
    },

    // Logout
    logout: async () => {
        if (get().signingOut) return;
        const login = localStorage.getItem('refreshToken');
        set({ signingOut: true });
        try {
            await api.post('/auth/logout', {}, { timeout: 5000 });
        } catch (error) {
            if (error.code !== 'ERR_CANCELED' && login === localStorage.getItem('refreshToken')) {
                sessionStorage.setItem('vibely:signout-unconfirmed', '1');
            }
        } finally {
            if (login === localStorage.getItem('refreshToken')) {
                await forgetSession();
                if (login === localStorage.getItem('refreshToken')) endSession();
            }
        }
    },

    // Update user in store
    updateUser: (updates) => {
        set((state) => ({
            user: {
                ...state.user,
                ...updates,
                preferences: {
                    ...(state.user?.preferences || {}),
                    ...(updates?.preferences || {}),
                },
            },
        }));
    },

    saveChatFolders: async (folders) => {
        try {
            const { data } = await api.put('/users/chat-folders', { folders });
            set((state) => ({
                user: {
                    ...state.user,
                    preferences: {
                        ...(state.user?.preferences || {}),
                        ...(data.user?.preferences || {}),
                        chatDrafts:state.user?.preferences?.chatDrafts || [],
                        chatFolders: data.chatFolders || data.user?.preferences?.chatFolders || [],
                    },
                },
            }));
            return data.chatFolders || [];
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to save chat folders');
        }
    },

    saveChatNotificationSettings: async (payload) => {
        try {
            const { data } = await api.put('/users/chat-notifications', payload);
            set((state) => ({
                user: {
                    ...state.user,
                    preferences: {
                        ...(state.user?.preferences || {}),
                        ...(data.user?.preferences || {}),
                        chatDrafts:state.user?.preferences?.chatDrafts || [],
                        chatNotifications: data.user?.preferences?.chatNotifications || [],
                    },
                },
            }));
            return data.chatNotification;
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to save notification settings');
        }
    },

    saveChatDraft: async (chatId, text) => {
        const owner = get().user?._id;
        if (!owner) return;
        // This tab owns the draft. Never send draft text to the service.
        const drafts = (get().user.preferences?.chatDrafts || []).filter(item => item.chatId !== chatId);
        if (text.trim()) drafts.push({ chatId, text });
        get().updateUser({ preferences: { chatDrafts: drafts } });
        const entry = { chatId, text, savedAt: Date.now() };
        unsynced.set(chatId, entry);
        await savePending(owner);
        return drafts;
    },

    addContact: async (userId, preferredName = '') => {
        try {
            const { data } = await api.post(`/users/contacts/${userId}`, { preferredName });
            set((state) => ({
                user: {
                    ...state.user,
                    contacts: data.user?.contacts || Array.from(new Set([...(state.user?.contacts || []), userId])),
                    contactProfiles: data.user?.contactProfiles || state.user?.contactProfiles || [],
                },
            }));
            publishContactChange();
            return data.contact;
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to add contact');
        }
    },

    removeContact: async (userId) => {
        try {
            const { data } = await api.delete(`/users/contacts/${userId}`);
            set((state) => ({
                user: {
                    ...state.user,
                    contacts: (data.user?.contacts || state.user?.contacts || []).filter((id) => (id._id || id) !== userId),
                    contactProfiles: (data.user?.contactProfiles || state.user?.contactProfiles || []).filter(
                        (entry) => `${entry?.userId?._id || entry?.userId || ''}` !== `${userId}`
                    ),
                },
            }));
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to remove contact');
        }
        publishContactChange();
    },

    clearError: () => set({ error: null }),
}));

if (typeof window !== 'undefined') {
    window.addEventListener('storage', async event => {
        if (event.key !== contactsChanged) return;
        const revision = ++contactRevision;
        const owner = useAuthStore.getState().user?._id;
        if (!owner) return;
        try {
            const {data:{user}} = await api.get('/auth/me', {timeout:10000});
            if (revision !== contactRevision || user._id !== owner || useAuthStore.getState().user?._id !== owner) return;
            useAuthStore.getState().updateUser({contacts:user.contacts, contactProfiles:user.contactProfiles});
        } catch { /* Keep the last saved list until the session can refresh. */ }
    });
    useAuthStore.subscribe(({user, restoredOffline}, previous) => {
        if (!user || restoredOffline || previous.user === user) return;
        startOfflineSession();
        if (offlineOwner() !== user._id) return;
        const { _id, name, username, avatar, bio, blockedUsers, hidePresence, preferences } = user;
        const { chatTheme, chatFolders, timeFormat } = preferences || {};
        writeLocal('session', { _id, name, username, avatar, bio, blockedUsers, hidePresence,
            contacts: user.contacts, contactProfiles: user.contactProfiles,
            preferences: { chatTheme, chatFolders, timeFormat } });
    });
    window.addEventListener('vibely:expired', endSession);
    window.addEventListener('online', () => {
        if (useAuthStore.getState().restoredOffline) useAuthStore.getState().initialize();
    });
    window.addEventListener('vibely:logout', () => {
        unsynced.clear();
        savePending(null);
        // The document is being replaced. Keep the router from mounting Login
        // early and consuming the next page's sign-out status.
        useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: true, error: null });
    });
}

export default useAuthStore;
