import useClock from '../../hooks/useClock';
import { useEffect, useRef, useState } from 'react';
import {
    ArrowLeft, ArrowUpRight, AtSign, Bell, BellOff, CalendarDays, Camera, Check, Crown,
    Globe, ImageIcon, Instagram, Monitor, Phone, Pin, Search, ShieldCheck,
    UserPlus, UserRoundCheck, Users, Video, Volume2, X,
} from 'lucide-react';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import { getDisplayName } from '../../utils/userDisplay';
import ContactEditor from './ContactEditor';
import AvatarCropModal from './AvatarCropModal';
import { DetailRow, Empty, Portrait, Problem, Toggle } from './DetailRows';
import { AddMembers, GroupOverview, groupInfo, Invites, Members, Permissions } from './GroupDetails';
import { Library, MediaGrid, PinnedBoard, useLibrary } from './ChatLibrary';
import './chatDetails.css';
import {WallpaperEntry} from '../../wallpapers/Wallpaper';

const screens = {
    add:'Add members', members:'Members & roles', permissions:'Group permissions', invites:'Invites & requests',
    notifications:'Notifications', pins:'Pinned messages', library:'Chat library',
    mutual:'Groups in common', shared:'Recent shared items',
};
const muteOptions = [[0,'Off'],[1,'1 hour'],[8,'8 hours'],[168,'1 week'],[-1,'Always']];
const hour = 3600000;

function Notifications({ chat, settings, busy, run }) {
    const clock = useClock('full');
    const remaining = (Date.parse(settings.mutedUntil) - Date.now()) / hour;
    const preset = !(remaining > 0) ? 0 : remaining > 168 ? -1 : remaining <= 1 ? 1 : remaining <= 8 ? 8 : 168;
    const save = changes => run(async () => {
        if (changes.desktop && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            await Notification.requestPermission();
        }
        await useAuthStore.getState().saveChatNotificationSettings({
            chatId:chat._id, sound:settings.sound || 'default', mutedUntil:settings.mutedUntil || null,
            desktop:!!settings.desktop, mentionsOnly:!!settings.mentionsOnly, ...changes,
        });
    }, 'Notification settings saved');
    function mute(hours) {
        const until = hours < 0 ? '2999-12-31T00:00:00.000Z' : new Date(Date.now() + hours * hour).toISOString();
        save({mutedUntil:hours ? until : null});
    }
    return <>
        <h3>Mute notifications</h3>
        <div className="info-card">
            {muteOptions.map(([value,label]) => <button className="info-choice" key={value} disabled={busy}
                aria-pressed={preset === value} onClick={() => mute(value)}>{label}{preset === value && <Check size={18}/>}</button>)}
        </div>
        {preset > 0 && <p className="info-note">Muted until {clock(settings.mutedUntil)}.</p>}
        <h3>Chat alerts</h3>
        <div className="info-card">
            {chat.isGroup && <Toggle title="Mentions only" icon={AtSign} tone="blue"
                active={!!settings.mentionsOnly} disabled={busy} change={mentionsOnly => save({mentionsOnly})}/>}
            <Toggle title="Desktop notifications" icon={Monitor} tone="lilac" active={!!settings.desktop} disabled={busy}
                subtitle={settings.desktop && typeof Notification !== 'undefined' && Notification.permission === 'denied'
                    ? 'Notifications are blocked in this browser.' : null}
                change={desktop => save({desktop})}/>
            <Toggle title="Notification sound" icon={Volume2} active={settings.sound !== 'silent'} disabled={busy}
                subtitle={settings.sound === 'silent' ? 'Silent' : 'Default tone'}
                change={enabled => save({sound:enabled ? 'default' : 'silent'})}/>
        </div>
    </>;
}

function usePublicProfile(id) {
    const [profile, setProfile] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, retry] = useState(0);
    useEffect(() => {
        if (!id) return;
        const controller = new AbortController();
        api.get('/users/' + id, {signal:controller.signal}).then(({data}) => {
            if (!controller.signal.aborted) setProfile(data.user);
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [id,attempt]);
    return {profile, failed, retry:() => { setFailed(false); retry(n=>n+1); }};
}

function ContactOverview({ person, saved, go, edit }) {
    const links = person.socialLinks || {};
    const website = links.website && (/^https?:\/\//i.test(links.website) ? links.website : 'https://' + links.website);
    return <>
        <h3>Contact</h3>
        <div className="info-card">
            <DetailRow icon={saved ? UserRoundCheck : UserPlus}
                title={saved ? 'Saved in contacts' : 'Add to contacts'}
                subtitle={person.name !== person.preferredName && person.preferredName ? person.name : null}
                onClick={edit}/>
            <DetailRow icon={Users} tone="blue" title="Groups in common" onClick={()=>go('mutual')}>
                <small>{person.mutualGroups?.length ?? '…'}</small>
            </DetailRow>
            {person.createdAt && <DetailRow icon={CalendarDays} tone="peach" title="Joined Vibely">
                <small>{new Date(person.createdAt).toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'})}</small>
            </DetailRow>}
        </div>
        {(website || links.instagram || links.x) && <>
            <h3>Public links</h3>
            <div className="info-card">
                {website && <DetailRow icon={Globe} href={website} title={links.website}><ArrowUpRight size={17}/></DetailRow>}
                {links.instagram && <DetailRow icon={Instagram} tone="lilac" title={links.instagram}/>}
                {links.x && <DetailRow icon={AtSign} tone="blue" title={links.x}/>}
            </div>
        </>}
    </>;
}

function MutualGroups({ groups, close }) {
    const chats = useChatStore(s => s.chats);
    if (!groups?.length) return <Empty icon={Users}>No groups in common yet</Empty>;
    return <div className="info-card">{groups.map(group => {
        const match = chats.find(c => c._id === group._id);
        return <DetailRow key={group._id} leading={<Portrait name={group.name} src={group.avatar} group/>}
            title={group.name} subtitle={group.memberCount + ' members'}
            onClick={match ? () => { close(); useChatStore.getState().setActiveChat(match); } : undefined}/>;
    })}</div>;
}

function Identity({ name, person, info, online, changePhoto, busy }) {
    const role = info?.role(info.viewer._id);
    const Icon = role === 'Owner' ? Crown : role === 'Admin' ? ShieldCheck : Users;
    return <section className="info-identity">
        <div className="info-cover" data-group={!!info}/>
        <div className="info-photo">
            <Portrait name={person?.name || name} src={info ? info.chat.groupAvatar : person?.avatar} group={!!info}/>
            {info?.admin && <button onClick={changePhoto} disabled={busy} title="Change group icon" aria-label="Change group icon">
                <Camera size={17}/></button>}
            {online && <i/>}
        </div>
        <h2>{name}</h2>
        <div className="info-meta">
            {info ? <>
                <span>{info.members.length} {info.members.length === 1 ? 'member' : 'members'}</span>
                <span className="info-badge" data-owner={role === 'Owner'}><Icon size={14}/>{role}</span>
            </> : <>
                {person?.username && <span>@{person.username}</span>}
                {online && <span className="info-badge">Online</span>}
            </>}
        </div>
        {person?.bio && <p>{person.bio}</p>}
    </section>;
}

export default function ChatDetailsDrawer({ chat, user, addMembers, onClose, onCall, onSearch, onJump, callBusy }) {
    const dialog = useRef(null);
    const body = useRef(null);
    const photo = useRef(null);
    const previous = useRef(null);
    const [screen, setScreen] = useState(addMembers ? 'add' : 'home');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const [editing, setEditing] = useState(false);
    const viewer = useAuthStore(s => s.user);
    const online = useChatStore(s => s.onlineUsers.has(user?._id));
    const pins = useChatStore(s => s.pinnedMessages);
    const library = useLibrary(chat._id);
    useEffect(() => { if (screen === 'home') library.change('media'); }, [screen,library.change]);
    const {profile, failed, retry} = usePublicProfile(user?._id);
    const person = profile || user;
    const group = chat.isGroup ? groupInfo(chat, viewer) : null;
    const info = person ? null : group;
    const name = info ? chat.groupName || 'Group chat' : getDisplayName(person, viewer);
    const saved = viewer.contacts?.some(item => (item._id || item) === person?._id);
    const settings = viewer.preferences?.chatNotifications?.find(item => item.chatId === chat._id) || {};
    const muted = Date.parse(settings.mutedUntil) > Date.now();
    const home = screen === 'home';
    const title = home ? (info ? 'Group details' : 'Contact details') :
        screen === 'invites' && !info?.admin ? 'Invite links' : screens[screen];
    const total = Object.values(library.counts).reduce((sum,n)=>sum+n,0);

    useEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);
    useEffect(() => {
        const panel = body.current;
        const source = home && previous.current;
        panel.scrollTop = source?.top || 0;
        (source && panel.querySelectorAll('button')[source.index] || dialog.current.querySelector('h1'))
            ?.focus({preventScroll:true});
    }, [screen,home]);
    useEffect(() => {
        if (!feedback || feedback.error) return;
        const timer = setTimeout(() => setFeedback(null), 2300);
        return () => clearTimeout(timer);
    }, [feedback]);

    function go(next) {
        if (home) previous.current = {
            top:body.current.scrollTop,
            index:[...body.current.querySelectorAll('button')].indexOf(document.activeElement),
        };
        setFeedback(null);
        setScreen(next);
    }
    function back() {
        if (file) setFile(null);
        else if (home) onClose();
        else go(screen === 'add' ? 'members' : 'home');
    }
    async function run(action, success) {
        if (busy) return;
        setFeedback(null);
        setBusy(true);
        try {
            const result = await action();
            const message = success || result;
            if (typeof message === 'string') setFeedback({message});
        } catch (error) {
            setFeedback({error:true, message:error.response?.data?.error || error.message || 'Couldn’t save changes. Please try again.'});
        } finally { setBusy(false); }
    }
    function upload(cropped) {
        setFile(null);
        const data = new FormData();
        data.append('groupAvatar', cropped);
        run(() => useChatStore.getState().updateGroupProfile(chat._id, data), 'Group icon updated');
    }
    const controls = {info,busy,run};
    const groupContact = person && chat.isGroup;
    const actions = [
        ...(onCall ? [[Phone,'Voice',()=>onCall('audio'),callBusy], [Video,'Video',()=>onCall('video'),callBusy]] : []),
        [Search,groupContact ? 'Search group' : 'Search',onSearch],
        [muted ? BellOff : Bell, groupContact ? 'Group alerts' : muted ? 'Muted' : 'Alerts', ()=>go('notifications')],
    ];

    return <dialog ref={dialog} className="chat-info" aria-label={title}
        onCancel={event => { if (event.target === dialog.current) { event.preventDefault(); back(); } }}
        onClick={event => { if (event.target === dialog.current && !file) onClose(); }}>
        <div className="info-panel" inert={file ? '' : undefined}>
            <header className="info-head" data-cover={home}>
                {!home && <button className="icon-button" aria-label={screen === 'add' ? 'Back to members' : 'Back to details'} onClick={back}><ArrowLeft size={20}/></button>}
                <h1 tabIndex={-1}>{title}</h1>
                <button className="icon-button" onClick={onClose} aria-label="Close panel"><X size={20}/></button>
            </header>
            <div className="info-body" ref={body} onScroll={e=>{
                dialog.current.dataset.scrolled = e.currentTarget.scrollTop > 34;
            }}>
                <div className="info-content" key={screen}>
                    {home && <>
                        <Identity name={name} person={person} info={info} online={online}
                            changePhoto={()=>photo.current.click()} busy={busy}/>
                        {info?.admin && <input ref={photo} type="file" hidden aria-label="Group icon"
                            accept="image/png,image/jpeg,image/webp" onChange={event=>{
                                setFile(event.target.files[0] || null);
                                event.target.value='';
                            }}/>}
                        {groupContact && <p className="info-note text-center">In {chat.groupName}</p>}
                        <div className="info-shortcuts">
                            {actions.map(([Icon,label,click,disabled]) =>
                                <button key={label} onClick={click} disabled={disabled}><Icon size={21}/>{label}</button>)}
                        </div>
                        {!groupContact && <div className="info-card"><WallpaperEntry chatId={chat._id} name={name}/></div>}
                        {info ? <GroupOverview info={info} go={go}/> : <>
                            {failed && <Problem retry={retry}>Couldn’t load this profile.</Problem>}
                            <ContactOverview person={person} saved={saved} go={go} edit={()=>setEditing(true)}/>
                        </>}
                        <h3>{groupContact ? chat.groupName : 'Shared in this chat'}</h3>
                        <div className="info-card">
                            <DetailRow icon={ImageIcon} tone="lilac" title="Media, files & links" onClick={()=>go('library')}>
                                <small>{total ? total + (library.more || library.pending || library.unavailable ? '+' : '') :
                                    library.failed ? 'Retry' : library.pending ? '…' : library.locked ? 'Locked' :
                                    library.more || library.unavailable ? 'Browse' : 0}</small>
                            </DetailRow>
                            {library.tab === 'media' && library.items.length > 0 &&
                                <div className="library-strip"><MediaGrid items={library.items.slice(0,4)}/></div>}
                            <DetailRow icon={Pin} tone="peach" title="Pinned messages" onClick={()=>go('pins')}>
                                <small>{pins.length}</small>
                            </DetailRow>
                        </div>
                        {person && profile?.sharedMedia?.length > 0 && <>
                            <h3>Across shared chats</h3>
                            <div className="info-card">
                                <DetailRow icon={ImageIcon} title="Recent shared items" onClick={()=>go('shared')}/>
                            </div>
                        </>}
                    </>}
                    {screen === 'members' && <Members {...controls} onAdd={()=>go('add')}/>}
                    {screen === 'add' && info?.admin && <AddMembers {...controls}/>}
                    {screen === 'permissions' && <Permissions {...controls}/>}
                    {screen === 'invites' && <Invites {...controls}/>}
                    {screen === 'notifications' && <Notifications settings={settings} chat={chat} busy={busy} run={run}/>}
                    {screen === 'library' && <Library library={library}/>}
                    {screen === 'pins' && <PinnedBoard pins={pins} busy={busy} run={run} canManage={!group || group.admin} jump={onJump}/>}
                    {screen === 'mutual' && (failed ? <Problem retry={retry}>Couldn’t load shared groups.</Problem> :
                        !profile ? <p role="status" className="info-note">Loading…</p> :
                        <MutualGroups groups={profile.mutualGroups} close={onClose}/>)}
                    {screen === 'shared' && <MediaGrid items={profile.sharedMedia}/>}
                </div>
            </div>
            {feedback && <button className="info-feedback" onClick={() => setFeedback(null)}>
                <span role={feedback.error ? 'alert' : 'status'}>{feedback.message}</span><X size={16}/>
            </button>}
        </div>
        {editing && <ContactEditor person={person} saved={saved} close={()=>setEditing(false)}
            onSaved={()=>{ setEditing(false); retry(); }}/>}
        {file && <AvatarCropModal file={file} title="Adjust group icon" onCancel={()=>setFile(null)}
            onConfirm={upload} portalTarget={dialog.current}/>}
    </dialog>;
}
