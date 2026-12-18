import { useEffect, useRef, useState } from 'react';
import { X, Download, ZoomIn, ZoomOut } from 'lucide-react';

export default function ImagePreview({ imageUrl, onClose }) {
    const ref = useRef(null);
    const [zoom, setZoom] = useState(false);
    useEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return <dialog aria-label="Photo viewer" ref={ref} onCancel={onClose} className="photo-viewer">
        <nav>
            <button aria-label={zoom ? 'Fit photo' : 'Zoom in'} onClick={() => setZoom(!zoom)}>
                {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
            </button>
            <a href={imageUrl} download target="_blank" rel="noreferrer" aria-label="Download photo"><Download size={20} /></a>
            <button aria-label="Close photo" onClick={onClose}><X size={20} /></button>
        </nav>
        <section onClick={e => { if (e.currentTarget === e.target) onClose(); }}>
            <img src={imageUrl} alt="Full size" className={zoom ? 'expanded' : ''} onClick={() => setZoom(!zoom)} />
        </section>
    </dialog>;
}
