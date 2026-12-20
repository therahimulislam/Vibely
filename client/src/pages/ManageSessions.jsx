import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import useAuthStore from '../store/useAuthStore';
import ThemeToggle from '../components/layout/ThemeToggle';
import Modal from '../components/ui/Modal';
import DeviceList from '../components/user/DeviceList';

function SessionsSkeleton() {
    return (
        <div className="dv-wrap" role="status" aria-label="Loading active devices">
            <div className="dv-summary" aria-hidden="true">
                <span className="skeleton w-9 h-9 rounded-xl flex-shrink-0" />
                <div className="flex-1 space-y-2">
                    <span className="skeleton h-3.5 w-28 rounded-full block" />
                    <span className="skeleton h-3 w-full max-w-[360px] rounded-full block" />
                </div>
            </div>
            {[0, 1].map(idx => (
                <div key={idx} className="dv-card" aria-hidden="true">
                    <span className="skeleton w-[52px] h-[52px] rounded-2xl flex-shrink-0" />
                    <div className="flex-1 space-y-2.5">
                        <span className="skeleton h-4 w-36 rounded-full block" />
                        <span className="skeleton h-3 w-48 rounded-full block" />
                        <span className="skeleton h-5 w-44 rounded-lg block" />
                    </div>
                </div>
            ))}
        </div>
    );
}

const ManageSessions = () => {
    const { getSessions, revokeSession, revokeAllOtherSessions } = useAuthStore();
    const [sessions, setSessions] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [target, setTarget] = useState(null);

    const loadSessions = async () => {
        try {
            setIsLoading(true);
            const data = await getSessions();
            setSessions(data || []);
        } catch {
            setSessions(null);
            toast.error('Failed to load sessions');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadSessions();
    }, [getSessions]);

    const confirmRevoke = async () => {
        if (!target || busy) return;
        const selected = target;
        setTarget(null);
        setBusy(true);
        try {
            if (selected === 'all') {
                await revokeAllOtherSessions();
                setSessions(prev => (prev || []).filter(s => s.isCurrent));
                toast.success('All other devices signed out');
            } else {
                await revokeSession(selected);
                setSessions(prev => (prev || []).filter(s => s._id !== selected));
                toast.success('Device signed out');
            }
        } catch (error) {
            toast.error(error.message || 'Could not sign out device');
        } finally {
            setBusy(false);
        }
    };

    return (
        <main className="sessions-page">
            <div className="sessions-shell">
                <header className="sessions-head">
                    <Link to="/" className="sessions-back" aria-label="Back to chats">
                        <ArrowLeft size={19} />
                    </Link>
                    <div className="sessions-head-copy">
                        <h1>Active devices</h1>
                        <p>Review every browser and phone signed in to your account.</p>
                    </div>
                    <ThemeToggle />
                </header>

                {isLoading ? (
                    <SessionsSkeleton />
                ) : (
                    <DeviceList
                        sessions={sessions}
                        busy={busy}
                        retry={loadSessions}
                        onSignOut={id => setTarget(id)}
                        onSignOutAll={() => setTarget('all')}
                    />
                )}
            </div>

            <Modal
                isOpen={!!target}
                onClose={() => setTarget(null)}
                title={target === 'all' ? 'Sign out all other devices?' : 'Sign out this device?'}
            >
                <p className="text-sm muted mb-5">This browser will stay signed in. Saved encryption keys remain on those devices.</p>
                <div className="flex justify-end gap-2">
                    <button type="button" className="btn-glass" onClick={() => setTarget(null)}>Cancel</button>
                    <button type="button" className="btn-primary" onClick={confirmRevoke}>Sign out</button>
                </div>
            </Modal>
        </main>
    );
};

export default ManageSessions;
