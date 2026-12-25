import { verifiedKeys, memberKeys, isVerified, rememberVerified } from '../../utils/keyTrust';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Check, ChevronRight, Download, EyeOff, FileKey, Fingerprint, KeyRound, Lock,
    MessageCircle, Paperclip, Phone, Send, ShieldCheck, Shield, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import useAuthStore from '../../store/useAuthStore';
import useCallStore from '../../store/useCallStore';
import useChatStore from '../../store/useChatStore';
import usePrivacy, { keyStatus } from '../../store/usePrivacy';
import { openDeviceIdentity } from '../../utils/deviceIdentity';
import { keySlot, recipientIdentity, resumeEnrollment, seal, unlockIdentity, unseal, unpack, pack, wrap } from '../../utils/vault';
import { SyncHistory } from './HistoryLink';
import { setPush, supportsPush } from '../../utils/push';
import './security.css';

function download(name, bytes) {
    const url = URL.createObjectURL(new Blob([bytes], {type:'application/octet-stream'}));
    const link = document.createElement('a');
    link.download = name;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const format = key => key.match(/.{1,4}/g).join(' ').toUpperCase();
const description = err => err.response?.data?.error || (err.isAxiosError ? 'Check your connection and try again.' : err.message);

function Switch({ icon:Icon, title, note, checked, toggle, disabled }) {
    return <button className="safe-row" role="switch" aria-label={title} aria-checked={checked} disabled={disabled} onClick={toggle}>
        <Icon size={18}/><span><b>{title}</b><small>{note}</small></span><i/>
    </button>;
}

function Privacy({ settings, setSettings, run, busy, navigate, mode }) {
    const update = async field => {
        const path = field === 'hidePresence' ? '/users/privacy/presence' : '/security';
        const {data} = await api({method:field === 'hidePresence' ? 'put':'patch',url:path,data:{[field]:!settings[field]}});
        useAuthStore.getState().updateUser(data);
        setSettings(last=>({...last,...data}));
    };
    const supported = supportsPush();
    const {subscribed, pushKey, forcedRelay, relayAvailable} = settings;
    return <>
        <button className="safe-hero" onClick={()=>navigate('key')}>
            <span className="safe-emblem"><FileKey size={26} /></span>
            <span><b>Encryption & recovery</b>
                <small>{keyStatus(mode)}</small></span>
            <ChevronRight size={19}/>
        </button>
        <h3>Visibility</h3>
        <div className="safe-list">
            {[
                ['hidePresence', EyeOff, 'Hide online status', 'You also stop seeing who is online.'],
                ['hideTyping', MessageCircle, 'Hide typing', 'Keep your typing activity private.'],
                ['hidePreviews', Lock, 'Hide notification previews', 'Remove names and content from message alerts.'],
            ].map(([field,Icon,title,note])=><Switch key={field} icon={Icon} title={title} note={note}
                checked={!!settings[field]} disabled={busy} toggle={()=>run(()=>update(field))}/>)}
        </div>
        <h3>Calls & notifications</h3>
        <div className="safe-list">
            <Switch icon={Phone} title="Silence incoming calls" checked={settings.disableCalls} disabled={busy}
                note="Decline direct calls and skip group invites." toggle={()=>run(()=>update('disableCalls'))}/>
            <Switch icon={Shield} title="Relay calls only" checked={forcedRelay || settings.relayOnly}
                note={forcedRelay ? 'Required by this server.' : relayAvailable ? 'Keep your IP address private from peers on new calls.' : 'No relay configured on this server.'}
                disabled={busy || forcedRelay || (!relayAvailable && !settings.relayOnly)} toggle={()=>run(()=>update('relayOnly'))}/>
            <Switch icon={Bell} title="Background notifications" checked={subscribed}
                note={!pushKey ? 'Push service is not configured.' : !supported ? 'Unsupported in this browser.' :
                    'This device only. Push alerts never include names or message text.'}
                disabled={busy || (!subscribed && (!supported || !pushKey))} toggle={()=>run(async()=>{
                    await setPush(!subscribed,pushKey);
                    setSettings(last=>({...last,subscribed:!subscribed}));
                })}/>
        </div>
        <div className="safe-verified encryption-badge"><ShieldCheck aria-hidden="true" size={16}/>End-to-end encrypted</div>
    </>;
}

function KeyBackup({ identity, user, run, busy }) {
    const [exporting, setExporting] = useState(false);
    const [secret, setSecret] = useState('');
    const [confirm, setConfirm] = useState('');
    const save = bytes => download('Vibely-' + user.username + '.vibely', bytes);
    const backup = event => {
        event.preventDefault();
        run(async () => {
            if (secret !== confirm) throw Error('Passphrases must match.');
            const file = await wrap(identity.uid, secret, { privateKey: pack((identity.history || identity).key.write()) });
            if (usePrivacy.getState().identity !== identity) return;
            save(file);
            setSecret('');
            setConfirm('');
            setExporting(false);
        });
    };
    if (exporting) return <form onSubmit={backup} className="safe-form">
        <div className="safe-stamp"><FileKey size={29}/><b>Protect your backup</b>
            <small>You’ll need this passphrase and the file to restore your key on another device.</small></div>
        <label>Backup passphrase<input type="password" autoComplete="new-password" value={secret}
            required minLength={14} placeholder="At least 14 characters" onChange={e=>setSecret(e.target.value)}/></label>
        <label>Repeat passphrase<input type="password" autoComplete="new-password" required value={confirm}
            onChange={e=>setConfirm(e.target.value)}/></label>
        <button className="safe-primary" disabled={busy}><Download size={17}/> Download key backup</button>
        <button type="button" className="safe-secondary" disabled={busy} onClick={()=>{
            setSecret(''); setConfirm(''); setExporting(false);
        }}>Cancel</button>
    </form>;
    return <>
        <div className="safe-stamp"><ShieldCheck size={30}/>
            <b>{identity.automatic ? 'Key ready on this browser' : 'Key unlocked'}</b>
            <small>{identity.automatic ? 'Protected by this browser.' : 'This tab locks again in 10 minutes.'}</small>
        </div>
        <h3>Your fingerprint</h3>
        <code className="safe-fingerprint">{format(identity.keyId)}</code>
        <p>Compare every character with your contact in person or on another trusted channel.</p>
        {identity.automatic ?
            <button className="safe-primary" onClick={()=>setExporting(true)}><FileKey size={17}/> Back up key</button> :
            <button className="safe-primary" onClick={()=>save(localStorage.getItem(keySlot(user._id)))}><Download size={17}/> Download key backup</button>}
        <p className="safe-note">Back up before clearing browser data or switching devices. Keep the file separate from its passphrase. This file contains no messages.</p>
        {!identity.automatic && <button className="safe-secondary" onClick={()=>usePrivacy.getState().lock()}><Lock size={16}/> Lock now</button>}
    </>;
}

function KeyPanel({ settings, setSettings, run, busy, user, identity, mode, activeKeyId, forceRestore = false, onRestored }) {
    const [secret,setSecret] = useState('');
    const [file,setFile] = useState(null);
    const [restore,setRestore] = useState(false);
    const slot = keySlot(user._id);
    const local = localStorage.getItem(slot);
    const pending = !settings.keyId && !!local;
    const importing = !!settings.keyId && (forceRestore || restore || !local);
    const retry = () => usePrivacy.getState().prepare(user._id);
    useEffect(() => {
        if (mode !== 'ready' || identity || !activeKeyId) return;
        let active = true;
        run(async () => {
            try {
                const opened = await openDeviceIdentity(user._id, activeKeyId);
                if (active && useAuthStore.getState().user?._id === user._id) usePrivacy.getState().unlock(opened);
            } catch {
                if (active) usePrivacy.setState({mode:'restore'});
            }
        });
        return () => { active = false; };
    }, [forceRestore, mode, identity, activeKeyId, user._id, run]);

    if (identity && !restore) {
        if (identity.automatic && identity.keyId !== settings.keyId && !identity.history) {
            return <SyncHistory backup={()=>setRestore(true)}/>;
        }
        return <KeyBackup {...{identity, user, run, busy}}/>;
    }
    if (!restore && ['idle','loading','ready'].includes(mode)) return <div className="safe-stamp" role="status">
        <KeyRound size={29}/><b>Preparing your key…</b><small>Your private key stays on this device.</small></div>;
    if (!forceRestore && (mode === 'error' || (!settings.keyId && !local))) return <>
        <p>Automatic key setup couldn’t finish. Check your connection and allow browser storage, then try again.</p>
        <button className="safe-primary" onClick={retry}>Retry key setup</button>
    </>;
    const submit = e => {
        e.preventDefault();
        run(async () => {
            let wrapped = local, expected = settings.keyId;
            if (pending) {
                const publicKey = await resumeEnrollment(user._id,secret,local);
                if (useAuthStore.getState().user?._id !== user._id) return;
                const {data} = await api.post('/security/key',{publicKey},{timeout:15000});
                expected = data.keyId;
                setSettings(last=>({...last,keyId:expected}));
            } else if (importing) {
                if (!file || file.size > 32000) throw Error('Choose a Vibely key backup.');
                wrapped = await file.text();
            }
            const opened = await unlockIdentity(user._id, secret, wrapped, expected);
            if (useAuthStore.getState().user?._id !== user._id) return;
            if (importing) localStorage.setItem(slot,wrapped);
            usePrivacy.getState().unlock(opened);
            setRestore(false);
            setSecret('');
            if (importing) onRestored?.();
            if (!navigator.onLine) usePrivacy.getState().close();
        });
    };
    return <form onSubmit={submit} className="safe-form">
        <div className="safe-stamp"><KeyRound size={29}/><b>{pending?'Finish key setup':importing?'Restore your key':'Unlock this device'}</b></div>
        <p>{pending ? 'Use the same passphrase to finish setup.' :
            importing ? 'Your key is already set up on another device. Import its encrypted backup to unlock this browser with your passphrase.' :
            'Your private key stays encrypted on this device. Unlock it for ten minutes.'}</p>
        {importing && <label>Key backup<input type="file" accept=".vibely" required onChange={e=>setFile(e.target.files[0])}/></label>}
        <label>Key passphrase<input type="password" autoComplete="current-password" value={secret}
            required minLength={14} placeholder="At least 14 characters" onChange={e=>setSecret(e.target.value)}/></label>
        <button className="safe-primary" disabled={busy}><KeyRound size={16}/>{pending?'Finish key setup':importing?'Restore key':'Unlock key'}</button>
        {importing && !local && mode === 'restore' && (
            <button type="button" className="safe-secondary" disabled={busy} onClick={() => run(async () => {
                const result = await usePrivacy.getState().enrollDevice(user._id);
                if (result?.keyId) {
                    setSettings(last => ({
                        ...last,
                        deviceKeyIds: Array.from(new Set([...(last.deviceKeyIds || []), result.keyId])),
                    }));
                }
            })}>Continue on this device</button>
        )}
        {settings.keyId && local && <button type="button" className="safe-secondary" onClick={()=>setRestore(!restore)}>
            <Upload size={16}/>{restore?'Use saved key':'Restore from backup'}</button>}
    </form>;
}

function Verify({ members, identity, done, reading }) {
    const peers = members.filter(row=>row.id!==identity.uid);
    const [checked,setChecked] = useState([]);
    const devices = peers.flatMap(row => {
        const saved = verifiedKeys(identity.uid,row.id);
        return memberKeys(row).filter(key => !saved.includes(key)).map(key => ({row,key,changed:saved.length>0}));
    });
    const missing = members.filter(row=>!row.keyId);
    if (missing.length) return <div className="safe-stamp"><Lock size={28}/><b>Waiting for encryption keys</b>
        <p>{missing.map(person=>person.name).join(', ')}</p>
        <small>Your contacts get a key automatically when they sign in. Nothing has been sent.</small></div>;
    if (devices.some(({key})=>!/^[0-9a-f]{64}$/.test(key))) return <p role="alert">Invalid fingerprint. Refresh the conversation.</p>;
    return <>
        <p>Compare each fingerprint outside Vibely before trusting it. A mismatch can indicate an impersonation attempt.</p>
        {devices.map(({row,key,changed})=>{
            const id = row.id + ':' + key;
            return <label key={id} className="safe-peer">
            <b>{row.name} · @{row.username}</b>
            {changed && <strong>New or changed device key</strong>}
            <code className="safe-fingerprint">{format(key)}</code>
            <span><input type="checkbox" checked={checked.includes(id)} onChange={e=>setChecked(prev=>
                e.target.checked?[...prev,id]:prev.filter(value=>value!==id))}/> Fingerprint matches</span>
        </label>})}
        <button className="safe-primary" disabled={checked.length !== devices.length} onClick={()=>{
            for (const row of peers) rememberVerified(identity.uid,row,reading);
            done();
        }}><Check size={17}/> Trust verified keys</button>
    </>;
}

function Letter({view,identity,run,busy,close,onNeedBackup}) {
    const [data,setData] = useState(null);
    const [trusted,setTrusted] = useState(false);
    const [text,setText] = useState('');
    const [file,setFile] = useState(null);
    const [body,setBody] = useState(null);
    const reading = !!view.message;
    const lastAttempt = useRef(null);
    useEffect(()=>{
        const controller = new AbortController();
        run(async()=>{
            const path = reading ? '/security/letters/'+view.message._id : '/security/keys/'+view.chatId;
            const {data:response} = await api.get(path,{signal:controller.signal});
            if (controller.signal.aborted) return;
            if (reading && !recipientIdentity(identity, response.recipients)) {
                onNeedBackup?.();
                return;
            }
            const members = reading ? [response.author] : view.tab === 'verify'
                ? response.members.filter(row => row.id !== identity.uid && verifiedKeys(identity.uid,row.id).length && !isVerified(identity.uid,row))
                : response.members;
            setTrusted(members.every(row=>row.keyId && (row.id===identity.uid ?
                (row.keyId===identity.keyId || (row.deviceKeys||[]).some(k=>k.keyId===identity.keyId)) :
                isVerified(identity.uid,row))));
            setData({...response,members});
        });
        return ()=>controller.abort();
    },[view,identity,reading,run,onNeedBackup]);
    useEffect(()=>{
        if (reading && trusted && data) run(async()=>{
            try { setBody(await unseal(identity,data,view.message)); }
            catch { throw Error('Could not verify this message. Its contents will stay hidden.'); }
        });
    },[reading,trusted,data,identity,view,run]);
    const send = e=>{
        e.preventDefault();
        run(async()=>{
            const payload = lastAttempt.current || await seal(identity,view.chatId,data.members,text,file);
            lastAttempt.current = payload;
            if (usePrivacy.getState().identity !== identity || usePrivacy.getState().view !== view) return;
            const response = await api.post('/security/letters/'+view.chatId,payload,{timeout:180000});
            useChatStore.getState().addMessage(response.data.message);
            if (usePrivacy.getState().view===view) close();
            toast.success('Encrypted message sent');
        });
    };
    if (!data) return null;
    const finishReview = () => {
        close();
        view.onVerified?.();
    };
    if (!trusted) return <Verify members={data.members} identity={identity} reading={reading}
        done={view.tab==='verify' ? finishReview : ()=>setTrusted(true)}/>;
    if (view.tab==='verify') return <button className="safe-primary" onClick={finishReview}>Keys match · Return to chat</button>;
    if (reading) return body && <>
        <div className="safe-verified"><ShieldCheck size={17}/> Signature verified · {data.author.name}</div>
        <div className="safe-letter">{body.text}</div>
        {body.file && <button className="safe-secondary" onClick={()=>download(body.file.name,unpack(body.file.bytes))}>
            <Download size={17}/> {body.file.name}</button>}
        <p className="safe-note">Only open files from people you trust.</p>
    </>;
    return <form className="safe-form" onSubmit={send}>
        <div className="safe-verified"><ShieldCheck size={17}/> {data.members.map(row=>row.id===identity.uid?'You':row.name).join(', ')}</div>
        <label>Private message<textarea rows={5} maxLength={16000} autoFocus autoComplete="off" spellCheck={false} value={text}
            placeholder="Write an encrypted message…" onChange={e=>{setText(e.target.value);lastAttempt.current=null;}}/></label>
        <label className="safe-file"><Paperclip size={16}/>{file?.name || 'Attach a file · up to 25 MB'}
            <input type="file" aria-label="Encrypted attachment" onChange={e=>{setFile(e.target.files[0]);lastAttempt.current=null;}}/></label>
        <p className="safe-note">Vibely can see participants, size and timing. This composer never syncs a draft. Use this option to verify keys before sending.</p>
        <button disabled={busy || (!text.trim() && !file)} className="safe-primary"><Send size={17}/> Send encrypted</button>
        <button type="button" className="safe-secondary" onClick={()=>setTrusted(false)}><Fingerprint size={16}/> Review fingerprints</button>
    </form>;
}

export default function SecurityCenter({view}) {
    const user = useAuthStore(s=>s.user);
    const { identity, close, mode, keyId } = usePrivacy();
    const [settings,setSettings] = useState(null);
    const [tab,navigate] = useState(view.tab);
    const [busy,setBusy] = useState(true);
    const [error,setError] = useState('');
    const [needBackup,setNeedBackup] = useState(false);
    const dialog = useRef(null);
    const onNeedBackup = useCallback(()=>setNeedBackup(true),[]);
    const inCall = useCallStore(s=>s.isReceivingCall || s.isCalling || s.isInCall);
    const removed = useChatStore(s=> !!view.chatId && (s.activeChat?._id!==view.chatId ||
        !!view.message && !s.messages.some(m=>m._id===view.message._id && !m.isDeleted)));
    const run = useCallback(async fn=>{
        setBusy(true);setError('');
        try { await fn(); }
        catch(err) { if (err.code!=='ERR_CANCELED') setError(description(err)); }
        finally {setBusy(false);}
    },[]);
    useEffect(()=>{
        const node = dialog.current;
        node.showModal();
        const local = usePrivacy.getState();
        if (!navigator.onLine && local.mode === 'manual' && local.keyId && !local.identity) {
            setSettings({keyId:local.keyId});
            navigate('key');
            setBusy(false);
            return () => node.close();
        }
        run(async()=>{
            const {data} = await api.get('/security',{timeout:10000});
            setSettings({...data,hidePresence:!!useAuthStore.getState().user?.hidePresence});
        });
        return ()=>node.close();
    },[run,view]);
    useEffect(()=>{
        if (inCall || removed) close();
        const expires = Date.parse(view.message?.expiresAt);
        if (Number.isFinite(expires)) {
            const timer = setTimeout(close,Math.min(2147483647,Math.max(0,expires-Date.now())));
            return ()=>clearTimeout(timer);
        }
    },[inCall,removed,view,close]);
    const current = settings && {...settings, keyId:settings.keyId || keyId};
    const validKeyIds = [current?.keyId, ...(settings?.deviceKeyIds || [])].filter(Boolean);
    const unlocked = identity && identity.uid===user?._id && validKeyIds.includes(identity.keyId) ? identity:null;
    const activeKeyId = keyId && validKeyIds.includes(keyId) ? keyId : current?.keyId;
    const props = {settings:current,setSettings,run,busy,navigate,user,mode,identity:unlocked,activeKeyId};
    const title = tab==='history' || needBackup ? 'Link this device' : tab==='verify'?'Verify encryption keys':tab==='privacy'?'Privacy & recovery':tab==='key'?'Encryption key':'Encrypted message';
    return <dialog className="safe-dialog" ref={dialog} aria-label={title} onCancel={close} onClick={e=>{if(e.target===dialog.current)close();}}>
        <section>
            <header>
                {tab==='key' && <button className="icon-button" aria-label="Back to privacy" onClick={()=>{navigate('privacy');setError('');}}><ArrowLeft size={19}/></button>}
                <h2>{title}</h2><button className="icon-button" aria-label="Close privacy" onClick={close}><X size={19}/></button>
            </header>
            {error && <p role="alert" className="safe-alert">{error}</p>}
            {!settings && !busy && <button className="safe-secondary" onClick={()=>usePrivacy.getState().open({...view})}>Retry</button>}
            {busy && <div className="safe-progress" role="status" aria-label="Working"/>}
            {settings && (tab==='privacy' ? <Privacy {...props}/> : tab==='key' || tab==='history' || !unlocked || needBackup ?
                <KeyPanel {...props} forceRestore={needBackup && !localStorage.getItem(keySlot(user._id)) && identity?.automatic}
                    onRestored={()=>{ if (tab==='history') close(); else setNeedBackup(false); }}/> :
                <Letter view={view} identity={unlocked} run={run} busy={busy} close={close} onNeedBackup={onNeedBackup}/>)}
        </section>
    </dialog>;
}
