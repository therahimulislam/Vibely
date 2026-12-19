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

// Build an in-memory looping PCM WAV Blob URL so ringtones keep playing smoothly
// even in background tabs (without external asset requests or timer throttling).
const SAMPLE_RATE = 22050;
function encodeWav(samples) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const write = (offset, text) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    write(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const clamped = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    }
    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function buildRingtoneUrl() {
    // Gentle modern chime motif (G5 - B5 - D6 - G6, echoed softly) over a 3.2s loop.
    const duration = 3.2;
    const total = Math.floor(SAMPLE_RATE * duration);
    const out = new Float32Array(total);
    const notes = [
        [0.00, 0.38, 783.99, 0.30],
        [0.18, 0.42, 987.77, 0.28],
        [0.36, 0.46, 1174.66, 0.26],
        [0.54, 0.62, 1567.98, 0.24],
        [1.10, 0.36, 783.99, 0.24],
        [1.28, 0.40, 987.77, 0.22],
        [1.46, 0.50, 1174.66, 0.21],
        [1.64, 0.72, 1318.51, 0.19],
    ];
    for (const [start, len, freq, amp] of notes) {
        const s0 = Math.floor(start * SAMPLE_RATE);
        const s1 = Math.min(total, Math.floor((start + len) * SAMPLE_RATE));
        for (let i = s0; i < s1; i++) {
            const t = (i - s0) / SAMPLE_RATE;
            const attack = Math.min(1, t / 0.015);
            const decay = Math.exp(-t * 4.8);
            const wave = Math.sin(2 * Math.PI * freq * t) + 0.28 * Math.sin(2 * Math.PI * freq * 2 * t);
            out[i] += wave * amp * attack * decay;
        }
    }
    return encodeWav(out);
}

function buildRingbackUrl() {
    // Classic soft dual-tone ringback (440 + 480 Hz): 1.4s on, 2.6s pause.
    const duration = 4.0;
    const total = Math.floor(SAMPLE_RATE * duration);
    const out = new Float32Array(total);
    const active = Math.floor(1.4 * SAMPLE_RATE);
    for (let i = 0; i < active; i++) {
        const t = i / SAMPLE_RATE;
        const fadeIn = Math.min(1, t / 0.04);
        const fadeOut = Math.min(1, (active - i) / (0.06 * SAMPLE_RATE));
        out[i] = (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 0.11 * fadeIn * fadeOut;
    }
    return encodeWav(out);
}

let sharedCtx = null;
let ringtoneUrl = null;
let ringbackUrl = null;
let ringtoneAudio = null;
let ringbackAudio = null;
let vibrateTimer = null;
let ringtoneActive = false;
let ringbackActive = false;
let ringtoneMuted = false;
let ringtoneCallbacks = null;
let unlockBound = false;

export function getSharedAudioContext() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
        sharedCtx ||= new Ctx();
        if (sharedCtx.state === 'suspended') sharedCtx.resume().catch(() => {});
        return sharedCtx;
    } catch {
        return null;
    }
}

function tryPlay(audio, callbacks) {
    if (!audio) return;
    const result = audio.play();
    if (result && typeof result.then === 'function') {
        result.then(() => {
            callbacks?.onBlocked?.(false);
            callbacks?.onPlaying?.();
        }).catch(() => {
            callbacks?.onBlocked?.(true);
        });
    }
}

function unlockMedia() {
    getSharedAudioContext();
    if (ringtoneActive && !ringtoneMuted && ringtoneAudio?.paused) {
        tryPlay(ringtoneAudio, ringtoneCallbacks);
    }
    if (ringbackActive && ringbackAudio?.paused) {
        tryPlay(ringbackAudio);
    }
}

function ensureUnlockListener() {
    if (unlockBound || typeof window === 'undefined') return;
    unlockBound = true;
    for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
        window.addEventListener(evt, unlockMedia, { passive: true, capture: true });
    }
}

if (typeof window !== 'undefined') ensureUnlockListener();

export function startRingtone(callbacks = {}) {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    ensureUnlockListener();
    stopRingback();
    ringtoneActive = true;
    ringtoneMuted = false;
    ringtoneCallbacks = callbacks;
    try {
        ringtoneUrl ||= buildRingtoneUrl();
        if (!ringtoneAudio) {
            ringtoneAudio = new Audio(ringtoneUrl);
            ringtoneAudio.loop = true;
            ringtoneAudio.preload = 'auto';
        }
        ringtoneAudio.volume = 0.65;
        ringtoneAudio.muted = false;
        ringtoneAudio.currentTime = 0;
        tryPlay(ringtoneAudio, callbacks);
    } catch {
        callbacks?.onBlocked?.(true);
    }
    clearInterval(vibrateTimer);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate([320, 180, 320]); } catch { /* Optional */ }
        vibrateTimer = setInterval(() => {
            if (!ringtoneActive || ringtoneMuted) return;
            try { navigator.vibrate([320, 180, 320]); } catch { /* Optional */ }
        }, 3000);
    }
}

export function resumeRingtone() {
    if (!ringtoneActive) return;
    ringtoneMuted = false;
    getSharedAudioContext();
    if (ringtoneAudio) {
        ringtoneAudio.muted = false;
        tryPlay(ringtoneAudio, ringtoneCallbacks);
    }
}

export function setRingtoneMuted(muted) {
    ringtoneMuted = !!muted;
    if (ringtoneAudio) {
        ringtoneAudio.muted = ringtoneMuted;
        if (!ringtoneMuted && ringtoneActive && ringtoneAudio.paused) {
            tryPlay(ringtoneAudio, ringtoneCallbacks);
        }
    }
    if (ringtoneMuted && typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(0); } catch { /* Optional */ }
    }
}

export function stopRingtone() {
    ringtoneActive = false;
    ringtoneCallbacks = null;
    clearInterval(vibrateTimer);
    vibrateTimer = null;
    if (ringtoneAudio) {
        ringtoneAudio.pause();
        try { ringtoneAudio.currentTime = 0; } catch { /* Ignore */ }
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(0); } catch { /* Optional */ }
    }
}

export function startRingback() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    ensureUnlockListener();
    stopRingtone();
    ringbackActive = true;
    try {
        ringbackUrl ||= buildRingbackUrl();
        if (!ringbackAudio) {
            ringbackAudio = new Audio(ringbackUrl);
            ringbackAudio.loop = true;
            ringbackAudio.preload = 'auto';
        }
        ringbackAudio.volume = 0.45;
        ringbackAudio.currentTime = 0;
        tryPlay(ringbackAudio);
    } catch { /* Audio output is optional in restricted environments. */ }
}

export function stopRingback() {
    ringbackActive = false;
    if (ringbackAudio) {
        ringbackAudio.pause();
        try { ringbackAudio.currentTime = 0; } catch { /* Ignore */ }
    }
}

if (typeof window !== 'undefined') {
    const cleanupAllAudio = () => {
        playing?.pause();
        playing = null;
        stopRingtone();
        stopRingback();
        positions.clear();
    };
    window.addEventListener('vibely:logout', cleanupAllAudio);
    window.addEventListener('pagehide', () => {
        stopRingtone();
        stopRingback();
    });
}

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
