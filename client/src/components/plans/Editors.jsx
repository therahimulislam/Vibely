import { usePlanTime } from '../../hooks/useClock';
import { useState } from 'react';
import { AlertCircle, ArrowRight, Link2 } from 'lucide-react';
import { wallTime, instants } from '../../utils/plans';
import { date } from './PlanCard';

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = [...new Set([localZone, 'UTC', 'Asia/Kolkata', ...(Intl.supportedValuesOf?.('timeZone') || [])])];

function Source({ source, select }) {
    if (!source) return null;
    return <div className="plan-link-info">
        <div className="plan-line"><Link2 size={16} /> {source.poll ? 'Linked to poll' : 'Linked to message'}</div>
        {source.poll && <>
            <p>{source.poll.question}</p>
            <div className="plan-controls">{source.poll.options.map(option =>
                <button key={option._id || option.text} type="button" onClick={() => select(option.text)}>{option.text}</button>)}</div>
        </>}
    </div>;
}

function Conflict({ onClick, children }) {
    return <div className="plan-conflict" role="alert">
        <AlertCircle size={18} /> Someone changed this while you were editing.
        <p>{children}</p>
        <button type="button" className="plan-link" onClick={onClick}>Review latest version <ArrowRight size={15} /></button>
    </div>;
}

export function PlanEditor({ model }) {
    const time = usePlanTime();
    const { open, page, submit, busy, board } = model;
    const { source } = page;
    // Freeze the revision until the editor is closed, even if a live update arrives.
    const [original] = useState(() => page.tab === 'edit' ? page.original || board.plan : null);
    const [title, setTitle] = useState(original?.title || source?.selected?.slice(0, 80) || '');
    const [location, setLocation] = useState(original?.location || '');
    const [zone, setZone] = useState(original?.timeZone || localZone);
    const [local, setLocal] = useState(() => wallTime(original?.startsAt || Date.now() + 86400000, zone));
    const [fold, setFold] = useState(original?.startsAt);
    const options = instants(local, zone);
    const startsAt = options.includes(fold) ? fold : options[0];
    const conflict = (page.tab === 'edit' && !original) ||
        original?.revision !== board.plan?.revision || original?.id !== board.plan?.id;
    const save = async e => {
        e.preventDefault();
        if (conflict || !startsAt) return;
        const result = await submit({ action: original ? 'edit' : 'create', title, location, timeZone: zone,
            startsAt, id: original?.id, revision: original?.revision, sourceId: source?.id });
        if (result) open('plan');
    };
    return <form className="plan-form" onSubmit={save}>
        <Source source={source} select={text => setTitle(text.slice(0, 80))} />
        <label>Plan name<input autoFocus required maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="Sunday photo walk" /></label>
        <label>Date and time<input required type="datetime-local" value={local} onChange={e => setLocal(e.target.value)} /></label>
        <label>Time zone<select value={zone} onChange={e => setZone(e.target.value)}>
            {[...new Set([zone, ...zones])].map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
        </select></label>
        {!startsAt && <p role="alert">This time doesn’t exist in that zone. Choose another time.</p>}
        {options.length === 2 && <label>This time occurs twice<select value={startsAt} onChange={e => setFold(e.target.value)}>
            {options.map((instant, index) => <option key={instant} value={instant}>
                {index ? 'Second' : 'First'} · {instant.slice(11,16)} UTC
            </option>)}
        </select></label>}
        <label>Meeting point <span className="muted">(optional)</span><input value={location} maxLength={120}
            placeholder="A place or a call link" onChange={e => setLocation(e.target.value)} /></label>
        <p className="muted">{original ? 'Changing the time or meeting point resets RSVPs and reminders.' :
            'Everyone in this group can see the plan and responses. You’ll be the organizer.'}</p>
        {conflict && <Conflict onClick={() => open('plan')}>{board.plan ? board.plan.title + ' · ' + date(board.plan) +
            ' · ' + time(board.plan) + ' · ' + board.plan.location : 'This plan has closed.'}</Conflict>}
        <button className="plan-primary" disabled={busy || !startsAt || conflict || !title.trim()}>{original ? 'Save changes' : 'Post plan'}</button>
    </form>;
}

export function DecisionEditor({ model }) {
    const { open, page, submit, busy, board } = model;
    const { original, source } = page;
    const [title, setTitle] = useState(original?.title || source?.selected?.slice(0, 240) || '');
    const latest = board.decisions.find(row => row.id === original?.id);
    const conflict = original?.revision !== latest?.revision;
    const save = async e => {
        e.preventDefault();
        if (conflict) return;
        const result = await submit({ action: original ? 'revise' : 'decide', title, sourceId: source?.id,
            id: original?.id, revision: original?.revision });
        if (result) open('decisions');
    };
    return <form className="plan-form" onSubmit={save}>
        <Source source={source} select={text => setTitle(text.slice(0,240))} />
        <label>What did the group decide?<textarea autoFocus rows={4} required maxLength={240} value={title}
            placeholder="We’ll meet at Gate 3 and walk to the lake." onChange={e => setTitle(e.target.value)} /></label>
        <p className="muted">This outcome and its history will be visible to the group. You or an admin can reopen it.</p>
        {conflict && <Conflict onClick={() => open('decisions')}>{latest?.title}</Conflict>}
        <button className="plan-primary" disabled={busy || conflict || !title.trim()}>{original ? 'Save decision' : 'Record decision'}</button>
    </form>;
}
