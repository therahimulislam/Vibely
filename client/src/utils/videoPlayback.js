import {
    ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat,
} from 'mediabunny';

// Repackage compatible encoded streams without changing the original file.
export async function playableVideo(file, signal) {
    signal.throwIfAborted();
    const input = new Input({source:new BlobSource(file), formats:ALL_FORMATS});
    try {
        const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
        const codec = await video?.getCodec();
        const sound = await audio?.getCodec();
        const web = ['vp8','vp9','av1'].includes(codec) && (!audio || ['opus','vorbis'].includes(sound));
        const mp4 = ['avc','hevc','av1','vp9'].includes(codec) && (!audio || ['aac','mp3','opus'].includes(sound));
        if (!web && !mp4) throw Error('Unsupported playback format');
        const target = new BufferTarget();
        const format = web ? new WebMOutputFormat() : new Mp4OutputFormat({fastStart:'in-memory'});
        const conversion = await Conversion.init({
            input, output:new Output({format,target}), tracks:'primary', tags:{}, showWarnings:false,
            video:{codec}, audio:audio ? {codec:sound} : {discard:true},
        });
        if (!conversion.isValid || !conversion.utilizedTracks.includes(video) ||
            (audio && !conversion.utilizedTracks.includes(audio))) throw Error('Cannot play all tracks');
        const cancel = () => conversion.cancel().catch(() => {});
        signal.throwIfAborted();
        signal.addEventListener('abort',cancel,{once:true});
        try {
            await conversion.execute();
            signal.throwIfAborted();
            return new Blob([target.buffer], {type:web ? 'video/webm' : 'video/mp4'});
        } finally {
            signal.removeEventListener('abort',cancel);
        }
    } finally {
        input.dispose();
    }
}
