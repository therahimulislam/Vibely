import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import usePrivacy from '../../store/usePrivacy';
import { device } from '../../utils/privateChat';
import { acceptLink, approveLink, dismissLink, linksPath } from '../../utils/historyLink';

export function SyncHistory({ backup }) {
    const waiting = usePrivacy(state => state.waitingForHistory);
    return <>
        <div className="safe-stamp"><Smartphone size={28}/><b>Sync earlier messages</b>
            <small>Open Vibely on your original phone, tablet or computer and approve this browser once. New messages already work here.</small>
        </div>
        {waiting && <p role="status">Waiting for approval on your other device…</p>}
        <button className="safe-primary" onClick={() => window.dispatchEvent(new Event('vibely:request-history'))}>
            {waiting ? 'Send reminder' : 'Request approval'}</button>
        <button className="safe-secondary" onClick={backup}>Use a backup instead</button>
    </>;
}

export default function HistoryLink({ uid }) {
    const keyId = usePrivacy(s=>s.keyId);
    const ready = usePrivacy(s=>s.mode === 'ready' || !!s.identity);
    const [request,setRequest] = useState(null);
    const [busy,setBusy] = useState(false);
    useEffect(() => {
        if (!ready || !keyId || !uid) return;
        let active = true, running = false, again = false, requested = false, timer;
        const current = () => active && useAuthStore.getState().user?._id === uid && usePrivacy.getState().keyId === keyId;
        async function refresh() {
            if (running) { again = true; return; }
            if (!current() || !navigator.onLine) return;
            running = true;
            try {
                const {data:{pending,mine,primary}} = await api.get(linksPath);
                if (!current() || !primary) return;
                const own = keyId === primary.keyId;
                if (own && !pending.length) { setRequest(null); return; }
                const identity = await device();
                if (!current()) return;
                clearTimeout(timer);
                if (own || identity.history?.keyId === primary.keyId) {
                    const target = pending.find(row => row.keyId !== keyId);
                    setRequest(target || null);
                    if (target) timer = setTimeout(refresh, Math.max(1000, Date.parse(target.expiresAt)-Date.now()+500));
                    return;
                }
                if (!identity.automatic) return;
                if (mine?.keyId === keyId && mine.reply) {
                    if (!await acceptLink(identity, primary, mine, current)) return;
                    const state = usePrivacy.getState();
                    if (state.view?.tab === 'history' || state.view?.message || state.view?.tab === 'key') state.close();
                    usePrivacy.setState({identity:null,waitingForHistory:false,historyVersion:state.historyVersion+1});
                    toast.success('Chat history synced');
                    return;
                }
                if (!requested) {
                    requested = true;
                    await api.post(linksPath,{keyId});
                    again = true;
                } else if (current()) {
                    usePrivacy.setState({waitingForHistory:!!mine});
                    if (mine) timer = setTimeout(refresh,15000);
                }
            } catch {
                if (current()) {
                    usePrivacy.setState({waitingForHistory:false});
                    if (requested) toast.error('History sync interrupted. Request approval again.');
                }
            } finally {
                running = false;
                if (again && active) { again=false; refresh(); }
            }
        }
        const requestAgain = () => { requested=false; refresh(); };
        refresh();
        window.addEventListener('vibely:request-history',requestAgain);
        window.addEventListener('vibely:history-links',refresh);
        window.addEventListener('online',refresh);
        return () => {
            active=false;
            clearTimeout(timer);
            window.removeEventListener('vibely:request-history',requestAgain);
            window.removeEventListener('vibely:history-links',refresh);
            window.removeEventListener('online',refresh);
        };
    }, [uid,keyId,ready]);

    if (!request || !ready) return null;
    const respond = async allow => {
        setBusy(true);
        try {
            if (allow) {
                const identity = await device();
                await approveLink(identity.history || identity, request, () =>
                    useAuthStore.getState().user?._id === uid && usePrivacy.getState().keyId === keyId);
            } else await dismissLink(request.id);
            setRequest(null);
        } catch { toast.error('Could not finish linking. Try again.'); }
        finally { setBusy(false); }
    };
    return <aside className="history-approval" aria-label="Device approval">
        <strong>Share chat history with this device?</strong>
        <p>{[request.browser,request.os,request.location].filter(Boolean).join(' · ')}</p>
        <small>Approve only if you just signed in there. The new browser keeps a protected copy of your private key even after sign-out.</small>
        <div className="flex gap-2">
            <button className="safe-secondary flex-1" disabled={busy} onClick={()=>respond(false)}>Decline</button>
            <button className="safe-primary flex-1" disabled={busy} onClick={()=>respond(true)}>Approve device</button>
        </div>
    </aside>;
}
