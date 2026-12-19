import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, Video, ShieldCheck, Camera } from 'lucide-react';
import Modal from '../ui/Modal';
import AvatarFallback from '../ui/AvatarFallback';
import useWebRTC, { fetchIce } from '../../hooks/useWebRTC';
import { hdVideo } from '../../utils/cameraStudio';
import { monitorInput } from '../../utils/audio';
import useOutbox from '../../store/useOutbox';
import { getSocket } from '../../hooks/useSocket';

const stop = stream => stream?.getTracks().forEach(track => track.stop());

export default function CallSetup({ type, target, name, person, onClose }) {
    const { startCall } = useWebRTC();
    const [config,setConfig] = useState(null);
    const [networkError,setNetworkError] = useState('');
    const [resolution,setResolution] = useState('');
    const [mode, setMode] = useState(type);
    const [devices, setDevices] = useState([]);
    const [mic, setMic] = useState('');
    const [camera, setCamera] = useState('');
    const [muted, setMuted] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [status, setStatus] = useState('waiting');
    const [error, setError] = useState('');
    const online = useOutbox(state => state.connected);
    const preview = useRef(null);
    const local = useRef(null);
    const meter = useRef(null);
    const video = mode === 'video';

    useEffect(() => {
        let closed = false, stopMeter;
        const refresh = () => navigator.mediaDevices?.enumerateDevices?.().then(list => {
            if (!closed) setDevices(list);
        }).catch(() => {});
        setStatus('waiting');
        setResolution('');
        setError('');
        const setup = async () => {
            try {
                if (!navigator.mediaDevices?.getUserMedia) {
                    throw Error('Camera and microphone need a secure HTTPS connection.');
                }
                const audioBase = { echoCancellation: true, noiseSuppression: true };
                let stream;
                try {
                    stream = await navigator.mediaDevices.getUserMedia({
                        audio: { ...audioBase, deviceId: mic ? { exact: mic } : undefined },
                        video: video ? { ...hdVideo, deviceId: camera ? { exact: camera } : undefined, facingMode: 'user' } : false,
                    });
                } catch (constraintErr) {
                    if (!['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(constraintErr?.name)) throw constraintErr;
                    stream = await navigator.mediaDevices.getUserMedia({
                        audio: true,
                        video: video ? { facingMode: 'user' } : false,
                    }).catch(fallbackErr => {
                        if (video && ['OverconstrainedError', 'ConstraintNotSatisfiedError', 'NotFoundError'].includes(fallbackErr?.name)) {
                            return navigator.mediaDevices.getUserMedia({ audio: true, video: true });
                        }
                        throw fallbackErr;
                    });
                }
                if (closed) return stop(stream);
                local.current = stream;
                if (preview.current) {
                    preview.current.srcObject = stream;
                    preview.current.style.transform = stream.getVideoTracks()[0]?.getSettings().facingMode==='environment' ?
                        'none' : 'scaleX(-1)';
                }
                refresh();
                stopMeter = monitorInput(stream, level => {
                    if (meter.current) meter.current.style.transform = 'scaleX(' + level / 100 + ')';
                });
                stream.getTracks().forEach(track => {
                    track.onended = () => {
                        if (!closed && local.current === stream) {
                            setStatus('error');
                            setError('Device disconnected. Select a different device.');
                            stop(stream);
                        }
                    };
                });
                setStatus('ready');
            } catch (err) {
                if (closed) return;
                setStatus('error');
                setError(err.name === 'NotAllowedError'
                    ? 'Allow access in your browser settings, then try again.'
                    : video ? 'Check your camera and microphone, or switch to audio.' : 'Check your microphone and try again.');
            }
        };
        navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
        const timer = setTimeout(setup, 0);
        return () => {
            closed = true;
            clearTimeout(timer);
            stopMeter?.();
            navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
            stop(local.current);
            local.current = null;
        };
    }, [video, mic, camera, attempt]);

    useEffect(()=>{
        let active = true;
        setConfig(null);
        setNetworkError('');
        fetchIce().then(next=>{if(active)setConfig(next);}).catch(err=>{
            if (active) setNetworkError(err.response?.data?.error || 'Cannot reach the calling service.');
        });
        return ()=>{active=false;};
    },[attempt,online]);

    const place = () => {
        if (!getSocket()?.connected || !local.current) return;
        const stream = local.current;
        stream.getAudioTracks().forEach(track => { track.enabled = !muted; });
        stream.getTracks().forEach(track => { track.onended = null; });
        // Transfer ownership. Only the active call may release these tracks now.
        local.current = null;
        startCall(target, mode, person, stream, config);
        onClose();
    };
    const selector = (kind, label, value, change) => {
        const inputs = devices.filter(device => device.kind === kind && device.deviceId);
        if (!inputs.length) return null;
        return <label>{label}
            <select value={value} onChange={e => change(e.target.value)}>
                <option value="">Default {label.toLowerCase()}</option>
                {inputs.map((device, i) => <option key={device.deviceId} value={device.deviceId}>
                    {device.label || label + ' ' + (i + 1)}
                </option>)}
            </select>
        </label>;
    };
    const routed = config?.iceTransportPolicy === 'relay';
    const groupServer = target?.chatId && config?.groupServer;
    const google = config?.iceServers.some(server=>String(server.urls).includes('stun.l.google.com'));
    const route = !config ? 'Checking connection…' :
        config.managedTurn ? 'End-to-end encrypted · Private relay' + (groupServer?' · Up to 32 people':'') :
        routed ? 'Relay only · Your IP is hidden from participants.' :
        groupServer ? 'Encrypted group server · Up to 32 people.' :
        'Direct calls can reveal your IP to participants.' + (google ? ' Google STUN helps connect you.' : '');
    return <Modal isOpen title="Before you call" onClose={onClose}>
        <div className="call-setup call-lobby">
            <div className="call-preview">
                <div className="lobby-avatar">
                    {person?.avatar || target?.chatAvatar ?
                        <img src={person?.avatar || target?.chatAvatar} alt="" className="w-full h-full object-cover"/> :
                        <AvatarFallback name={name} variant={target?.chatId?'group':'person'}/>}
                </div>
                {video && <video autoPlay playsInline muted ref={preview} aria-label="Camera preview"
                    onResize={({currentTarget:v})=>{
                        const height = Math.min(v.videoWidth,v.videoHeight);
                        setResolution(height ? ' · '+height+'p' : '');
                    }} />}
                <span className="lobby-badge">{video ? <Camera size={14}/> : <Phone size={14}/>}
                    {video ? 'Preview'+resolution : 'Voice call'}</span>
                <div className="preview-label"><strong className="truncate">{name}</strong>
                    <button aria-label={muted ? 'Unmute before calling' : 'Mute before calling'} aria-pressed={muted}
                        disabled={status !== 'ready'} onClick={() => setMuted(!muted)}>
                        {muted ? <MicOff size={18} /> : <Mic size={18} />}
                    </button>
                </div>
            </div>
            <div className="flex items-center gap-3 text-xs muted" role="status">
                {!online ? 'Reconnect to call' : error || (status === 'waiting' ? 'Waiting for device access…' :
                    muted ? 'You’ll join muted' : 'Microphone level')}
                {status === 'ready' && !muted && <div className="mic-meter"><i ref={meter} /></div>}
                {error && <button className="font-semibold" onClick={() => setAttempt(v => v + 1)}>Retry</button>}
            </div>
            {networkError ? <p role="alert" className="text-sm">{networkError} <button className="underline" onClick={()=>setAttempt(v=>v+1)}>Retry</button></p> :
                <div className="lobby-network"><ShieldCheck size={19}/>
                    <div><strong>End-to-end encrypted</strong><p>{route}</p></div>
                </div>}
            {selector('audioinput', 'Microphone', mic, setMic)}
            {video && selector('videoinput', 'Camera', camera, setCamera)}
            <div className="lobby-actions">
                <button className="filters-action" onClick={() => setMode(video ? 'audio' : 'video')}>
                    {video ? 'Audio only' : 'Use video'}
                </button>
                <button className="round-action" disabled={!online || !config || status !== 'ready'} onClick={place}>
                    {video ? <Video size={17} /> : <Phone size={17} />} Start {mode} call
                </button>
            </div>
        </div>
    </Modal>;
}
