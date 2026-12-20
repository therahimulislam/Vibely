import { usePlanTime } from '../../hooks/useClock';
import { Bell, CalendarDays, Check, ChevronRight, Clock3, MapPin, Minus, Sparkles, X } from 'lucide-react';
import { attendance, choices, previousDetails } from '../../utils/plans';
import AvatarFallback from '../ui/AvatarFallback';

const icons = { going: Check, maybe: Minus, no: X };
export const when = (row, options) => new Date(row.startsAt).toLocaleString('en-US', { ...options, timeZone: row.timeZone });
export const date = row => when(row, { weekday: 'short', month: 'short', day: 'numeric' });

export function PlanStrip({ model }) {
    const time = usePlanTime();
    const { board, open, updates } = model;
    const plan = board?.plan;
    const count = updates.length + (board?.questions?.length || 0);
    return <div className="plan-strip">
        <button onClick={() => open('plan')} aria-label="Group plan">
            <CalendarDays size={17} />
            <b>{plan?.title || 'Group plans'}</b>
            {plan && <span>{date(plan)} · {time(plan)}</span>}
            <ChevronRight size={14} />
        </button>
        <button onClick={() => open('updates')}><Sparkles size={15} /> Catch up {count > 0 && <strong>{count}</strong>}</button>
    </div>;
}

export default function PlanCard({ model, inline = false }) {
    const time = usePlanTime();
    const { uid, board, name, open, submit, busy, page } = model;
    const { plan } = board;
    const participantName = id => model.chat.participants.find(person => person?._id === id)?.name || name(id);
    const { choice, groups, reconfirm } = attendance(plan, uid);
    const prior = previousDetails(plan, uid, board.events);
    const changedTime = prior && (prior.startsAt !== plan.startsAt || prior.timeZone !== plan.timeZone);
    const changedPlace = prior && prior.location !== plan.location;
    const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = { ...plan, timeZone: localZone };
    const expanded = !inline && page.tab === 'plan';
    const details = <><div className="plan-date">
        <span>{when(plan, { month: 'short' })}</span>{when(plan, { day: 'numeric' })}
    </div>
        <div className="plan-what">
            <small>{when(plan, { weekday: 'long' })} · {name(plan.organizerId) === 'You' ? 'Your plan' : 'Hosted by ' + name(plan.organizerId).split(' ')[0]}</small>
            <h3>{plan.title}</h3>
        </div>
        {!expanded && <ChevronRight size={18} />}</>;
    return <article className={'plan-card' + (inline ? ' inline-plan' : '')} aria-label="Active plan">
        {expanded ? <div className="plan-cover">{details}</div> :
            <button className="plan-cover" aria-label="View plan details" onClick={() => open('plan')}>{details}</button>}
        <div className="plan-body">
            <div className="plan-line"><Clock3 size={15} />
                <span>{changedTime && <del>{date(prior) !== date(plan) && date(prior) + ' '}{time(prior)}{prior.timeZone !== plan.timeZone && ' ' + prior.timeZone.split('/').pop()}</del>} <b>{time(plan)}</b>
                    <span className="muted"> · {plan.timeZone.split('/').pop().replaceAll('_', ' ')}</span></span>
                {reconfirm && <strong className="plan-warm">Confirm again</strong>}
                {board.reminder > 0 && <Bell size={14} aria-label="Reminder on" />}
            </div>
            {expanded && time(local) !== time(plan) && <div className="plan-local muted">{date(local)} · {time(local)} your time</div>}
            {(plan.location || changedPlace) && <div className="plan-line"><MapPin size={15} />
                <span>{changedPlace && prior.location && <del>{prior.location}</del>} {plan.location || 'Meeting point removed'}</span>
            </div>}
            <div className="plan-line plan-attending">
                {!!groups.going.length && <span className="plan-faces" aria-hidden="true">{groups.going.slice(0, 4).map(id =>
                    <span key={id}><AvatarFallback name={participantName(id)} /></span>)}</span>}
                <span>{groups.going.length} going · {groups.maybe.length} maybe{groups.pending.length > 0 && ' · ' + groups.pending.length + ' to reconfirm'}</span>
            </div>
            <div className="plan-choices" role="group" aria-label="Your RSVP">
                {Object.entries(choices).map(([key, label]) => {
                    const Icon = icons[key];
                    return <button key={key} aria-pressed={choice === key} disabled={busy}
                        onClick={() => submit({action: 'rsvp', id: plan.id, version: plan.version, choice: key})}>
                        <Icon size={15} />{label}
                    </button>;
                })}
            </div>
        </div>
    </article>;
}
