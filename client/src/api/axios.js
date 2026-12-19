import axios from 'axios';
import { normalizeApiUrl } from '../utils/env';

export const API_URL = normalizeApiUrl(import.meta.env.VITE_API_URL);
const api = axios.create({ baseURL: API_URL });
let epoch = 0;
let renewing;

let leaving = false;
function leaveAccount() {
    if (leaving) return;
    leaving = true;
    epoch++;
    renewing = null;
    window.dispatchEvent(new Event('vibely:logout'));
    // Replace the document as well as the route, including on a remote revocation.
    window.location.replace('/login');
}

export function clearTokens() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
}

export function endSession() {
    clearTokens();
    leaveAccount();
}

// Never apply an in-flight response to a different session, including other tabs.
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
    if (event.key === 'refreshToken' || event.key === null) {
        if (!localStorage.getItem('refreshToken')) return leaveAccount();
        epoch++;
        renewing = null;
        window.dispatchEvent(new Event('vibely:logout'));
        window.location.reload();
    }
});

// A Back navigation can restore a frozen page without re-running React startup.
if (typeof window !== 'undefined') window.addEventListener('pageshow', event => {
    if (event.persisted) window.location.reload();
});

export function refreshAccess({ restoring = false } = {}) {
    if (renewing) return renewing;
    const refreshToken = localStorage.getItem('refreshToken');
    const session = epoch;
    renewing = axios.post(`${API_URL}/auth/refresh`, { refreshToken }, { timeout: 12000 })
        .then(({ data }) => {
            if (session !== epoch || refreshToken !== localStorage.getItem('refreshToken')) throw new axios.CanceledError();
            localStorage.setItem('accessToken', data.accessToken);
            window.dispatchEvent(new CustomEvent('vibely:renew', { detail: data.accessToken }));
        })
        .catch(error => {
            if (session !== epoch || refreshToken !== localStorage.getItem('refreshToken')) throw new axios.CanceledError();
            if (!restoring && [400, 401, 403].includes(error.response?.status)) endSession();
            throw error;
        })
        .finally(() => { if (session === epoch) renewing = null; });
    return renewing;
}

api.interceptors.request.use(config => {
    // Never transmit plaintext via legacy composers, including after a reconnect.
    const path = config.url.split('?')[0];
    if ((config.method === 'post' && /^\/messages\/(send|poll|scheduled|[^/]+\/forward)$/.test(path)) ||
        (config.method === 'patch' && /^\/messages\/(scheduled\/|[a-f0-9]{24}$)/.test(path)) ||
        path === '/users/chat-draft') {
        throw new Error('This action is unavailable for encrypted chats.');
    }
    config.epoch = epoch;
    const token = localStorage.getItem('accessToken');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
}, error => { throw error; }, { synchronous: true });

api.interceptors.response.use(response => {
    if (response.config.epoch !== epoch) throw new axios.CanceledError();
    return response;
}, async error => {
    const request = error.config;
    if (!request || request.epoch !== epoch) throw new axios.CanceledError();
    if (error.response?.status === 401) {
        const code = error.response.data?.code;
        if (code === 'TOKEN_EXPIRED' && !request._retry) {
            request._retry = true;
            await refreshAccess({ restoring: request.restoring });
            if (request.epoch !== epoch) throw new axios.CanceledError();
            return api(request);
        }
        if (code === 'SESSION_REVOKED' && !request.restoring) endSession();
    }
    throw error;
});

export default api;
