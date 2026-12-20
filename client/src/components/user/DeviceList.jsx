import { Clock3, LogOut, MapPin, ShieldCheck } from 'lucide-react';
import useClock from '../../hooks/useClock';
import DeviceIcon, { classifyDevice, formatBrowser, formatDeviceMeta } from './DeviceIcon';
import './devices.css';

function DeviceCard({ session, onSignOut, busy }) {
    const clock = useClock('short');
    const { kind, platform } = classifyDevice(session);
    const title = formatBrowser(session.browser);
    const meta = formatDeviceMeta(session);
    const location = session.location || 'Location unavailable';
    const ip = session.ip || 'IP unavailable';
    const isUnknownLoc = location === 'Location unavailable';

    return (
        <article className="dv-card" data-current={session.isCurrent || undefined} data-kind={kind}>
            <div className="dv-icon-tile" data-kind={kind}>
                <DeviceIcon session={session} size={34} />
            </div>

            <div className="dv-body">
                <div className="dv-title-row">
                    <h4 className="dv-title">{title}</h4>
                    <span className="dv-platform" data-kind={kind}>{platform}</span>
                    {session.isCurrent && (
                        <span className="dv-current-pill">
                            <i aria-hidden="true" />
                            This device
                        </span>
                    )}
                </div>

                <p className="dv-meta">{meta}</p>

                <div className="dv-details">
                    <span className="dv-chip dv-location" data-muted={isUnknownLoc || undefined}>
                        <MapPin size={12} />
                        <span>{location}</span>
                    </span>
                    <span className="dv-chip dv-ip" title="IP address">
                        {ip}
                    </span>
                </div>

                <p className="dv-activity" data-active={session.isCurrent || undefined}>
                    {session.isCurrent ? (
                        <>
                            <span className="dv-live-dot" aria-hidden="true" />
                            Active now
                        </>
                    ) : (
                        <>
                            <Clock3 size={12} />
                            Last active {clock(session.lastActive)}
                        </>
                    )}
                </p>
            </div>

            {!session.isCurrent && onSignOut && (
                <button
                    type="button"
                    className="dv-revoke"
                    aria-label={'Sign out ' + title}
                    title="Sign out this device"
                    disabled={busy}
                    onClick={() => onSignOut(session._id)}
                >
                    <LogOut size={16} />
                </button>
            )}
        </article>
    );
}

export const MAX_DEVICES = 5;

export default function DeviceList({ sessions, onSignOut, onSignOutAll, busy, retry, showSummary = true }) {
    if (!sessions) {
        return <button type="button" className="account-cancel" onClick={retry}>Reload devices</button>;
    }

    const sorted = [...sessions].sort((a, b) => {
        if (!!a.isCurrent !== !!b.isCurrent) return a.isCurrent ? -1 : 1;
        return new Date(b.lastActive || b.createdAt || 0) - new Date(a.lastActive || a.createdAt || 0);
    });
    const current = sorted.find(s => s.isCurrent);
    const others = sorted.filter(s => !s.isCurrent);

    return (
        <div className="dv-wrap">
            {showSummary && (
                <div className="dv-summary">
                    <span className="dv-summary-icon"><ShieldCheck size={17} /></span>
                    <div>
                        <strong>{sorted.length} of {MAX_DEVICES} active devices</strong>
                        <p>Up to {MAX_DEVICES} devices can stay signed in. Signing in on a new one signs out the oldest inactive device. Locations are approximate from IP.</p>
                    </div>
                </div>
            )}

            {current && (
                <section className="dv-section" aria-label="This device">
                    <h3 className="dv-heading">This device</h3>
                    <DeviceCard session={current} busy={busy} />
                </section>
            )}

            <section className="dv-section" aria-label="Other devices">
                <div className="dv-heading-row">
                    <h3 className="dv-heading">Other devices</h3>
                    {others.length > 0 && <span className="dv-count">{others.length}</span>}
                </div>

                {others.length > 0 ? (
                    <>
                        <div className="dv-stack">
                            {others.map(session => (
                                <DeviceCard key={session._id} session={session} onSignOut={onSignOut} busy={busy} />
                            ))}
                        </div>
                        {onSignOutAll && (
                            <button
                                type="button"
                                className="dv-signout-all"
                                disabled={busy}
                                onClick={onSignOutAll}
                            >
                                <LogOut size={16} />
                                Sign out all other devices
                            </button>
                        )}
                    </>
                ) : (
                    <p className="dv-empty">You’re only signed in on this device.</p>
                )}
            </section>
        </div>
    );
}
