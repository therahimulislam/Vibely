import { useEffect, useRef, useState } from 'react';
import { X, Download, ZoomIn, ZoomOut } from 'lucide-react';
import { downloadAttachment } from '../../utils/media';

export default function ImagePreview({ imageUrl, fileName, onClose }) {
    const ref = useRef(null);
    const [zoom, setZoom] = useState(false);
    const [failed, setFailed] = useState(false);
    const isLocalUrl = typeof imageUrl === 'string' && (imageUrl.startsWith('blob:') || imageUrl.startsWith('data:'));

    useEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    useEffect(() => {
        setFailed(false);
    }, [imageUrl]);

    const handleDownload = (e) => {
        if (!isLocalUrl && fileName) {
            e.preventDefault();
            downloadAttachment(imageUrl, fileName);
        }
    };

    return <dialog aria-label="Photo viewer" ref={ref} onCancel={onClose} className="photo-viewer">
        <nav>
            <button aria-label={zoom ? 'Fit photo' : 'Zoom in'} onClick={() => setZoom(!zoom)} disabled={failed}>
                {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
            </button>
            <a
                href={imageUrl}
                download={fileName || true}
                target={isLocalUrl ? undefined : '_blank'}
                rel={isLocalUrl ? undefined : 'noreferrer'}
                onClick={handleDownload}
                aria-label="Download photo"
            >
                <Download size={20} />
            </a>
            <button aria-label="Close photo" onClick={onClose}><X size={20} /></button>
        </nav>
        <section onClick={e => { if (e.currentTarget === e.target) onClose(); }}>
            {failed ? (
                <div className="m-auto text-center px-6 py-8 space-y-3">
                    <p className="text-sm opacity-85">Could not display this photo preview.</p>
                    <a
                        href={imageUrl}
                        download={fileName || true}
                        onClick={handleDownload}
                        className="inline-flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 px-4 py-2 text-sm font-medium transition-colors"
                    >
                        <Download size={16} /> Download photo
                    </a>
                </div>
            ) : (
                <img
                    src={imageUrl}
                    alt="Full size"
                    className={zoom ? 'expanded' : ''}
                    onClick={() => setZoom(!zoom)}
                    onError={() => setFailed(true)}
                />
            )}
        </section>
    </dialog>;
}
