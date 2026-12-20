import useClock from '../../hooks/useClock';
import { ArrowLeft, Plus, RefreshCw, CircleDashed, Play, ImagePlus, ChevronRight } from 'lucide-react';
import { getDisplayName } from '../../utils/userDisplay';
import AvatarFallback from '../ui/AvatarFallback';
import useStatusStore from '../../store/useStatusStore';

export default function StatusPage({user,myStatuses,statuses,isLoading,onCreate,onOpenGroup,onRefresh,onBack}) {
    const clock = useClock();
    const error = useStatusStore(s=>s.error);
    const groups = [myStatuses,...statuses].filter(group=>group?.items?.length);
    return <main className="status-page">
        <header><button className="icon-button" aria-label="Back to chats" onClick={onBack}><ArrowLeft size={20}/></button>
            <h1>Status</h1><button className="icon-button" aria-label="Refresh statuses" onClick={onRefresh} disabled={isLoading}>
                <RefreshCw className={isLoading?'animate-spin':''} size={18}/></button></header>
        <div className="status-content">
            <button className="status-cover" onClick={onCreate}>
                <span><Plus size={24}/></span><strong>Add a status</strong>
                <small>Visible to mutual contacts for 24 hours</small>
            </button>
            <h2>Recent updates <span>{groups.length}</span></h2>
            {error && <p className="v-error" role="alert">{error} <button onClick={onRefresh}>Try again</button></p>}
            <div className="status-grid">{groups.map(group=>{
                const latest = group.items.at(-1);
                const own = group === myStatuses;
                const name = own?'My status':getDisplayName(group.user,user);
                return <button key={group.user._id} className="status-tile" onClick={()=>onOpenGroup(group,own)}>
                    <span className="status-sample" style={{background:latest.background}}>
                        {latest.type==='image'?<img alt="" src={latest.mediaUrl}/>:
                            latest.type==='video'?<><video playsInline preload="metadata" muted src={latest.mediaUrl}/><Play size={28}/></>:
                            <strong>{latest.text}</strong>}
                        {group.items.length>1 && <small>{group.items.length}</small>}
                    </span>
                    <span className="v-person">
                        <span className="v-avatar" data-fresh={group.hasUnviewed}>{group.user.avatar?
                            <img src={group.user.avatar} alt=""/>:<AvatarFallback name={name}/>}</span>
                        <span><b>{name}</b><small>{group.hasUnviewed?'New · ':''}{clock(group.latestAt)}</small></span>
                    </span>
                </button>;
            })}</div>
            {!groups.length && !isLoading && !error && <div className="v-empty">
                <CircleDashed size={34}/><b>No updates yet</b>
                <span>Updates appear here when you’ve both saved each other as contacts.</span>
                <button className="v-subtle" onClick={onCreate}><ImagePlus size={17}/>Share a moment<ChevronRight size={15}/></button>
            </div>}
        </div>
    </main>;
}
