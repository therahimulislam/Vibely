// No connection to the speakers. Only a local amplitude envelope leaves this graph.
export function monitorInput(stream, onSample) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context || !stream.getAudioTracks().length) return () => {};
    let context;
    try {
        context = new Context();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        const values = new Uint8Array(analyser.fftSize);
        context.createMediaStreamSource(stream).connect(analyser);
        context.resume().catch(() => {});
        const timer = setInterval(() => {
            analyser.getByteTimeDomainData(values);
            let energy = 0;
            for (const value of values) energy += (value - 128) ** 2;
            onSample(Math.min(100, Math.round(Math.sqrt(energy / values.length) * 4)));
        }, 75);
        return () => { clearInterval(timer); context.close().catch(() => {}); };
    } catch {
        context?.close().catch(() => {});
        return () => {};
    }
}

let playing = null;
const positions = new Map();
if (typeof window !== 'undefined') window.addEventListener('vibely:logout', () => {
    playing?.pause();
    playing = null;
    positions.clear();
});

export function playExclusively(audio) {
    if (playing !== audio) playing?.pause();
    playing = audio;
}
export function releaseAudio(audio) {
    if (playing === audio) playing = null;
}
export function rememberPosition(id, seconds) {
    if (!id) return;
    positions.delete(id);
    if (seconds > 0) positions.set(id, seconds);
    if (positions.size > 100) positions.delete(positions.keys().next().value);
}
export const resumePosition = id => positions.get(id) || 0;
