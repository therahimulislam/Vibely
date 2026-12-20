import { useRef, useState } from 'react';
import { ArrowLeft, Check, ImagePlus, LayoutGrid, Layers, List, Play, Plus, RefreshCw } from 'lucide-react';
import useClock from '../../hooks/useClock';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import useStatusStore from '../../store/useStatusStore';
import StatusComposerModal, { statusFormats } from './StatusComposerModal';
import StatusSticker from './StatusSticker';
import './status.css';

export function StatusHeader({ onBack, onRefresh, isLoading }) {
    return <>
        <button className="icon-button status-back" aria-label="Back to chats" onClick={onBack}><ArrowLeft size={21}/></button>
        <h1 className="status-title">Status</h1>
        <button className="icon-button" aria-label="Refresh statuses" onClick={onRefresh} disabled={isLoading}>
            <RefreshCw className={isLoading ? 'animate-spin' : ''} size={18}/>
        </button>
    </>;
}

function StatusSample({ group }) {
    const latest = group.items.at(-1);
    const style = latest.appearance;
    return <span className="status-sample" style={{ background: latest.background }} data-wash={!!style?.font}>
        {latest.type === 'image' ? <img alt="" loading="lazy" src={latest.mediaUrl} data-look={style?.look}/> :
            latest.type === 'video' ? <>
                <video playsInline preload="metadata" muted src={latest.mediaUrl + '#t=0.1'} data-look={style?.look}/>
                <span className="status-play"><Play fill="currentColor" strokeWidth={1.5}/></span>
            </> : <strong data-typeface={style?.font} data-align={style?.alignment}>{latest.text}</strong>}
        <StatusSticker appearance={style}/>
        {group.items.length > 1 && <small><Layers size={13}/>{group.items.length}</small>}
    </span>;
}

export default function StatusPage({ user, myStatuses, statuses, isLoading, onOpenGroup, onRefresh }) {
    const clock = useClock();
    const error = useStatusStore(s => s.error);
    const [compact, setCompact] = useState(false);
    const [draft, setDraft] = useState(null);
    const picker = useRef(null);
    const ownCount = myStatuses?.items.length || 0;

    return <main className="status-page">
        <div className="status-create">
            {ownCount ? <>
                <button className="status-personal status-tile" onClick={() => onOpenGroup(myStatuses, true)}>
                    <StatusSample group={myStatuses}/>
                    <span><b>My status</b><small>{ownCount} {ownCount === 1 ? 'update' : 'updates'} · {clock(myStatuses.latestAt)}</small></span>
                </button>
                <button className="status-add" aria-label="Add a status" onClick={() => setDraft({})}><Plus size={22}/></button>
            </> : <button className="status-personal" onClick={() => setDraft({})}>
                <span className="status-orbit"><Plus size={25} strokeWidth={2.3}/></span>
                <span><b>Add a status</b><small>Mutual contacts · 24h</small></span>
            </button>}
            <button className="status-gallery" aria-label="Add a photo or video" title="Photo or video" onClick={() => picker.current.click()}>
                <ImagePlus size={21}/>
            </button>
            <input ref={picker} type="file" hidden aria-label="Choose status media" accept={statusFormats.join(',')}
                onChange={e => {
                    const file = e.target.files[0];
                    if (file) setDraft({ file });
                    e.target.value = '';
                }}/>
        </div>

        <div className="status-heading">
            <h2>Recent updates</h2>
            {statuses.length > 0 && <>
                <span>{statuses.length}</span>
                <button className="icon-button" aria-label={compact ? 'Show cards' : 'Show list'} onClick={() => setCompact(!compact)}>
                    {compact ? <LayoutGrid size={19}/> : <List size={21}/>}
                </button>
            </>}
        </div>
        {error && <p className="v-error" role="alert">{error} <button onClick={onRefresh}>Try again</button></p>}
        <div className="status-grid" data-compact={compact}>
            {statuses.map(group => {
                const name = getDisplayName(group.user, user);
                const time = clock(group.latestAt);
                const count = group.items.length;
                return <button key={group.user._id} className="status-tile" data-fresh={group.hasUnviewed}
                    aria-label={name + ', ' + count + (count === 1 ? ' update' : ' updates') + ', ' + time + (group.hasUnviewed ? ', new' : ', viewed')}
                    onClick={() => onOpenGroup(group, false)}>
                    <StatusSample group={group}/>
                    <span className="status-identity">
                        <span className="v-avatar">{group.user.avatar ?
                            <img src={group.user.avatar} alt=""/> : <AvatarFallback name={name}/>}</span>
                        <span><b>{name}</b><small>{time}{compact && count > 1 && ' · ' + count + ' updates'}</small></span>
                    </span>
                    <span className="status-fresh">{group.hasUnviewed ? 'New' : <><Check size={14}/>Viewed</>}</span>
                </button>;
            })}
        </div>
        {!statuses.length && !error && (isLoading ?
            <div className="status-loading" role="status">Loading updates…</div> :
            <div className="status-empty">
                <div aria-hidden="true"><i/><i/><i/></div>
                <h3>No updates yet</h3>
                <p>When your mutual contacts share a photo, video or thought, you’ll see it here for 24 hours.</p>
            </div>)}
        {draft && <StatusComposerModal initialFile={draft.file} onClose={() => setDraft(null)}/>}
    </main>;
}
