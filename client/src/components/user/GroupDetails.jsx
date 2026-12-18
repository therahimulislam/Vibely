import { useEffect, useState } from 'react';
import {
    Check, Clock3, Copy, Crown, ImageIcon, Link2, Link2Off, MessageSquare, Plus,
    Search, ShieldCheck, Timer, UserMinus, UserPlus, Users, Vote,
} from 'lucide-react';
import api from '../../api/axios';
import useChatStore from '../../store/useChatStore';
import { getDisplayName } from '../../utils/userDisplay';
import Sheet from '../ui/Sheet';
import { DetailRow, Empty, Portrait, Problem, Toggle } from './DetailRows';

const idOf = value => value?._id || value;

export function groupInfo(chat, viewer) {
    const owner = idOf(chat.groupOwner || chat.groupAdmin);
    const admins = new Set([owner, ...(chat.groupAdmins || []).map(idOf)]);
    const role = id => id === owner ? 'Owner' : admins.has(id) ? 'Admin' : 'Member';
    return {
        chat, viewer, role, admin:admins.has(viewer._id),
        members:(chat.participants || []).filter(Boolean),
        links:(chat.inviteLinks || []).filter(link => !link.revokedAt),
        pending:chat.pendingJoinRequests || [],
    };
}

export function GroupOverview({ info, go }) {
    const { chat, members, links, pending, admin } = info;
    return <>
        <h3>Group</h3>
        <div className="info-card">
            <DetailRow icon={Users} title="Members & roles" onClick={() => go('members')}>
                <span className="info-stack">{members.slice(0,3).map(m =>
                    <Portrait key={m._id} name={m.name} src={m.avatar}/>)}</span>
            </DetailRow>
            <DetailRow icon={Link2} tone="blue" title={admin ? 'Invites & requests' : 'Invite links'} onClick={() => go('invites')}>
                {pending.length > 0 ? <span className="info-badge">{pending.length} pending</span> :
                    links.length > 0 && <small>{links.length} active</small>}
            </DetailRow>
            <DetailRow icon={ShieldCheck} tone="peach" title="Group permissions" onClick={() => go('permissions')}
                subtitle={chat.groupSettings?.adminOnlyMessages ? 'Only admins can post' : 'All members can post'}/>
        </div>
    </>;
}

export function AddMembers({ info, busy, run }) {
    const [query, setQuery] = useState('');
    const [result, setResult] = useState({});
    const [attempt, retry] = useState(0);
    const term = query.trim().replace(/^@/, '');
    useEffect(() => {
        if (!term) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const {data} = await api.get('/users',{params:{search:term}, signal:controller.signal});
                if (!controller.signal.aborted) setResult({term, people:data.users || []});
            } catch {
                if (!controller.signal.aborted) setResult({term, error:true});
            }
        },240);
        return () => { clearTimeout(timer); controller.abort(); };
    },[term,attempt]);

    const ids = new Set(info.members.map(p => p._id));
    const matches = result.people?.filter(person => !ids.has(person._id)) || [];
    const add = person => run(async () => {
        await useChatStore.getState().addToGroup(info.chat._id, person._id);
        setQuery('');
    }, 'Member added');
    return <>
        <label className="v-search"><Search size={17}/>
            <input type="search" maxLength={80} aria-label="Find people to add" value={query}
                onChange={e => setQuery(e.target.value)} placeholder="Name or @username"
                onKeyDown={e => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && term && result.term === term && matches.length === 1)
                        add(matches[0]);
                }}/>
        </label>
        {!term ? <Empty icon={UserPlus}>Search for someone to add to {info.chat.groupName}.</Empty> :
            result.term !== term ? <p role="status" className="info-note">Searching…</p> :
            result.error ? <Problem retry={()=>{ setResult({}); retry(n=>n+1); }}>Couldn’t search people.</Problem> :
            !matches.length ? <Empty icon={Search}>No new people found.</Empty> :
            <div className="info-card">{matches.map(person =>
                <DetailRow key={person._id} leading={<Portrait name={person.name} src={person.avatar}/>}
                    title={getDisplayName(person, info.viewer)} subtitle={'@' + person.username}>
                    <button className="v-subtle" aria-label={'Add ' + person.name} onClick={() => add(person)}
                        disabled={busy}><Plus size={15}/>Add</button>
                </DetailRow>)}</div>}
    </>;
}

export function Members({ info, busy, run, onAdd }) {
    const { chat, members, admin, viewer, role } = info;
    const [opened, setOpened] = useState(null);
    const [remove, setRemove] = useState(null);
    const priority = {Owner:0, Admin:1, Member:2};
    const sorted = [...members].sort((a,b) => priority[role(a._id)] - priority[role(b._id)]);
    function setRole(person, next) {
        run(async () => {
            await useChatStore.getState().updateGroupMemberRole(chat._id, person._id, next);
            setOpened(null);
        }, next === 'admin' ? 'Admin added' : 'Role changed to member');
    }
    return <>
        {admin && <button className="info-primary" disabled={busy} onClick={onAdd}>
            <UserPlus size={18}/>Add members
        </button>}
        <h3>Members · {members.length}</h3>
        <div className="info-card">{sorted.map(person => {
            const id = person._id;
            const self = id === viewer._id;
            const canEdit = admin && !self && role(id) !== 'Owner';
            const expanded = canEdit && opened === id;
            const promote = role(id) === 'Member';
            return <div key={id}>
                <DetailRow leading={<Portrait name={person.name} src={person.avatar}/>}
                    title={person.name + (self ? ' (you)' : '')} subtitle={person.username && '@' + person.username}
                    onClick={canEdit ? () => setOpened(expanded ? null : id) : undefined}
                    aria-expanded={canEdit ? expanded : undefined}>
                    {!promote && <span className="info-badge" data-owner={role(id) === 'Owner'}>
                        {role(id) === 'Owner' && <Crown size={13}/>}{role(id)}</span>}
                </DetailRow>
                {expanded && <div className="info-actions">
                    <button disabled={busy} onClick={() => setRole(person, promote ? 'admin' : 'member')}>
                        <ShieldCheck size={16}/>{promote ? 'Make admin' : 'Make member'}</button>
                    <button disabled={busy} className="info-danger" onClick={() => setRemove(person)}>
                        <UserMinus size={16}/>Remove</button>
                </div>}
            </div>;
        })}</div>
        <p className="info-note">Admins manage members, invites and permissions. The group owner keeps their role.</p>
        {remove && <Confirm title="Remove member?" label="Remove" close={() => setRemove(null)} confirm={() => {
            setRemove(null);
            run(() => useChatStore.getState().removeFromGroup(chat._id, remove._id), 'Member removed');
        }}>Remove {remove.name} from {chat.groupName}?</Confirm>}
    </>;
}

function Confirm({ title, label, children, close, confirm }) {
    return <Sheet title={title} close={close}>
        <p>{children}</p>
        <div className="request-actions">
            <button className="v-subtle" onClick={close}>Cancel</button>
            <button className="v-primary destructive" onClick={confirm}>{label}</button>
        </div>
    </Sheet>;
}

const inviteURL = link => link.url || window.location.origin + '/join/' + link.code;
const date = time => new Date(time).toLocaleDateString([], {month:'short', day:'numeric', year:'numeric'});

export function Invites({info, busy, run}) {
    const {chat, admin, links, pending} = info;
    const [revoke, setRevoke] = useState(null);
    const store = useChatStore.getState();
    const create = () => run(async () => {
        const {inviteLink} = await store.createInviteLink(chat._id);
        try {
            await navigator.clipboard.writeText(inviteURL(inviteLink));
            return 'Invite link created and copied';
        } catch { return 'Link created. Select the link to copy it.'; }
    });
    return <>
        {admin && <button className="info-primary" disabled={busy} onClick={create}><Plus size={18}/>Create link</button>}
        {(admin || pending.length > 0) && <>
            <h3>Join requests · {pending.length}</h3>
            {pending.length ? <div className="info-card">{pending.map(request => {
                const person = request.userId;
                const review = action => run(() => store.reviewJoinRequest(chat._id, person._id, action),
                    action === 'accept' ? 'Member approved' : 'Request declined');
                return <div key={request._id || idOf(person)}>
                    <DetailRow title={person?.name || 'Invite request'} leading={<Portrait name={person?.name} src={person?.avatar}/>}
                        subtitle={(person?.username ? '@' + person.username + ' · ' : '') + date(request.requestedAt)}/>
                    {admin && person?._id && <div className="info-actions">
                        <button disabled={busy} onClick={() => review('accept')}><Check size={16}/>Accept</button>
                        <button disabled={busy} className="info-danger" onClick={() => review('reject')}>Reject</button>
                    </div>}
                </div>;
            })}</div> : <p className="info-note">No pending requests.</p>}
        </>}
        <h3>Active links · {links.length}</h3>
        {!links.length ? <Empty icon={Link2}>No active invite links</Empty> :
            <div className="info-card">{links.map(link => <div className="info-invite" key={link.code}>
                <small>{link.createdAt ? 'Created ' + date(link.createdAt) : 'Group invitation'}</small>
                <p>{inviteURL(link)}</p>
                <div className="info-actions">
                    <button disabled={busy} onClick={() => run(() => navigator.clipboard.writeText(inviteURL(link)), 'Invite link copied')}>
                        <Copy size={16}/>Copy link</button>
                    {admin && <button disabled={busy} className="info-danger" onClick={() => setRevoke(link.code)}>
                        <Link2Off size={16}/>Revoke</button>}
                </div>
            </div>)}</div>}
        {revoke && <Confirm title="Revoke link?" label="Revoke" close={() => setRevoke(null)} confirm={() => {
            setRevoke(null);
            run(() => store.revokeInviteLink(chat._id, revoke), 'Invite link revoked');
        }}>People with this link will no longer be able to join the group.</Confirm>}
    </>;
}

const timers = [[0,'Off'], [24,'24 hours'], [168,'7 days'], [2160,'90 days']];
const delays = [[0,'Off'], [15,'15 sec'], [30,'30 sec'], [60,'1 min'], [300,'5 min'], [900,'15 min'], [3600,'1 hour']];
const controls = [
    ['adminOnlyMessages', MessageSquare, 'Admin-only posting', 'Only admins can send messages.'],
    ['allowMemberMedia', ImageIcon, 'Member media sharing', 'Allow photos, videos, files and voice notes.'],
    ['allowMemberPolls', Vote, 'Member polls', 'Let members create polls.'],
    ['joinApprovalEnabled', ShieldCheck, 'Join approval', 'Review requests from invite links.'],
];

export function Permissions({info, busy, run}) {
    const {chat, admin} = info;
    const rules = {allowMemberMedia:true, allowMemberPolls:true, ...chat.groupSettings};
    const save = changes => run(() => useChatStore.getState().updateGroupSettings(chat._id, changes), 'Group settings saved');
    const change = (key,value) => save({groupSettings:{[key]:value}});
    return <>
        {!admin && <p className="info-note">Only admins can change group permissions.</p>}
        <h3>Messages</h3>
        <div className="info-card">
            {controls.map(([key,Icon,title,subtitle]) =>
                <Toggle key={key} icon={Icon} title={title} subtitle={subtitle} active={!!rules[key]}
                    disabled={!admin || busy} change={value => change(key,value)}/>)}
        </div>
        <h3>Timing</h3>
        <div className="info-card">
            <DetailRow icon={Timer} tone="blue" title="Disappearing messages" subtitle="Applies to new messages.">
                <select aria-label="Disappearing messages" disabled={!admin || busy}
                    value={chat.disappearingMessages?.durationHours || 0}
                    onChange={e=>save({disappearingMessages:{durationHours:Number(e.target.value)}})}>
                    {timers.map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </DetailRow>
            <DetailRow icon={Clock3} tone="peach" title="Slow mode" subtitle="Wait between messages.">
                <select aria-label="Slow mode" disabled={!admin || busy} value={rules.slowModeSeconds || 0}
                    onChange={e=>change('slowModeSeconds',Number(e.target.value))}>
                    {delays.map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </DetailRow>
        </div>
    </>;
}
