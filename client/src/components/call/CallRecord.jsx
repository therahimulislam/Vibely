import useClock from '../../hooks/useClock';
import { ArrowDownLeft, ArrowUpRight, Phone, PhoneMissed, Video } from 'lucide-react';

export function CallOutcome({ call }) {
    const {result, seconds, outgoing} = call;
    const Icon = result === 'missed' ? PhoneMissed : outgoing ? ArrowUpRight : ArrowDownLeft;
    const direction = outgoing ? 'Outgoing' : 'Incoming';
    const label = {
        ringing: 'Ringing', ongoing: 'In progress', unanswered: 'No answer', declined: 'Declined',
        missed: 'Missed', answered: seconds == null ? 'Answered' :
            (seconds >= 60 ? Math.floor(seconds / 60) + ' min ' : '') + (seconds % 60) + ' sec',
    }[result];
    return <span className="call-outcome" data-missed={result === 'missed'}>
        <Icon size={14} aria-hidden="true"/>{direction} · {label}
    </span>;
}

export default function CallRecord({ call, canCall, onCall }) {
    const clock = useClock();
    const video = call.kind === 'video';
    const Icon = video ? Video : Phone;
    const time = new Date(call.startedAt);
    const label = (call.group ? 'Group ' : '') + (video ? 'video' : 'voice') + ' call';
    const live = call.result === 'ongoing' || call.result === 'ringing';
    return (
        <div className="thread-call" data-outgoing={call.outgoing} data-missed={call.result === 'missed'}>
            <button type="button" disabled={!canCall || live} onClick={() => onCall(call.kind)}
                title={canCall && !live ? 'Call again' : undefined}>
                <span className="call-symbol"><Icon size={19}/></span>
                <span><strong>{label}</strong><CallOutcome call={call}/></span>
                <time dateTime={call.startedAt}>{clock(time)}</time>
            </button>
        </div>
    );
}
