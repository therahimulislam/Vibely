import toast from 'react-hot-toast';
import useCallStore from '../store/useCallStore';
import {cameraOutput,hdVideo,mixPresentation} from './cameraStudio';

const state = useCallStore.getState;
const stop = stream => stream?.getTracks().forEach(t=>t.stop());

export function createCallMedia(replace, notify) {
    let original, output, display, mix, generation = 0;
    let pendingCamera;
    function discardCamera() {
        pendingCamera?.stop();
        pendingCamera=null;
    }

    function dispose() {
        generation++;
        discardCamera();
        output?.dispose();
        mix?.dispose();
        stop(original);
        stop(display);
        original = output = display = mix = null;
    }

    async function prepareVideo(id) {
        if (state().mediaBusy || state().isScreenSharing || state().securing) return false;
        const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{...hdVideo,facingMode:'user'}});
        const camera=stream.getVideoTracks()[0];
        if (state().videoRequest?.id!==id || state().videoRequest.cancelled || camera?.readyState!=='live') {
            stop(stream);
            return false;
        }
        pendingCamera=camera;
        return true;
    }

    async function startVideo() {
        const camera=pendingCamera;
        pendingCamera=null;
        if (!camera || camera.readyState!=='live') return false;
        let started=false;
        await update(async (call,current)=>{
            await replace('video',camera);
            if (!current()) return;
            original=new MediaStream([original.getAudioTracks()[0],camera]);
            useCallStore.setState({localStream:original,callType:'video',isVideoOff:false,
                cameraFacing:camera.getSettings().facingMode || 'user',videoRequest:null});
            notify('video',true,true);
            started=true;
        },'Could not start video. Staying on audio.');
        if (!started) camera.stop();
        return started;
    }

    async function switchToAudio() {
        const version=generation;
        if (state().mediaBusy) await new Promise(resolve=>{
            const unsubscribe=useCallStore.subscribe(call=>{
                if (!call.mediaBusy) { unsubscribe(); resolve(); }
            });
        });
        if (version!==generation) return;
        if (display) await stopShare();
        if (version!==generation) return;
        await update(async ()=>{
            const mic=original.getAudioTracks()[0];
            output?.dispose();
            output=null;
            original.getVideoTracks().forEach(track=>track.stop());
            original=new MediaStream([mic]);
            useCallStore.setState({localStream:original,callType:'audio',cameraEffect:'Natural',
                isVideoOff:false,videoRequest:null});
            notify('video',false,true);
            await replace('video',null);
        },'Camera stopped. Could not remove the video track.',true);
    }

    function toggleAudio() {
        const mic = (original || state().localStream)?.getAudioTracks()[0];
        if (!mic) return;
        mic.enabled = !mic.enabled;
        useCallStore.setState({isAudioMuted:!mic.enabled});
        notify('audio',mic.enabled);
    }

    function toggleVideo() {
        const call = state();
        if (call.isScreenSharing || call.callType !== 'video' || call.mediaBusy) return;
        if (call.isVideoOff && original?.getVideoTracks()[0]?.readyState==='ended') {
            return selectCamera(call.cameraEffect,false,true);
        }
        for (const stream of [original,call.localStream]) {
            for (const track of stream?.getVideoTracks() || []) track.enabled = call.isVideoOff;
        }
        useCallStore.setState({isVideoOff:!call.isVideoOff});
        notify('video',call.isVideoOff);
    }

    async function update(work, message, stopping = false) {
        const call = state();
        if (call.mediaBusy || (!stopping && call.securing) || !call.localStream) return;
        original ||= call.localStream;
        const version = generation;
        const current = () => generation === version && !!state().localStream;
        useCallStore.setState({mediaBusy:true});
        try { await work(call,current); }
        catch (err) {
            if (current() && err.name !== 'NotAllowedError') toast.error(message);
            if (current() && err.name === 'NotAllowedError' && !err.message?.includes('Permission denied')) toast.error('Access was not granted.');
        } finally {
            if (current()) useCallStore.setState({mediaBusy:false});
        }
    }

    function selectCamera(effect, switchDevice = false, recover = false) {
        if (state().isScreenSharing || state().callType !== 'video') return;
        return update(async (call,current) => {
            const old = original.getVideoTracks()[0];
            let source = old, next;
            let facing = call.cameraFacing;
            try {
                if (switchDevice || recover) {
                    const settings = old.getSettings();
                    const list = await cameras();
                    if (!current()) return;
                    const index = list.findIndex(d=>d.deviceId===settings.deviceId);
                    const device = typeof switchDevice==='string' ? list.find(d=>d.deviceId===switchDevice)
                        : list.length>1 ? list[(index+1)%list.length] : null;
                    if (typeof switchDevice==='string' && !device) throw Error('Camera disconnected');
                    const open = async constraints => {
                        const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{...hdVideo,...constraints}});
                        return stream.getVideoTracks()[0];
                    };
                    if (recover) {
                        source = await open({facingMode:facing});
                    } else {
                        if (list.length < 2 && !settings.facingMode) return toast('No other camera found.');
                        facing = (settings.facingMode || facing) === 'user' ? 'environment' : 'user';
                        const video = !device ? {facingMode:{exact:facing}} : {deviceId:{exact:device.deviceId}};
                        try {
                            source = await open(video);
                        } catch (error) {
                            // Some mobile devices cannot open both lenses at once.
                            if (!current() || !['NotReadableError','AbortError'].includes(error.name)) throw error;
                            old.stop();
                            try {
                                source = await open(video);
                            } catch {
                                if (!current()) return;
                                source = await open(settings.deviceId ? {deviceId:{exact:settings.deviceId}} : {facingMode:settings.facingMode});
                                toast('Other camera unavailable. Restored your camera.');
                            }
                        }
                    }
                    facing = source.getSettings().facingMode || 'user';
                }
                if (!current()) throw Error();
                next = await cameraOutput(source,effect);
                next.track.enabled = source.enabled = recover || !call.isVideoOff;
                if (!current()) throw Error();
                await replace('video',next.track);
                if (!current()) throw Error();
                const mic = original.getAudioTracks()[0];
                original = new MediaStream([mic,source]);
                output?.dispose();
                output = next;
                if (source !== old) old.stop();
                useCallStore.setState({localStream:new MediaStream([mic,next.track]),cameraEffect:effect,
                    cameraFacing:facing,isVideoOff:recover ? false : call.isVideoOff});
                if (recover) notify('video',true);
            } catch (error) {
                next?.dispose();
                if (source !== old) source?.stop();
                if (current() && old.readyState==='ended') {
                    output?.dispose();
                    output = null;
                    useCallStore.setState({isVideoOff:true});
                    notify('video',false);
                }
                throw error;
            }
        },switchDevice ? 'Could not switch cameras. Check the other camera is available.' : 'This effect is unavailable on your device.');
    }

    function stopShare() {
        if (!display) return;
        return update(async (call,current) => {
            const camera = output?.track || original.getVideoTracks()[0];
            const mic = original.getAudioTracks()[0];
            const raw = original.getVideoTracks()[0];
            if (raw) raw.enabled = !call.isVideoOff;
            if (camera) camera.enabled = !call.isVideoOff;
            try {
                const results = await Promise.allSettled([
                    mix?.track !== mic && replace('audio',mic),
                    replace('video',camera || null),
                ]);
                if (results.some(r=>r.status==='rejected')) throw Error('Media restoration failed');
            } finally {
                if (current()) {
                    const shared = display;
                    display = null;
                    stop(shared);
                    mix?.dispose();
                    mix = null;
                    useCallStore.setState({localStream:new MediaStream(camera ? [mic,camera] : [mic]),
                        isScreenSharing:false,sharingAudio:false});
                    notify('screen',false);
                    notify('video',!!camera && !call.isVideoOff);
                }
            }
        },'Sharing stopped. Could not restore all tracks.',true);
    }

    function toggleScreenShare() {
        if (display) return stopShare();
        if (!navigator.mediaDevices?.getDisplayMedia) return toast.error('Screen sharing needs a supported desktop browser.');
        return update(async (call,current) => {
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video:{frameRate:{ideal:24,max:30}},audio:true,systemAudio:'include',selfBrowserSurface:'exclude',
            });
            const screen = stream.getVideoTracks()[0];
            let mixer;
            try {
                if (!current()) throw Error();
                const mic = original.getAudioTracks()[0];
                mixer = await mixPresentation(mic,stream);
                if (!current() || screen.readyState !== 'live') throw Error();
                screen.contentHint = 'detail';
                await replace('video',screen);
                try {
                    if (!current()) throw Error();
                    if (mixer.track !== mic) await replace('audio',mixer.track);
                } catch (err) {
                    if (current()) await replace('video',call.localStream.getVideoTracks()[0] || null);
                    throw err;
                }
                if (!current()) throw Error();
                display = stream;
                mix = mixer;
                screen.onended = stopShare;
                original.getVideoTracks().forEach(t=>{t.enabled=false;});
                useCallStore.setState({localStream:new MediaStream([mixer.track,screen]),isScreenSharing:true,
                    sharingAudio:!!stream.getAudioTracks().length});
                notify('screen',true);
                notify('video',true);
                if (screen.readyState !== 'live') setTimeout(stopShare,0);
            } catch (error) {
                stop(stream);
                mixer?.dispose();
                throw error;
            }
        },'Could not share this screen. Check browser and system permissions.');
    }

    function toggleSharedAudio() {
        const track = display?.getAudioTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        useCallStore.setState({sharingAudio:track.enabled});
    }

    async function cameras() {
        const devices = await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
        return devices.filter(d=>d.kind==='videoinput' && d.deviceId);
    }

    return {prepareVideo,startVideo,switchToAudio,discardCamera,cameras,activeCamera:()=>(original || state().localStream)?.getVideoTracks()[0]?.getSettings().deviceId,
        dispose,toggleAudio,toggleVideo,toggleScreenShare,toggleSharedAudio,selectCamera,
        hasDisplayAudio:()=>!!display?.getAudioTracks().length,
        switchCamera:(id=true)=>selectCamera(state().cameraEffect,id)};
}
