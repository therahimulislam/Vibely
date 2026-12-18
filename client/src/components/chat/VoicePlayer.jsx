import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { formatDuration } from '../../utils/conversation';
import { playExclusively, releaseAudio, rememberPosition, resumePosition } from '../../utils/audio';

const speeds = [1, 1.25, 1.5, 2];

export default function VoicePlayer({ src, voice, id }) {
    const ref = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [failed, setFailed] = useState(false);
    const [time, setTime] = useState(() => resumePosition(id));
    const [duration, setDuration] = useState(voice?.duration || 0);
    const [speed, setSpeed] = useState(1);
    const progress = duration ? Math.min(1, time / duration) : 0;

    useEffect(() => {
        const audio = ref.current;
        setFailed(false);
        return () => {
            audio.pause();
            releaseAudio(audio);
        };
    }, [src]);

    const toggle = async () => {
        const audio = ref.current;
        if (!audio.paused) return audio.pause();
        if (failed) audio.load();
        setFailed(false);
        audio.playbackRate = speed;
        try { await audio.play(); } catch (err) { if (err.name !== 'AbortError') setFailed(true); }
    };

    const readDuration = () => {
        const seconds = ref.current?.duration;
        if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds);
    };
    return <div className="voice-player">
        <audio ref={ref} src={src} preload="metadata"
            onLoadedMetadata={() => {
                readDuration();
                const position = resumePosition(id);
                if (position) ref.current.currentTime = position;
            }}
            onDurationChange={readDuration}
            onPlay={() => { playExclusively(ref.current); setPlaying(true); }}
            onPause={() => setPlaying(false)}
            onTimeUpdate={e => {
                const position = e.currentTarget.currentTime;
                setTime(position);
                rememberPosition(id, position);
            }}
            onEnded={e => {
                if (!duration && Number.isFinite(e.currentTarget.currentTime)) setDuration(e.currentTarget.currentTime);
                setTime(0);
                rememberPosition(id, 0);
                setPlaying(false);
            }}
            onError={() => { setFailed(true); setPlaying(false); }} />
        <button className="voice-play" aria-label={failed ? 'Retry playback' : playing ? 'Pause voice note' : 'Play voice note'} onClick={toggle}>
            {failed ? <RotateCcw size={18} /> : playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <div className="voice-timeline">
            <div className="wave-bars" aria-hidden="true">
                {voice?.peaks?.length ? voice.peaks.map((value, i, bars) =>
                    <i key={i} style={{ height: Math.max(11, value) + '%', opacity: i / bars.length < progress ? 1 : .4 }} />)
                    : <div className="voice-line"><i style={{ width: progress * 100 + '%' }} /></div>}
            </div>
            <input type="range" aria-label="Seek voice note" min="0" max={duration || 1} step=".05"
                disabled={!duration} value={Math.min(time, duration)} aria-valuetext={formatDuration(time)}
                onChange={e => {
                    const position = Number(e.target.value);
                    ref.current.currentTime = position;
                    setTime(position);
                    rememberPosition(id, position);
                }} />
            <small>{failed ? 'Cannot play audio' : formatDuration(time) + (duration ? ' / ' + formatDuration(duration) : '')}</small>
        </div>
        <button className="voice-speed" aria-label={'Playback speed ' + speed + '×'} onClick={() => {
            const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
            ref.current.playbackRate = next;
            setSpeed(next);
        }}>{speed}×</button>
    </div>;
}
