import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export default function Modal({ isOpen, onClose, title, children }) {
    const ref = useRef(null);
    const label = useId();
    useEffect(() => {
        if (!isOpen) return;
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, [isOpen]);
    return isOpen && (
        <dialog ref={ref} aria-labelledby={label} onCancel={onClose}
            onClick={event => { if (event.target === ref.current) onClose(); }}
            className="rounded-3xl w-[calc(100%-2rem)] max-w-md m-auto bg-transparent text-inherit backdrop:bg-black/50">
            <div className="glass-card p-6">
                <div className="flex items-center justify-between mb-4">
                    <h3 id={label} className="font-semibold text-lg">{title || 'Vibely'}</h3>
                    <button type="button" aria-label="Close" onClick={onClose} className="icon-button"><X size={18} /></button>
                </div>
                {children}
            </div>
        </dialog>
    );
}
