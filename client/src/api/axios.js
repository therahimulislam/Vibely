import axios from 'axios';
import { normalizeApiUrl } from '../utils/env';

export const API_URL = normalizeApiUrl(import.meta.env.VITE_API_URL);
const api = axios.create({ baseURL: API_URL });
let epoch = 0;
let renewing;

export function endSession() {
    epoch++;
    renewing = null;
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    window.dispatchEvent(new Event('vibely:logout'));
}

// Never apply an in-flight response to a different session, including other tabs.
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
    if (event.key === 'refreshToken' || event.key === null) {
        epoch++;
        window.dispatchEvent(new Event('vibely:logout'));
        if (localStorage.getItem('refreshToken')) window.location.reload();
    }
});

export function refreshAccess() {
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
            if (session === epoch && [400, 401, 403].includes(error.response?.status)) endSession();
            throw error;
        })
        .finally(() => { if (session === epoch) renewing = null; });
    return renewing;
}

api.interceptors.request.use(config => {
    config.epoch = epoch;
    const token = localStorage.getItem('accessToken');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
}, undefined, { synchronous: true });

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
            await refreshAccess();
            if (request.epoch !== epoch) throw new axios.CanceledError();
            return api(request);
        }
        if (code === 'SESSION_REVOKED') endSession();
    }
    throw error;
});

export default api;
