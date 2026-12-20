import useClock from '../../hooks/useClock';
import {encryptPoint, readPoint} from '../../utils/privateChat';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, LocateFixed, MapPin, MapPinOff, Radio, Send } from 'lucide-react';
import api from '../../api/axios';
import { getSocket } from '../../hooks/useSocket';
import useOutbox from '../../store/useOutbox';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import { getDisplayName } from '../../utils/userDisplay';
import Sheet from '../ui/Sheet';
import { endpoint, options, point, useLiveLocation } from './LiveLocation';

const durations = [[10,'10 min'], [30,'30 min'], [60,'1 hour'], [480,'8 hours'], [720,'12 hours'], [1440,'24 hours']];

export function LocationPanel({ chatId, close }) {
    const { active, start, stop } = useLiveLocation();
    const [live, setLive] = useState(false);
    const [minutes, setMinutes] = useState(10);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const mounted = useRef(false);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const chat = useChatStore(s => s.activeChat);
    const user = useAuthStore(s => s.user);
    const name = chat?.groupName || getDisplayName(chat?.participants?.find(p => p._id !== user?._id), user) || 'Saved messages';

    async function send() {
        if (busy || (live && active)) return;
        if (!navigator.geolocation) return setError('Location needs a secure connection and a supported browser.');
        setError('');
        setBusy('Finding your location…');
        try {
            const position = await new Promise((resolve, reject) =>
                navigator.geolocation.getCurrentPosition(resolve, reject, options));
            if (!mounted.current || useChatStore.getState().activeChat?._id !== chatId) return;
            setBusy('Sharing…');
            const { data: { message } } = await api.post('/messages/location',
                { chatId, minutes: live ? minutes : 0, envelope:await encryptPoint(chatId,point(position)) }, { timeout: 15000 });
            useChatStore.getState().addMessage(message);
            if (live) {
                if (!mounted.current) return stop(message._id);
                start({ id: message._id, chatId, name, position,
                    until: Math.min(Date.parse(message.liveUntil), message.expiresAt ? Date.parse(message.expiresAt) : Infinity) });
            }
            close();
        } catch (err) {
            setError(err.response?.data?.error || (err.code === 1 ?
                'Location access is off. Allow it in your browser settings and try again.' :
                'Could not share your location. Check your connection and GPS, then try again.'));
        } finally { setBusy(''); }
    }

    return <Sheet title="Share location" close={close} busy={busy === 'Sharing…'} className="location-sheet">
        <div className="location-hero">
            <span><MapPin size={28}/></span>
            <p>Sharing with <b>{name}</b></p>
        </div>
        <div className="location-modes">
            {[[LocateFixed, 'Current location', 'Send one fixed pin'], [Radio, 'Live location', 'Update as you move']].map(([Icon,title,hint],index) =>
                <button key={title} disabled={!!busy} aria-pressed={live === !!index} onClick={() => setLive(!!index)}>
                    <Icon size={21}/><span><b>{title}</b><small>{hint}</small></span>
                    {live === !!index && <Check size={18}/>}
                </button>)}
        </div>
        {live && (active ? <div className="location-warning">You’re sharing live with {active.name}.
            <button className="v-subtle" onClick={() => stop(active.id)}>Stop sharing</button></div> :
            <div className="location-duration" role="group" aria-label="Share for">
                {durations.map(([value, label]) => <button key={value} disabled={!!busy}
                    aria-pressed={minutes === value} onClick={() => setMinutes(value)}>{label}</button>)}
            </div>)}
        <p className="muted text-sm">{live ?
            'Keep this tab open for updates. You can stop anytime. If updates pause for two minutes, sharing ends.' :
            'People in this chat will see your current coordinates. This pin stays in the conversation.'}</p>
        {error && <p role="alert">{error}</p>}
        <button className="v-primary" disabled={!!busy || (live && !!active)} onClick={send}>
            <Send size={17}/>{busy || (live ? 'Share live location' : 'Send current location')}
        </button>
    </Sheet>;
}

export function LocationCard({ message, isOwn }) {
    const time = useClock();
    const id = message._id;
    const { stop } = useLiveLocation();
    const [data, setData] = useState(null);
    const [retry, setRetry] = useState(0);
    const connected = useOutbox(state => state.connected);
    const live = !!message.liveUntil;
    useEffect(() => {
        let timer, request;
        function end() {
            request?.abort();
            clearTimeout(timer);
            setData({ ended: true });
        }
        async function load() {
            request?.abort();
            const controller = request = new AbortController();
            try {
                const { data: result } = await api.get(endpoint(id), { signal: controller.signal, timeout: 10000 });
                if (controller.signal.aborted) return;
                clearTimeout(timer);
                if (result.ended) return end();
                const coords = result.envelope ? await readPoint(message,result.envelope) : {};
                if (controller.signal.aborted) return;
                setData({...result,...coords});
                if (result.validUntil) {
                    // Hide stale coordinates even if a stop event is lost while offline.
                    timer = setTimeout(() => { setData(null); load(); },
                        Math.max(1000, Date.parse(result.validUntil) - Date.now()));
                }
            } catch {
                if (!controller.signal.aborted) setData({ error: true });
            }
        }
        const socket = getSocket();
        function refresh(event) {
            if (event.messageId === id) event.ended ? end() : load();
        }
        if (live && Date.parse(message.liveUntil) <= Date.now()) end();
        else load();
        if (live) socket?.on('locationChanged', refresh);
        return () => {
            request?.abort();
            clearTimeout(timer);
            socket?.off('locationChanged', refresh);
        };
    }, [id, live, message.liveUntil, connected, retry]);

    if (!data) return <div className="location-card location-loading" role="status" data-live={live}>Locating pin…</div>;
    if (data.ended) return <span className="location-ended"><MapPinOff size={16}/>Live location ended</span>;
    if (data.error) return <button className="location-ended" onClick={() => setRetry(n => n + 1)}>
        <MapPinOff size={16}/>Location unavailable · Retry</button>;
    const { latitude, longitude, accuracy } = data;
    const url = 'https://www.openstreetmap.org/?mlat=' + latitude + '&mlon=' + longitude + '#map=17/' + latitude + '/' + longitude;
    return <div className="location-card">
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open location in OpenStreetMap">
            <div className="location-hero"><span>{live ? <Radio size={24}/> : <MapPin size={24}/>}</span>
                <b>{live ? 'Live location' : 'Shared location'}</b>
                <small>{live ? 'Until ' + time(data.liveUntil) + ' · ' : ''}±{accuracy} m</small>
            </div>
            <div className="location-link"><span>{latitude.toFixed(5)}, {longitude.toFixed(5)}</span><ArrowUpRight size={17}/></div>
        </a>
        {live && <div className="location-footer"><small>Updated {time(data.sampledAt)}</small>
            {isOwn && <button onClick={async () => { if (await stop(id)) setData({ ended: true }); }}>Stop</button>}
        </div>}
    </div>;
}
