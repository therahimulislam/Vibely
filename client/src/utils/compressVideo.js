import { MAX_FILE_BYTES } from './vault';
import {
    ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat,
} from 'mediabunny';

// Loaded on demand. Documents bypass this module, including videos sent as files.
export async function compressVideo(file, signal, onProgress) {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error('Missing video');
        const [w, h, audio, duration] = await Promise.all([
            track.getDisplayWidth(), track.getDisplayHeight(), input.getPrimaryAudioTrack(), input.computeDuration(),
        ]);
        const scale = Math.min(1, 1280 / Math.max(w, h), 720 / Math.min(w, h));
        const even = n => Math.max(2, Math.floor(n * scale / 2) * 2);
        const width = even(w), height = even(h);
        const budget = file.size * 8 * 0.75 / Math.max(duration, 0.1);
        const bitrate = Math.round(Math.max(96000, Math.min(1800000, width * height * 2,
            budget - (audio ? 96000 : 0))));

        // A browser might support AVC but lack AAC encoding. Try WebM with Opus
        // in that case, and refuse a conversion that would strip the soundtrack.
        for (const [codec, sound, ext] of [['avc', 'aac', 'mp4'], ['vp9', 'opus', 'webm'], ['vp8', 'opus', 'webm']]) {
            signal.throwIfAborted();
            const target = new BufferTarget();
            const format = ext === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
            const conversion = await Conversion.init({
                input, output: new Output({ format, target }), tracks: 'primary', tags: {}, showWarnings: false,
                video: { codec, width, height, fit: 'contain', bitrate, forceTranscode: true },
                audio: { codec: sound, bitrate: 96000 },
            });
            if (!conversion.isValid || !conversion.utilizedTracks.includes(track) ||
                (audio && !conversion.utilizedTracks.includes(audio))) continue;
            signal.throwIfAborted();
            const cancel = () => conversion.cancel().catch(() => {});
            signal.addEventListener('abort', cancel, { once: true });
            try {
                conversion.onProgress = progress => onProgress(Math.round(progress * 100));
                await conversion.execute();
                signal.throwIfAborted();
                if (!target.buffer?.byteLength || target.buffer.byteLength > MAX_FILE_BYTES) break;
                return new File([target.buffer], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: 'video/' + ext });
            } finally {
                signal.removeEventListener('abort', cancel);
            }
        }
        throw new Error('No compatible encoder');
    } finally {
        input.dispose();
    }
}
