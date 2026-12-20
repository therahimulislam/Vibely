import useClock, { usePlanTime } from '../../hooks/useClock';
import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, CheckCircle2, CheckCheck, ChevronRight,
    HelpCircle, Edit3, History, Link2, ListChecks, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import { attendance, choices } from '../../utils/plans';
import { Context } from '../chat/ConversationSearch';
import PlanCard, { date } from './PlanCard';
import { DecisionEditor, PlanEditor } from './Editors';
import usePlanning from './usePlanning';
import './plans.css';

const titles = { updates: 'Smart Catch Up', plan: 'Group plan', decisions: 'Decisions', create: 'Make a plan',
    edit: 'Edit plan', decide: 'Record decision', revise: 'Revise decision', history: 'Change history',
    settings: 'Group planning', cancel: 'Cancel plan?', complete: 'Complete plan?', source: 'Conversation' };
const tabs = { updates: 'Catch up', plan: 'Plan', decisions: 'Decisions' };
const kinds = { created: 'Plan posted', edited: 'Plan changed', cancelled: 'Plan cancelled', completed: 'Plan completed',
    decided: 'Decision', reopened: 'Reopened', revised: 'Decision updated' };

function SourceLink({ model, row }) {
    if (!row.sourceId) return null;
    return <button className="plan-link" onClick={() => model.open('source', { id: row.sourceId, back: model.page })}>
        <Link2 size={14} /> Source
    </button>;
}

function HistoryLink({ model, id }) {
    return <button className="plan-link" onClick={() => model.open('history', { id, back: model.page })}>
        <History size={14} /> History
    </button>;
}

function Changes({ model, rows }) {
    const timestamp = useClock('short');
    const time = usePlanTime();
    return <div className="plan-timeline">{rows.map(row => {
        const before = row.previous;
        const moved = before && (row.startsAt !== before.startsAt || row.timeZone !== before.timeZone);
        const showZone = before && before.timeZone !== row.timeZone;
        const format = value => date(value) + ' · ' + time(value) + (showZone ? ' ' + value.timeZone : '');
        const Icon = row.startsAt ? CalendarDays : row.status === 'open' ? RotateCcw : CheckCircle2;
        return <article className="plan-event" key={row.seq}>
            <span className="plan-glyph"><Icon size={16} /></span>
            <div>
                <div className="plan-caption">{moved ? 'Time changed' : kinds[row.kind]} <time>{timestamp(row.at)}</time></div>
                {before && before.title !== row.title && <del>{before.title}</del>}
                <h4>{row.title}</h4>
                {row.startsAt && (!before || moved) && <div className="plan-diff">
                    {moved && <><del>{date(row) === date(before) && !showZone ? time(before) : format(before)}</del><ArrowRight size={14} /></>}
                    <b>{format(row)}</b>
                </div>}
                {before && row.location !== before.location && <div className="plan-diff">
                    <del>{before.location || 'No meeting point'}</del><ArrowRight size={14} /><b>{row.location || 'No meeting point'}</b>
                </div>}
                <div className="plan-foot">
                    <span>{model.name(row.authorId)}</span>
                    <SourceLink model={model} row={row} />
                    {model.page.tab !== 'history' && <HistoryLink model={model} id={row.id} />}
                </div>
            </div>
        </article>;
    })}</div>;
}

function CatchUp({ model }) {
    const timestamp = useClock('short');
    const { board, updates, open, submit, busy } = model;
    const { plan, questions } = board;
    const pending = plan && attendance(plan, model.uid).reconfirm;
    const showPlan = plan && (pending || updates.some(row => row.id === plan.id));
    return <>
        {showPlan && <PlanCard model={model} />}
        {updates.length > 0 ? <>
            <h3 className="plan-label">Since your last review <span>{updates.length}</span></h3>
            <Changes model={model} rows={updates} />
        </> : <div className="plan-empty" role="status"><CheckCheck size={24} /><b>{pending || questions.length ? 'Changes reviewed' : 'You’re caught up'}</b>
            <p>{pending ? 'Your previous response still needs confirmation.' : 'New changes and decisions will appear here.'}</p></div>}
        {questions.length > 0 && <section>
            <h3 className="plan-label">Asked of you <span>{questions.length}</span></h3>
            {questions.map(row => <article key={row._id} className="plan-question">
                <div className="plan-caption"><HelpCircle size={16} />{model.name(row.senderId)}<time>{timestamp(row.createdAt)}</time></div>
                <p>{row.text}</p>
                <div className="plan-foot">
                    <button className="plan-link" onClick={() => open('source', { id: row._id, back: model.page })}>View message <ChevronRight size={14} /></button>
                    <button className="plan-link" disabled={busy} onClick={() => submit({action:'dismiss', id:row._id})}><Check size={14} /> Done</button>
                </div>
            </article>)}
        </section>}
        <button className="plan-link" onClick={() => open('history', { back:model.page })}><History size={15} /> All group changes</button>
        <p className="plan-note">Catch Up tracks plan changes and decisions. Question detection only covers older unencrypted messages. Reviewing keeps chat unread.</p>
    </>;
}

function Decisions({ model }) {
    const timestamp = useClock('short');
    const { open, board, busy, submit } = model;
    return <>
        <button className="plan-primary" onClick={() => open('decide')}><Plus size={17} /> Record decision</button>
        {!board.decisions.length && <div className="plan-empty"><ListChecks size={27} /><b>Keep an agreement handy</b>
            <p>Record a decision here or link one from a message or poll.</p></div>}
        {board.decisions.map(row => <article className="plan-question" key={row.id}>
            <div className="plan-caption">{row.status === 'open' ? <strong className="plan-warm">Reopened</strong> :
                <><CheckCircle2 size={15}/> Decided</>}<time>{timestamp(row.updatedAt)}</time></div>
            <h4>{row.title}</h4>
            <div className="plan-foot"><span>{model.name(row.authorId)}</span>
                <SourceLink model={model} row={row} /><HistoryLink model={model} id={row.id} /></div>
            {row.canEdit && <div className="plan-controls">
                <button onClick={() => open('revise', {original: row})}><Edit3 size={14} />{row.status === 'open' ? 'Resolve' : 'Revise'}</button>
                {row.status !== 'open' && <button disabled={busy} onClick={() => submit({action:'reopen', id:row.id, revision:row.revision})}>
                    <RotateCcw size={14} /> Reopen</button>}
            </div>}
        </article>)}
    </>;
}

function PlanDetails({ model }) {
    const { board, open, name, submit, busy, uid } = model;
    const { plan } = board;
    if (!plan) return <>
        <div className="plan-empty"><CalendarDays size={28} /><b>What’s next for the group?</b>
            <p>Choose a time and place, then see who’s coming.</p></div>
        <button className="plan-primary" onClick={() => open('create')}><Plus size={17} /> Make a plan</button>
        <HistoryLink model={model} />
    </>;
    const { groups } = attendance(plan, uid);
    return <>
        <PlanCard model={model} />
        <div className="plan-foot">
            <SourceLink model={model} row={plan} /><HistoryLink model={model} id={plan.id} />
            {plan.canEdit && <button className="plan-link" onClick={() => open('edit', {original: plan})}><Edit3 size={14} /> Edit plan</button>}
        </div>
        <button className="plan-follow" role="switch" aria-checked={board.following} disabled={busy}
            onClick={() => submit({action:'follow', id:plan.id, enabled:!board.following})}>
            <Bell size={17} /> Follow this plan <span />
        </button>
        {plan.canRemind && <label className="plan-reminder">Remind me
            <select value={board.reminder} disabled={busy}
                onChange={e => submit({action:'reminder', id:plan.id, version:plan.version, minutes:Number(e.target.value)})}>
                <option value="0">Off</option>
                {[[10,'10 minutes'],[30,'30 minutes'],[60,'1 hour'],[1440,'1 day']].map(([minutes,label]) =>
                    <option key={minutes} value={minutes} disabled={Date.parse(plan.startsAt) - minutes * 60000 <= Date.now()}>{label} before</option>)}
            </select>
        </label>}
        <p className="plan-note">Follow for in-app changes while online. Alerts respect group mutes.
            {plan.canRemind ? ' Time or place changes clear reminders.' : ' Reminders are off because the original message is unavailable.'}</p>
        <section className="plan-guests">
            <h3 className="plan-label">Responses</h3>
            {Object.entries(groups).map(([key, ids]) => <div key={key}><strong>{choices[key] || 'To reconfirm'} · {ids.length}</strong>
                <span>{ids.map(name).join(', ') || '—'}</span></div>)}
        </section>
        {plan.canClose && <div className="plan-controls">
            <button onClick={() => open('complete', { original: plan })}><CheckCheck size={16} /> Complete plan</button>
            <button className="plan-danger" onClick={() => open('cancel', { original: plan })}>Cancel plan</button>
        </div>}
    </>;
}

function Page({ model }) {
    const { page, board, chat, busy, submit, close, open, error, refresh } = model;
    const { tab, original } = page;
    if (tab === 'settings') return <>
        <div className="plan-landscape" />
        <h3 className="plan-heading">One shared plan for the group</h3>
        <p>Members can post a plan, respond, record decisions and review changes together. Catch Up finds recent questions by @mention.</p>
        <p className="muted">New titles, places and decisions are end-to-end encrypted for current members. Vibely can see times, RSVPs and activity. Deleting a linked message leaves the plan and its history intact.</p>
        {chat.plansEnabled && <p>Turning planning off hides the history and cancels reminders. You can turn it back on later.</p>}
        <button className="plan-primary" disabled={busy} onClick={async () => {
            const result = await submit({action:chat.plansEnabled ? 'disable' : 'enable'});
            if (result?.enabled) open('plan');
            else if (result) close();
        }}>{chat.plansEnabled ? 'Turn off planning' : 'Enable group planning'}</button>
    </>;
    if (!board?.enabled) return error ? <button className="plan-link" onClick={refresh}>Retry</button> : <p role="status">Checking for changes…</p>;
    if (tab === 'updates') return <CatchUp model={model} />;
    if (tab === 'plan') return <PlanDetails model={model} />;
    if (tab === 'decisions') return <Decisions model={model} />;
    if (tab === 'source') {
        const available = [board.plan, ...board.events, ...board.decisions].some(row => row?.sourceId === page.id) ||
            board.questions.some(row => row._id === page.id);
        return available ? <Context chatId={chat._id} id={page.id} /> : <p>This source is unavailable.</p>;
    }
    if (tab === 'history') {
        const rows = board.events.filter(row => !page.id || row.id === page.id);
        return rows.length ? <Changes model={model} rows={rows} /> : <p>No recent changes.</p>;
    }
    if (tab === 'edit' || tab === 'create') return <PlanEditor model={model} />;
    if (tab === 'revise' || tab === 'decide') return <DecisionEditor model={model} />;
    return <>
        <p><b>{original.title}</b> will leave the group header and all reminders will stop. The group can still see its history.</p>
        <button className="plan-primary" disabled={busy} onClick={async () => {
            const result = await submit({ action: tab, id: original.id, revision: original.revision });
            if (result) open('plan');
        }}>{tab === 'complete' ? 'Mark complete' : 'Yes, cancel plan'}</button>
    </>;
}

function Sheet({ model }) {
    const { page, chat, close, error, open, submit, board, busy, updates } = model;
    const dialog = useRef(null);
    const content = useRef(null);
    const { tab, back } = page;
    const previous = back || { tab: ['decide', 'revise'].includes(tab) ? 'decisions' : 'plan' };
    useEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);
    useEffect(() => { content.current.scrollTop = 0; }, [tab]);
    return <dialog className="plan-sheet" ref={dialog} aria-labelledby="planning-title" onCancel={close}
        onClick={e => { if (e.target === dialog.current) close(); }}>
        <div className="plan-panel">
            <header>
                {!tabs[tab] && tab !== 'settings' && <button aria-label="Back" onClick={() => open(previous.tab, previous)}><ArrowLeft size={20} /></button>}
                <div><div className="plan-kicker">{chat.groupName}</div><h2 id="planning-title">{titles[tab]}</h2></div>
                <button onClick={close} aria-label="Close planning"><X size={19} /></button>
            </header>
            {tabs[tab] && <nav aria-label="Group planning">
                {Object.entries(tabs).map(([key, label], index) => {
                    const Icon = [Sparkles, CalendarDays, ListChecks][index];
                    return <button key={key} aria-current={tab === key} onClick={() => open(key)}><Icon size={15} />{label}</button>;
                })}
            </nav>}
            {error && <div className="plan-error" role="alert">{error}</div>}
            <div className="plan-scroll" ref={content}><div className="plan-content" key={tab}>
                <Page model={model} />
            </div></div>
            {tab === 'updates' && updates.length > 0 && <footer>
                <button className="plan-primary" disabled={busy} onClick={() => submit({action:'review', through:board.seq})}>
                    <CheckCheck size={18} /> Mark changes reviewed
                </button>
            </footer>}
        </div>
    </dialog>;
}

export function PlanningPanel({ model }) {
    return model.page ? <Sheet model={model} /> : null;
}

export function InboxCatchUp({ chat, dismiss }) {
    const model = usePlanning(chat, {tab:'updates'});
    useEffect(() => { if (!model.page) dismiss(); }, [model.page, dismiss]);
    return <PlanningPanel model={model} />;
}
