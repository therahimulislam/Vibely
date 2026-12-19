import { MAX_FILE_BYTES } from '../../utils/vault';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Square, Trash2 } from 'lucide-react';
import { monitorInput } from '../../utils/audio';
import { formatDuration, waveform } from '../../utils/conversation';

export default function VoiceRecorder({ onDiscard, onReady }) {
    const recorder = useRef(null);
    const [state, setState] = useState('requesting');
    const [time, setTime] = useState(0);
    const [levels, setLevels] = useState([]);
    const [error, setError] = useState('');

    useEffect(() => {
        let closed = false, stream, stopMeter, timer, started, elapsed = 0;
        const chunks = [], samples = [];
        const cleanup = () => {
            clearInterval(timer);
            stopMeter?.();
            stopMeter = null;
            stream?.getTracks().forEach(track => track.stop());
        };
        const fail = (reason) => {
            cleanup();
            if (!closed) setError(reason);
        };
        async function record() {
            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
                return fail('This browser cannot record voice notes.');
            }
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
                if (closed) return cleanup();
                const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
                    .find(type => MediaRecorder.isTypeSupported?.(type));
                const device = new MediaRecorder(stream, mimeType ? { mimeType } : {});
                recorder.current = device;
                device.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
                device.onerror = () => { device.onstop = null; fail('Recording stopped. Check your microphone.'); };
                const duration = () => elapsed + (started == null ? 0 : (performance.now() - started) / 1000);
                device.onpause = () => { elapsed = duration(); started = null; setState('paused'); };
                device.onresume = () => { started = performance.now(); setState('recording'); };
                device.onstop = () => {
                    cleanup();
                    if (closed) return;
                    if (!chunks.length || duration() < 0.25) return fail('Hold on a little longer to record a note.');
                    const type = (device.mimeType || chunks[0].type || 'audio/webm').split(';')[0];
                    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
                    const file = new File(chunks, 'voice-note-' + Date.now() + '.' + ext, { type });
                    if (file.size > MAX_FILE_BYTES) return fail('This note exceeds 25 MB. Try a shorter recording.');
                    onReady(file, { duration: Math.min(duration(), 3600), peaks: waveform(samples) });
                };
                device.start();
                started = performance.now();
                setState('recording');
                stopMeter = monitorInput(stream, level => {
                    if (device.state !== 'recording') return;
                    samples.push(Math.round(Math.sqrt(level) * 10));
                    setLevels(samples.slice(-36));
                });
                timer = setInterval(() => {
                    setTime(Math.floor(duration()));
                    if (duration() >= 3600 && device.state !== 'inactive') device.stop();
                }, 200);
            } catch (err) {
                fail(err.name === 'NotAllowedError' ? 'Allow microphone access to record.' : 'Microphone unavailable. Check your device.');
            }
        }
        const request = setTimeout(record, 0);
        return () => {
            clearTimeout(request);
            closed = true;
            const device = recorder.current;
            if (device) {
                device.onstop = device.ondataavailable = device.onpause = device.onresume = device.onerror = null;
                if (device.state !== 'inactive') device.stop();
            }
            cleanup();
        };
    }, [onReady]);

    const paused = state === 'paused';
    return <div className="recording-strip spring-in">
        <button className="icon-button" aria-label="Discard recording" onClick={onDiscard}><Trash2 size={18} /></button>
        {error || state === 'requesting' ? <span role="status">{error || 'Waiting for microphone…'}</span> : <>
            <span role="status" className="tabular-nums"><i className={paused ? '' : 'recording-dot'} />
                {paused ? 'Paused ' : 'Recording '}{formatDuration(time)}</span>
            <div className="wave-bars" aria-hidden="true">
                {levels.map((level, i) => <i key={i} style={{ height: Math.max(10, level) + '%' }} />)}
            </div>
            <button className="icon-button" aria-label={paused ? 'Resume recording' : 'Pause recording'}
                onClick={() => paused ? recorder.current.resume() : recorder.current.pause()}>
                {paused ? <Play size={18} /> : <Pause size={18} />}
            </button>
            <button className="round-action" aria-label="Stop recording" onClick={() => recorder.current.stop()}>
                <Square size={15} fill="currentColor" />
            </button>
        </>}
    </div>;
}
