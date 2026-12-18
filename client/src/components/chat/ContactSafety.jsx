import { useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';

export default function ContactSafety({ person, action, close }) {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const reporting = action === 'Report';
    const submit = async event => {
        event.preventDefault();
        setBusy(true);
        try {
            const path = '/users/' + person._id;
            if (reporting) {
                await api.post(path + '/report', { reason });
                toast.success('Report received');
            } else {
                const { data } = await api.request({ url: path + '/block', method: action === 'Block' ? 'put' : 'delete' });
                useAuthStore.getState().updateUser(data);
            }
            close();
        } catch {
            toast.error('Could not save. Please try again.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal title={action + ' ' + person.name + '?'} isOpen onClose={close}>
            <form onSubmit={submit} className="space-y-4 text-sm leading-6">
                {reporting ? <>
                    <p>Reviewers receive both account IDs and your description. No messages are attached.</p>
                    <label className="block">What happened?
                        <textarea className="input-glass mt-2" rows={4} required maxLength={500}
                            value={reason} onChange={e => setReason(e.target.value)} />
                    </label>
                </> : <p>{action === 'Block'
                    ? 'Direct messages and calls will stop. You can still see each other in shared groups.'
                    : 'Allow direct messages and calls again, subject to your chat and privacy settings.'}</p>}
                <button className="btn-primary" disabled={busy || (reporting && !reason.trim())}>{reporting ? 'Send report' : action}</button>
            </form>
        </Modal>
    );
}
