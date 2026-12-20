import { useEffect, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';

function time(seconds) {
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export default function StatusVideoEditor({ src, movie, look, thumbnails }) {
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [duration, setDuration] = useState(0);
    const [position, setPosition] = useState(0);
    const [error, setError] = useState(false);
    const hasDuration = Number.isFinite(duration) && duration > 0;
    useEffect(() => {
        const pauseWhenHidden = () => { if (document.hidden) movie.current?.pause(); };
        document.addEventListener('visibilitychange', pauseWhenHidden);
        return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
    }, [movie]);
    function toggle() {
        const node = movie.current;
        if (node.paused) node.play().catch(e => { if (e.name !== 'AbortError') setError(true); });
        else node.pause();
    }
    function updateThumbnails({ currentTarget: node }) {
        // Sample the same frame for each look without starting extra players.
        const side = Math.min(node.videoWidth, node.videoHeight);
        if (!side || node.readyState < 2) return;
        const [first, ...others] = thumbnails.current;
        if (!first) return;
        first.getContext('2d')?.drawImage(node, (node.videoWidth-side)/2, (node.videoHeight-side)/2,
            side, side, 0, 0, first.width, first.height);
        for (const canvas of others) {
            canvas?.getContext('2d')?.drawImage(first, 0, 0);
        }
    }
    return <>
        <video ref={movie} playsInline src={src} data-look={look} muted={muted} onClick={toggle}
            onLoadedData={updateThumbnails} onDurationChange={e => setDuration(e.currentTarget.duration)}
            onTimeUpdate={e => { setPosition(e.currentTarget.currentTime); updateThumbnails(e); }}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setError(true)}/>
        {error ? <p role="alert">This browser can’t preview this video.</p> :
            <div className="studio-player">
                <button aria-label={playing ? 'Pause video' : 'Play video'} onClick={toggle}>
                    {playing ? <Pause/> : <Play fill="currentColor"/>}
                </button>
                <time>{time(position)}</time>
                {hasDuration && <>
                    <input type="range" aria-label="Seek video" min="0" max={duration} step=".01" value={position}
                        onChange={e => { movie.current.currentTime = Number(e.target.value); setPosition(Number(e.target.value)); }}/>
                    <time>{time(duration)}</time>
                </>}
                <button aria-label={muted ? 'Unmute preview' : 'Mute preview'} title="Preview audio only"
                    onClick={() => setMuted(!muted)}>{muted ? <VolumeX/> : <Volume2/>}</button>
            </div>}
    </>;
}
