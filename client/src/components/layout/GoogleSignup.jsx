import { showWelcome } from '../ui/WelcomeToast';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import AuthLayout from './AuthLayout';
import { TermsAgreement } from '../ui/Terms';
import useAuthStore from '../../store/useAuthStore';

// Keep the Google credential in memory only while the person reviews the terms.
export default function GoogleSignup({ credential, cancel }) {
    const [accepted, setAccepted] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const googleLogin = useAuthStore(state => state.googleLogin);

    async function submit(event) {
        event.preventDefault();
        if (!accepted || busy) return;
        setBusy(true);
        try {
            await googleLogin(credential, accepted);
            showWelcome();
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    }

    return <AuthLayout>
        <button type="button" className="inline-flex gap-2 items-center mb-6" onClick={cancel} disabled={busy}>
            <ArrowLeft size={18} /> Back
        </button>
        <h1>Create your account</h1>
        <p className="muted text-sm mt-2 mb-6">Use your Google account to join Vibely.</p>
        <form onSubmit={submit} className="space-y-4">
            <TermsAgreement checked={accepted} onChange={setAccepted} />
            {error && <p role="alert">{error}</p>}
            <button className="btn-primary w-full disabled:opacity-50" disabled={!accepted || busy}>
                {busy ? 'Creating account…' : 'Create account with Google'}
            </button>
        </form>
    </AuthLayout>;
}
