import {encryptPoint} from '../../utils/privateChat';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { API_URL } from '../../api/axios';
import { getSocket } from '../../hooks/useSocket';
import useOutbox from '../../store/useOutbox';

const Sharing = createContext(null);
export const useLiveLocation = () => useContext(Sharing);
export const endpoint = id => '/messages/' + id + '/location';
export const options = { enableHighAccuracy: true, maximumAge: 8000, timeout: 15000 };
export const point = ({ coords: { latitude, longitude, accuracy } }) => ({ latitude, longitude, accuracy });
export const time = date => new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Owned by the signed-in chat page, so navigating to another conversation
// neither restarts a GPS watch nor hides the stop button.
export default function LiveLocation({ children }) {
    const [active, setActive] = useState(null);
    const connected = useOutbox(state => state.connected);
    const clear = useCallback(id => setActive(current => current?.id === id ? null : current), []);
    const stop = useCallback(async id => {
        clear(id);
        try {
            await api.delete(endpoint(id), { timeout: 8000 });
            return true;
        } catch {
            toast.error('Could not confirm the stop. The last point expires within two minutes.');
            return false;
        }
    }, [clear]);

    useEffect(() => {
        if (!active) return;
        const { id, chatId } = active;
        const socket = getSocket();
        const changed = event => { if (event.messageId === id && event.ended) clear(id); };
        const deleted = event => { if (event.messageId === id) clear(id); };
        const cleared = event => { if (event.chatId === chatId) stop(id); };
        socket?.on('locationChanged', changed);
        socket?.on('messageDeleted', deleted);
        socket?.on('historyCleared', cleared);
        return () => {
            socket?.off('locationChanged', changed);
            socket?.off('messageDeleted', deleted);
            socket?.off('historyCleared', cleared);
        };
    }, [active, clear, connected, stop]);

    useEffect(() => {
        if (!active) return;
        const { id, until } = active;
        const path = endpoint(id);
        const gps = navigator.geolocation;
        let position = active.position;
        let nextUpdate = 0, pending = false, closed = false;
        let watch, timer, expiry, trailing;
        function dispose() {
            closed = true;
            gps.clearWatch(watch);
            clearInterval(timer);
            clearTimeout(expiry);
            clearTimeout(trailing);
        }
        function leave() {
            if (closed) return;
            dispose();
            clear(id);
            const token = localStorage.getItem('accessToken');
            if (token) fetch(API_URL + path, {
                method: 'DELETE', keepalive: true, headers: { Authorization: 'Bearer ' + token },
            }).catch(() => {});
        }
        function lost() {
            if (closed) return;
            dispose();
            stop(id);
            toast.error('Live location stopped. Check location access and your connection.');
        }
        async function upload() {
            if (closed) return;
            clearTimeout(trailing);
            if (pending || Date.now() < nextUpdate) {
                trailing = setTimeout(upload, Math.max(500, nextUpdate - Date.now()));
                return;
            }
            if (Date.now() >= until) return clear(id);
            pending = true;
            nextUpdate = Date.now() + 10000;
            try {
                await api.patch(path, {envelope:await encryptPoint(active.chatId,point(position))}, { timeout: 12000 });
            } catch { lost(); }
            finally { pending = false; }
        }
        watch = gps.watchPosition(fix => {
            position = fix;
            upload();
        }, error => {
            if (error.code === 1) lost();
        }, options);
        // Some devices only fire watch callbacks when moving. Require a fresh fix
        // for a stationary heartbeat instead of replaying an old point indefinitely.
        timer = setInterval(() => {
            if (Date.now() - position.timestamp > 30000) {
                gps.getCurrentPosition(fix => { position = fix; upload(); }, lost, options);
            } else upload();
        }, 35000);
        expiry = setTimeout(() => clear(id), Math.max(0, until - Date.now()));
        window.addEventListener('pagehide', leave);
        window.addEventListener('vibely:logout', leave);
        return () => {
            dispose();
            window.removeEventListener('pagehide', leave);
            window.removeEventListener('vibely:logout', leave);
        };
    }, [active, clear, stop]);

    return <Sharing.Provider value={{ active, start: setActive, stop }}>
        <div className="h-[100dvh] flex flex-col">
            {active && <div className="location-banner" role="status">
                <Radio size={17}/><span className="truncate">{active.name} · Live until {time(active.until)}</span>
                <button onClick={() => stop(active.id)}>Stop sharing</button>
            </div>}
            {children}
        </div>
    </Sharing.Provider>;
}
