import { useEffect, useState } from 'react';
import useOutbox from '../../store/useOutbox';
import usePrivacy from '../../store/usePrivacy';

export default function PendingMessages({ chatId }) {
    const { items, connected, memoryOnly, retry, remove } = useOutbox();
    const pending = items.filter(item => item.payload.chatId === chatId);
    const [slow, setSlow] = useState(false);
    const sending = connected && pending.length === 1 && pending[0].state === 'sending' ? pending[0].payload.clientMessageId : null;
    // Avoid a layout jump for fast acknowledgements.
    useEffect(() => {
        if (!sending) return;
        const timer = setTimeout(() => setSlow(sending), 300);
        return () => clearTimeout(timer);
    }, [sending]);
    if ((!pending.length && connected) || (sending && slow !== sending)) return null;
    return (
        <div className="text-sm max-h-36 overflow-auto space-y-1 mb-2" aria-live="polite">
            {!connected && <p className="muted text-center">Reconnecting… Texts will send when you’re back online.</p>}
            {memoryOnly && pending.length > 0 && <p>Keep this tab open until your messages send.</p>}
            {pending.map(({ payload, state, error, needsVerification }) => (
                <div className="flex items-center gap-3 rounded-xl surface-muted px-3 py-2" key={payload.clientMessageId}>
                    <span className="truncate flex-1">{payload.text}</span>
                    <span className="muted">{state === 'failed' ? error || 'Needs review' : state === 'sending' ? 'Sending…' : 'Queued'}</span>
                    {state === 'failed' && (needsVerification ?
                        <button className="font-semibold" onClick={()=>usePrivacy.getState().open({tab:'verify',chatId,
                            onVerified:()=>retry(payload.clientMessageId)})}>Verify &amp; retry</button> :
                        <button className="font-semibold" onClick={() => retry(payload.clientMessageId)}>Retry</button>)}
                    {state !== 'sending' && <button onClick={() => remove(payload.clientMessageId)}>{state === 'queued' ? 'Cancel' : 'Dismiss'}</button>}
                </div>
            ))}
        </div>
    );
}
