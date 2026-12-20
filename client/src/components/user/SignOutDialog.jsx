import Modal from '../ui/Modal';
import useAuthStore from '../../store/useAuthStore';

export default function SignOutDialog({ open, onClose }) {
    const logout = useAuthStore(s => s.logout);
    const pending = useAuthStore(s => s.signingOut);
    return <Modal isOpen={open} onClose={onClose} title="Sign out of Vibely?">
        <p className="text-sm muted mb-5">This signs you out in all tabs of this browser and clears drafts, queued messages and offline copies. Your encrypted key stays on this device.</p>
        <div className="flex justify-end gap-2">
            <button className="btn-glass" disabled={pending} onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={pending} onClick={logout}>{pending ? 'Signing out…' : 'Sign out'}</button>
        </div>
    </Modal>;
}
