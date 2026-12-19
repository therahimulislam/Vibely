import { useEffect, useRef, useState } from 'react';
import { Image, CameraOff } from 'lucide-react';
import Sheet from '../ui/Sheet';
import ActionIcon from '../ui/ActionIcon';

export default function PhotoCamera({close, choose, capture}) {
    const preview = useRef(null);
    const [device, setDevice] = useState('');
    const [nextDevice, setNextDevice] = useState('');
    const [ready, setReady] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        const video = preview.current;
        let stream;
        let closed = false;
        const stop = () => stream?.getTracks().forEach(track => track.stop());
        const open = async () => {
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: {
                        width: {ideal: 1920}, height: {ideal: 1080},
                        ...(device ? {deviceId: {exact: device}} : {facingMode: {ideal: 'environment'}}),
                    },
                });
                if (closed) return stop();
                const [track] = stream.getVideoTracks();
                track.onended = () => {
                    setReady(false);
                    setError('Camera disconnected. Reopen the camera or choose a photo.');
                };
                video.srcObject = stream;
                await video.play();
                if (closed) return;
                setReady(true);
                if (!navigator.mediaDevices.enumerateDevices) return;
                const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
                const cameras = devices.filter(d => d.kind === 'videoinput' && d.deviceId);
                const current = cameras.findIndex(d => d.deviceId === track.getSettings().deviceId);
                if (!closed && cameras.length > 1) setNextDevice(cameras[(current + 1) % cameras.length].deviceId);
            } catch (err) {
                stop();
                if (!closed) setError(err.name === 'NotAllowedError' ?
                    'Allow camera access in your browser or choose a photo.' : 'Camera unavailable. You can choose a photo instead.');
            }
        };
        const request = setTimeout(open, 0);
        return () => {
            closed = true;
            clearTimeout(request);
            stop();
            video.srcObject = null;
        };
    }, [device]);

    const takePhoto = () => {
        const video = preview.current;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        setReady(false);
        const fail = () => {
            video.srcObject?.getTracks().forEach(track => track.stop());
            setError('Could not take the photo. Reopen the camera or choose a photo.');
        };
        try {
            canvas.getContext('2d').drawImage(video, 0, 0);
            canvas.toBlob(blob => {
                if (!video.isConnected) return;
                if (!blob) return fail();
                capture(new File([blob], 'Photo.jpg', {type: 'image/jpeg'}));
            }, 'image/jpeg', .92);
        } catch { fail(); }
    };

    return <Sheet title="Camera" close={close}>
        <div className="camera-frame">
            <video ref={preview} playsInline muted aria-label="Camera preview"/>
            {!ready && <div role="status">{error && <CameraOff size={30}/>}{error || 'Opening camera…'}</div>}
        </div>
        <div className="camera-actions">
            <button className="icon-button" onClick={choose} aria-label="Choose from gallery"><Image size={23}/></button>
            <button className="camera-shutter" aria-label="Take photo" onClick={takePhoto} disabled={!ready}/>
            <button className="icon-button" disabled={!nextDevice || !ready} aria-label="Switch camera" onClick={() => {
                setReady(false);
                setDevice(nextDevice);
                setNextDevice('');
            }}><ActionIcon name="flip"/></button>
        </div>
    </Sheet>;
}
