import { useEffect, useRef, useState } from 'react';
import {
    Clock3, Archive, BellRing, Bookmark, Eye, Folder, Library, MapPin, ArrowLeft, AtSign, Camera, Check, ChevronRight, Globe, Instagram, LogOut,
    HardDrive, MonitorSmartphone, Moon, Pencil, ShieldCheck, Smartphone, Monitor, X,
} from 'lucide-react';
import { defaultClock, clockFormatter } from '../../utils/formatters';
import useClock from '../../hooks/useClock';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import usePrivacy, { keyStatus } from '../../store/usePrivacy';
import useThemeStore from '../../store/useThemeStore';
import {WallpaperEntry} from '../../wallpapers/Wallpaper';
import ProfilePhotoEditor from './ProfilePhotoEditor';
import AvatarFallback from '../ui/AvatarFallback';
import Modal from '../ui/Modal';
import OfflineStorage from './OfflineStorage';
import SignOutDialog from './SignOutDialog';
import { CHAT_THEME_PRESETS, DEFAULT_CHAT_THEME } from '../../utils/themePresets';
import './profile.css';

const palettes = Object.values(CHAT_THEME_PRESETS);
const labels = { home: 'Profile & settings', edit: 'Edit profile', devices: 'Active devices', offline: 'Offline storage' };
const links = [
    ['website', 'Website', Globe, 'your-site.com'],
    ['instagram', 'Instagram', Instagram, '@username'],
    ['x', 'X / Twitter', AtSign, '@username'],
];

function ProfileEditor({ user, save, busy, cancel }) {
    const [bio, setBio] = useState(user.bio || '');
    const submit = event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const name = form.get('name').trim();
        if (name.length < 2) {
            event.currentTarget.elements.name.focus();
            return;
        }
        save({
            name, username: form.get('username').trim().toLowerCase(), bio: bio.trim(),
            socialLinks: Object.fromEntries(links.map(([key]) => [key, form.get(key).trim()])),
        });
    };
    return <form className="account-edit" onSubmit={submit}>
        <section className="account-card account-fields">
            <label>Display name<input name="name" autoComplete="name" defaultValue={user.name}
                minLength={2} maxLength={50} required pattern=".*\S.*\S.*" title="Enter at least two characters"/></label>
            <label>Username<input name="username" autoCapitalize="none" spellCheck={false} defaultValue={user.username}
                minLength={3} maxLength={30} required pattern="[a-zA-Z0-9._]+" title="Use letters, numbers, underscores and periods"/></label>
            <label><span>Bio <small>{bio.length} / 160</small></span>
                <textarea name="bio" placeholder="A little about you" rows={3} value={bio}
                    onChange={event=>setBio(event.target.value)} maxLength={160}/></label>
        </section>
        <h3>Public links</h3>
        <section className="account-card account-fields">
            {links.map(([key,label,Icon,hint])=><label key={key}>
                <span><Icon size={15}/>{label}</span>
                <input name={key} defaultValue={user.socialLinks?.[key] || ''} maxLength={key === 'website' ? 512 : 60}
                    autoCapitalize="none" placeholder={hint} spellCheck={false}/>
            </label>)}
        </section>
        <div className="account-actions">
            <button type="button" className="account-cancel" onClick={cancel} disabled={busy}>Cancel</button>
            <button className="account-save" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
    </form>;
}

function Devices({ sessions, revoke, busy, retry }) {
    const clock = useClock('short');
    const [target, setTarget] = useState(null);
    if (!sessions) return <button className="account-cancel" onClick={retry}>Reload devices</button>;
    const current = sessions.find(s => s.isCurrent);
    const others = sessions.filter(s => !s.isCurrent);
    const device = item => {
        const mobile = /mobile|phone|android|ios/i.test([item.device, item.os].join(' '));
        const Icon = mobile ? Smartphone : Monitor;
        const label = [item.browser, item.os].filter(Boolean).join(' on ') || item.device || 'Unknown browser';
        return <div key={item._id} className="account-row">
            <span className="account-symbol"><Icon size={19}/></span>
            <span className="account-label"><b>{label}</b><small>{item.device} · {item.ip || 'IP unavailable'}</small>
                <small className="device-place"><MapPin size={13}/>{item.location || 'Location unavailable'}</small>
                <small>{item.isCurrent ? 'Active now' : 'Last active ' + clock(item.lastActive)}</small>
            </span>
            {!item.isCurrent && <button className="account-remove" aria-label={'Sign out ' + label}
                disabled={busy} onClick={()=>setTarget(item._id)}><LogOut size={17}/></button>}
        </div>;
    };
    return <>
        <p className="account-note">Approximate sign-in locations come from each device’s IP address. A VPN or mobile network can show a different area.</p>
        <h3>This device</h3>
        {current && <section className="account-card">{device(current)}</section>}
        <h3>Other devices</h3>
        {others.length ? <>
            <section className="account-card">{others.map(device)}</section>
            <button className="account-exit" disabled={busy} onClick={()=>setTarget('all')}>
                <LogOut size={17}/> Sign out all other devices
            </button>
        </> : <p className="account-note">You’re only signed in here.</p>}
        <Modal isOpen={!!target} onClose={()=>setTarget(null)}
            title={target === 'all' ? 'Sign out all other devices?' : 'Sign out this device?'}>
            <p className="text-sm muted mb-5">This browser will stay signed in. Saved encryption keys remain on those devices.</p>
            <div className="flex justify-end gap-2">
                <button className="btn-glass" onClick={()=>setTarget(null)}>Cancel</button>
                <button className="btn-primary" onClick={()=>{ revoke(target); setTarget(null); }}>Sign out</button>
            </div>
        </Modal>
    </>;
}

function Appearance({ selected, choose, busy, timeFormat = defaultClock, setTimeFormat }) {
    const { theme, toggleTheme } = useThemeStore();
    return <>
        <h3>Appearance</h3>
        <section className="account-card">
            <button role="switch" className="account-row" aria-checked={theme === 'dark'} onClick={toggleTheme}>
                <span className="account-symbol lilac"><Moon size={18}/></span>
                <span className="account-label"><b>Dark mode</b></span>
                <span className="account-toggle"/>
            </button>
            <div className="account-row">
                <span className="account-symbol"><Clock3 size={18}/></span>
                <span className="account-label"><b>Time format</b>
                    <small>{clockFormatter(timeFormat)(new Date(2026,0,1,17,30))}</small>
                </span>
                <div role="group" aria-label="Time format" className="clock-choice">
                    {['12','24'].map(mode=><button key={mode} aria-pressed={mode===timeFormat}
                        disabled={busy} onClick={()=>setTimeFormat(mode)}>{mode}-hour</button>)}
                </div>
            </div>
            <WallpaperEntry/>
            <div className="palette-chooser" role="group" aria-label="Chat theme">
                {palettes.map(({id, label, variables, description})=><button key={id} title={description}
                    aria-pressed={id === selected} onClick={()=>choose(id)} disabled={busy}>
                    <span className={'palette-sample ' + id} style={{'--preview':variables['--gradient-sent']}}>
                        {id === selected && <Check strokeWidth={3} size={12}/>}
                    </span>
                    {label}
                </button>)}
            </div>
        </section>
    </>;
}

const inboxTools = [
    ['saved', 'Saved messages', Bookmark],
    ['collections', 'Collections', Library],
    ['reminders', 'Reminders', BellRing],
    ['archived', 'Archived chats', Archive],
    ['folders', 'Manage folders', Folder],
];

export default function UserProfile({ onClose, onInboxAction }) {
    const { user, updateUser } = useAuthStore();
    const keyMode = usePrivacy(state=>state.mode);
    const dialog = useRef(null);
    const photoInput = useRef(null);
    const [screen, setScreen] = useState('home');
    const [file, setFile] = useState(null);
    const [sessions, setSessions] = useState(null);
    const [logout, setLogout] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const currentTheme = user.preferences?.chatTheme || DEFAULT_CHAT_THEME;
    const [pendingTheme, setPendingTheme] = useState(null);

    const navigate = next => {
        setError('');
        setMessage('');
        setScreen(next);
    };
    const back = () => {
        if (file) return setFile(null);
        if (screen === 'home') return onClose();
        navigate('home');
    };
    useEffect(()=>{
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);
    useEffect(()=>{
        dialog.current.scrollTop = 0;
        dialog.current.querySelector('h2')?.focus({preventScroll:true});
    }, [screen]);
    useEffect(()=>{
        if (!message) return;
        const timer = setTimeout(()=>setMessage(''),2500);
        return ()=>clearTimeout(timer);
    }, [message]);

    const loadDevices = async signal => {
        try {
            const {data} = await api.get('/auth/sessions', {signal, timeout:10000});
            setSessions(data.sessions);
        } catch (err) {
            if (err.code !== 'ERR_CANCELED') setSessions(false);
        }
    };
    useEffect(()=>{
        const controller = new AbortController();
        loadDevices(controller.signal);
        return ()=>controller.abort();
    }, []);

    const run = async task => {
        if (busy) return;
        setError('');
        setMessage('');
        setBusy(true);
        try { await task(); }
        catch (err) {
            if (err.code !== 'ERR_CANCELED') setError(err.response?.data?.error || 'Couldn’t save changes. Check your connection and try again.');
        } finally { setBusy(false); }
    };
    const togglePresence = () => run(async () => {
        const {data} = await api.put('/users/privacy/presence', {hidePresence: !user.hidePresence});
        updateUser(data);
        setMessage(data.hidePresence ? 'Online status hidden' : 'Online status shared with accepted chats');
    });
    const save = changes => run(async () => {
        const {data} = await api.put('/users/profile',changes,{timeout:15000});
        // Keep local drafts and preferences that may have changed during this request.
        const {name, username, bio, socialLinks} = data.user;
        updateUser({name, username, bio, socialLinks});
        navigate('home');
        setMessage('Profile saved');
    });
    const setTimeFormat = timeFormat => run(async () => {
        if (timeFormat === user.preferences?.timeFormat) return;
        const {data} = await api.put('/users/profile',{timeFormat},{timeout:10000});
        updateUser({preferences:{timeFormat:data.user.preferences.timeFormat}});
    });
    const choose = id => run(async () => {
        if (id === currentTheme) return;
        setPendingTheme(id);
        window.__setChatTheme?.(id);
        try {
            const {data} = await api.put('/users/profile',{chatTheme:id},{timeout:10000});
            updateUser({preferences:{chatTheme:data.user.preferences.chatTheme}});
        } catch (err) {
            window.__setChatTheme?.(currentTheme);
            throw err;
        } finally { setPendingTheme(null); }
    });
    const upload = async cropped => {
        const form = new FormData();
        form.append('avatar', cropped);
        const {data} = await api.put('/users/profile', form, {timeout:30000});
        updateUser({avatar:data.user.avatar});
        setFile(null);
        setError('');
        setMessage('Photo updated');
    };
    const revoke = target => run(async () => {
        if (target === 'all') await useAuthStore.getState().revokeAllOtherSessions();
        else await useAuthStore.getState().revokeSession(target);
        setSessions(rows=>rows.filter(row=>target === 'all' ? row.isCurrent : row._id !== target));
        setMessage(target === 'all' ? 'All other devices signed out' : 'Device signed out');
    });
    const count = sessions?.length;
    const sessionLabel = sessions === null ? 'Checking devices…' : !sessions ? 'Review signed-in devices' :
        count === 1 ? 'Only this browser' : count + ' signed in';
    return <dialog ref={dialog} className="account-dialog" aria-label="Profile and settings"
        onCancel={e=>{e.preventDefault(); back();}}
        onClick={e=>{ if (e.target === dialog.current) back(); }}>
        <div className="account-panel">
            <header className="account-bar">
                {screen !== 'home' && <button className="icon-button" aria-label="Back to settings" onClick={back}><ArrowLeft size={20}/></button>}
                <h2 tabIndex={-1}>{labels[screen]}</h2>
                <button className="icon-button" aria-label="Close profile" onClick={onClose}><X size={19}/></button>
            </header>
            {(message || error) && <p className={'account-feedback' + (error ? ' problem' : '')} role={error?'alert':'status'}>{error || message}</p>}
            {screen === 'home' && <>
                <section className="account-identity account-card">
                    <img className="account-cover" src="/profile-lake.svg" alt=""/>
                    <div className="account-photo-row">
                        <button className="account-photo" aria-label="Change profile photo" disabled={busy}
                            onClick={()=>user.avatar ? setFile(user.avatar) : photoInput.current.click()}>
                            <span>{user.avatar ? <img src={user.avatar} alt=""/> : <AvatarFallback name={user.name}/>}</span>
                            <i><Camera size={16}/></i>
                        </button>
                        <input type="file" accept="image/*" hidden ref={photoInput} onChange={e=>{
                            setFile(e.target.files?.[0] || null);
                            e.target.value = '';
                        }}/>
                        <button className="account-pencil" onClick={()=>navigate('edit')}><Pencil size={14}/> Edit profile</button>
                    </div>
                    <div className="account-name">
                        <h4>{user.name}</h4><span>@{user.username}</span>
                        {user.bio && <p>{user.bio}</p>}
                    </div>
                </section>
                <h3>Account</h3>
                <section className="account-card">
                    <button className="account-row" onClick={()=>usePrivacy.getState().open({tab:'privacy'})}>
                        <span className="account-symbol"><ShieldCheck size={20}/></span>
                        <span className="account-label"><b>Privacy & recovery</b><small>{keyMode === 'error' ? keyStatus(keyMode) : 'End-to-end encrypted'}</small></span>
                        <ChevronRight size={18}/>
                    </button>
                    <button className="account-row" onClick={()=>navigate('devices')}>
                        <span className="account-symbol peach"><MonitorSmartphone size={19}/></span>
                        <span className="account-label"><b>Active devices</b><small>{sessionLabel}</small></span>
                        <ChevronRight size={18}/>
                    </button>
                    <button className="account-row" onClick={()=>navigate('offline')}>
                        <span className="account-symbol"><HardDrive size={19}/></span>
                        <span className="account-label"><b>Offline storage</b><small>Downloads and storage limits</small></span>
                        <ChevronRight size={18}/>
                    </button>
                    <button className="account-row" role="switch" aria-checked={!user.hidePresence}
                        aria-label="Show online status" disabled={busy} onClick={togglePresence}>
                        <span className="account-symbol lilac"><Eye size={19}/></span>
                        <span className="account-label"><b>Show online status</b>
                            <small>{user.hidePresence ? 'Hidden from everyone' : 'Visible to accepted chats'}</small>
                        </span>
                        <span className="account-toggle"/>
                    </button>
                </section>
                <h3>Inbox</h3>
                <section className="account-card account-inbox">
                    {inboxTools.map(([key, label, Icon]) => (
                        <button key={key} className="account-row" onClick={() => onInboxAction(key)}>
                            <span className="account-symbol"><Icon size={18}/></span>
                            <span className="account-label"><b>{label}</b></span>
                            <ChevronRight size={17}/>
                        </button>
                    ))}
                </section>
                <Appearance selected={pendingTheme || currentTheme} choose={choose} busy={busy}
                    timeFormat={user.preferences?.timeFormat} setTimeFormat={setTimeFormat}/>
                <button className="account-exit" onClick={()=>setLogout(true)}><LogOut size={17}/>Sign out</button>
                <nav aria-label="Help and legal" className="account-public-links">
                    <a href="/help" target="_blank" rel="noopener noreferrer">Help center</a>
                    <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
                    <a href="/terms" target="_blank" rel="noopener noreferrer">Terms</a>
                </nav>
                <footer>{user.email}{user.createdAt && <small>Member since {new Date(user.createdAt).toLocaleDateString([], {
                    day:'numeric', month:'long', year:'numeric',
                })}</small>}</footer>
            </>}
            {screen === 'edit' && <ProfileEditor user={user} save={save} busy={busy} cancel={back}/>}
            {screen === 'offline' && <OfflineStorage/>}
            {screen === 'devices' && <Devices sessions={sessions} revoke={revoke} busy={busy} retry={()=>loadDevices()}/>}
        </div>
        <SignOutDialog open={logout} onClose={()=>setLogout(false)}/>
        {file && <ProfilePhotoEditor source={file} onCancel={()=>setFile(null)} onSave={upload}/>}
    </dialog>;
}
