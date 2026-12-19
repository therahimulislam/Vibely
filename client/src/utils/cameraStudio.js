// All frames and segmentation masks stay in the browser.
export const hdVideo = { width:{ideal:1280}, height:{ideal:720}, frameRate:{ideal:30,max:30} };
export const effects = ['Natural','Warm','Mono','Vivid','Blur','Dusk','Lagoon'];
const filters = {Warm:'sepia(28%) saturate(125%)',Mono:'grayscale(100%) contrast(105%)',Vivid:'saturate(155%) contrast(108%)'};
const backgrounds = {Dusk:['#492969','#cc6f67'],Lagoon:['#0c495c','#3eb996']};

async function segmentation() {
    const {createMask} = await import('./segmentation');
    return createMask();
}

export async function cameraOutput(source, effect) {
    if (effect === 'Natural') return {track:source,dispose(){}};
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([source]);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d',{alpha:true});
    let model, timer, closed = false, track;
    const dispose = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        track?.stop();
        video.pause();
        video.srcObject = null;
        model?.close().catch(()=>{});
    };
    try {
        if (!canvas.captureStream || !ctx || (!('filter' in ctx) && !backgrounds[effect])) throw Error();
        await video.play();
        const width = canvas.width = video.videoWidth || 1280;
        const height = canvas.height = video.videoHeight || 720;
        if (filters[effect]) {
            ctx.filter = filters[effect];
        } else {
            model = await segmentation();
            const gradient = ctx.createLinearGradient(0,0,width,height);
            const colors = backgrounds[effect];
            if (colors) {
                gradient.addColorStop(0,colors[0]);
                gradient.addColorStop(1,colors[1]);
            }
            model.onResults(({image,segmentationMask}) => {
                if (closed) return;
                ctx.save();
                ctx.clearRect(0,0,width,height);
                ctx.drawImage(segmentationMask,0,0,width,height);
                ctx.globalCompositeOperation = 'source-in';
                ctx.drawImage(image,0,0,width,height);
                ctx.globalCompositeOperation = 'destination-over';
                if (colors) {
                    ctx.fillStyle = gradient;
                    ctx.fillRect(0,0,width,height);
                } else {
                    ctx.filter = 'blur(18px)';
                    ctx.drawImage(image,-36,-36,width+72,height+72);
                }
                ctx.restore();
            });
        }
        const render = async () => {
            if (closed) return;
            if (source.enabled) {
                if (model) await model.send({image:video});
                else ctx.drawImage(video,0,0,width,height);
            }
            if (!closed) timer = setTimeout(()=>render().catch(dispose),model ? 40 : 33);
        };
        await render();
        track = canvas.captureStream(30).getVideoTracks()[0];
        track.enabled = source.enabled;
        return {track,dispose};
    } catch (error) {
        dispose();
        throw error;
    }
}

export async function mixPresentation(mic, display) {
    const shared = display.getAudioTracks()[0];
    if (!shared) return {track:mic,dispose(){}};
    const Context = window.AudioContext || window.webkitAudioContext;
    const context = new Context();
    const output = context.createMediaStreamDestination();
    const dispose = () => {
        output.stream.getTracks().forEach(track=>track.stop());
        context.close().catch(()=>{});
    };
    try {
        for (const track of [mic,shared]) {
            context.createMediaStreamSource(new MediaStream([track])).connect(output);
        }
        await context.resume();
        return {track:output.stream.getAudioTracks()[0],dispose};
    } catch (error) { dispose(); throw error; }
}
