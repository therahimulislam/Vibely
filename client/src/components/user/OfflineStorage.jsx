import { useEffect, useState } from 'react';
import { HardDrive, ShieldCheck, Trash2 } from 'lucide-react';
import { changeOfflineSettings, offlineSettings, removeLocal, storageUsed } from '../../utils/offlineStore';
import { cancelPrefetch } from '../../utils/offlineHistory';

const MiB = 1024 * 1024;
function format(bytes) {
    if (!bytes) return '0 MB';
    if (bytes < MiB) return Math.ceil(bytes / 1024) + ' KB';
    return (bytes / MiB).toFixed(1) + ' MB';
}

export default function OfflineStorage() {
    const [prefs, setPrefs] = useState(offlineSettings);
    const [used, setUsed] = useState();
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    useEffect(() => { storageUsed().then(setUsed); }, []);
    const update = async changes => {
        setBusy(true);
        setNotice('');
        if (changes.prefetch === false) cancelPrefetch();
        const total = await changeOfflineSettings(changes);
        setPrefs(offlineSettings());
        setUsed(total);
        setBusy(false);
    };
    const clear = async () => {
        setBusy(true);
        cancelPrefetch();
        const total = await removeLocal();
        setUsed(total);
        setNotice(total == null ? 'Could not clear local copies.' : 'Offline copies cleared. Your chats are unchanged.');
        setConfirm(false);
        setBusy(false);
    };
    if (used === null) return <p className="account-note">Offline storage is unavailable in this browser.</p>;
    return <>
        <section className="account-card offline-usage">
            <div className="flex items-center gap-3">
                <span className="account-symbol"><HardDrive size={20}/></span>
                <span className="account-label">
                    <b>{used === undefined ? 'Checking storage…' : format(used) + ' of ' + prefs.limit + ' MB'}</b>
                    <small>Saved on this device</small>
                </span>
            </div>
            <progress aria-label="Offline storage used" value={used || 0} max={prefs.limit * MiB}/>
            <p className="account-note">Older downloads are removed first. Your messages and files stay in the chat.</p>
        </section>
        <h3>Downloads</h3>
        <section className="account-card">
            <label className="account-row">
                <span className="account-label"><b>Large attachments</b><small>Automatic respects Data Saver when available.</small></span>
                <select disabled={busy} aria-label="Large attachments" value={prefs.download} onChange={e => update({ download:e.target.value })}>
                    <option value="auto">Automatic</option>
                    <option value="always">Always</option>
                    <option value="tap">Tap to download</option>
                </select>
            </label>
            <button className="account-row" role="switch" aria-checked={prefs.prefetch} disabled={busy}
                onClick={() => update({ prefetch:!prefs.prefetch })}>
                <span className="account-label"><b>Prepare frequent chats</b>
                    <small>Load recent messages in the background. Pauses on slow connections and Data Saver.</small></span>
                <span className="account-toggle"/>
            </button>
        </section>
        <h3>Storage limits</h3>
        <section className="account-card">
            <label className="account-row">
                <span className="account-label"><b>Maximum size</b></span>
                <select disabled={busy} value={prefs.limit} onChange={e => update({ limit:Number(e.target.value) })}>
                    {[64, 128, 256, 512, 1024].map(value => <option value={value} key={value}>{value} MB</option>)}
                </select>
            </label>
            <label className="account-row">
                <span className="account-label"><b>Keep copies for</b></span>
                <select disabled={busy} value={prefs.days} onChange={e => update({ days:Number(e.target.value) })}>
                    {[1, 7, 14, 30].map(value => <option key={value} value={value}>{value} {value === 1 ? 'day' : 'days'}</option>)}
                </select>
            </label>
        </section>
        <p className="account-note flex gap-2 mt-4"><ShieldCheck className="shrink-0" size={17}/>
            Copies are encrypted and cleared on sign-out. View-once and disappearing messages are excluded.</p>
        {confirm ? <section className="account-card offline-usage mt-4">
            <b>Remove offline copies?</b>
            <p className="account-note my-2">You’ll need a connection to download them again.</p>
            <div className="flex gap-2">
                <button disabled={busy} className="account-cancel" onClick={() => setConfirm(false)}>Cancel</button>
                <button disabled={busy} className="account-cancel" style={{ color:'var(--danger)' }} onClick={clear}>Clear copies</button>
            </div>
        </section> : <button className="account-exit" disabled={busy || !used} onClick={() => setConfirm(true)}>
            <Trash2 size={17}/>Clear offline copies
        </button>}
        {notice && <p className="account-note mt-3" role="status">{notice}</p>}
    </>;
}
