// client/src/components/call/IncomingCall.jsx
// Premium glass incoming call overlay with default looping ringtone

import { useEffect, useState } from 'react';
import { BellOff, BellRing, Phone, PhoneOff, ShieldCheck, Users, Video, Volume2 } from 'lucide-react';
import useCallStore from '../../store/useCallStore';
import useWebRTC from '../../hooks/useWebRTC';
import { resumeRingtone, setRingtoneMuted, startRingtone, stopRingtone } from '../../utils/audio';
import AvatarFallback from '../ui/AvatarFallback';
import './calling.css';

export default function IncomingCall() {
    const { answering, isReceivingCall, callerInfo, callType, callMode, chatName, chatAvatar } = useCallStore();
    const { answerCall, rejectCall } = useWebRTC();
    const [soundBlocked, setSoundBlocked] = useState(false);
    const [muted, setMuted] = useState(false);

    useEffect(() => {
        if (!isReceivingCall || callMode !== 'group') return;
        const timer = setTimeout(rejectCall, 45000);
        return () => clearTimeout(timer);
    }, [isReceivingCall, callMode, rejectCall]);

    useEffect(() => {
        if (!isReceivingCall || answering) {
            stopRingtone();
            setSoundBlocked(false);
            setMuted(false);
            return undefined;
        }
        startRingtone({
            onBlocked: blocked => setSoundBlocked(blocked),
            onPlaying: () => setSoundBlocked(false),
        });
        return () => stopRingtone();
    }, [isReceivingCall, answering]);

    if (!isReceivingCall) return null;

    const toggleMute = () => {
        const next = !muted;
        setMuted(next);
        setRingtoneMuted(next);
        if (!next) setSoundBlocked(false);
    };

    const title = callMode === 'group' ? (chatName || 'Group call') : (callerInfo?.name || 'Unknown');
    const subtitle = callMode === 'group'
        ? `${callerInfo?.name || 'Someone'} started a ${callType === 'audio' ? 'group audio' : 'group video'} call`
        : `Incoming ${callType === 'video' ? 'video' : 'audio'} call`;
    const avatar = callMode === 'group' ? chatAvatar : callerInfo?.avatar;
    const isVideo = callType === 'video';

    return (
        <section className="ic-screen" role="dialog" aria-modal="true" aria-label="Incoming call">
            <header className="ic-top">
                <span className="ic-pill">
                    {isVideo ? <Video size={13} /> : <Phone size={13} />}
                    {isVideo ? 'Video call' : 'Audio call'}
                </span>
                {soundBlocked && !muted && !answering && (
                    <button type="button" onClick={resumeRingtone} className="ic-sound-btn">
                        <Volume2 size={14} /> Tap for ringtone
                    </button>
                )}
            </header>

            <div className="ic-hero">
                <div className="ic-portrait-wrap">
                    <span className="ic-ring" aria-hidden="true" />
                    <span className="ic-ring ic-ring--delay" aria-hidden="true" />
                    <div className="ic-portrait">
                        {avatar ? (
                            <img src={avatar} alt={title} />
                        ) : (
                            <AvatarFallback
                                name={title}
                                className="text-4xl"
                                variant={callMode === 'group' ? 'group' : 'person'}
                                icon={callMode === 'group' ? <Users className="w-12 h-12" /> : null}
                            />
                        )}
                    </div>
                </div>

                <h2 className="ic-name">{title}</h2>
                <p className="ic-sub">{answering ? 'Connecting…' : subtitle}</p>
                <span className="ic-secure"><ShieldCheck size={14} />End-to-end encrypted</span>
            </div>

            <footer className="ic-dock-wrap">
                <div className="ic-dock">
                    <div className="ic-action">
                        <button
                            type="button"
                            aria-label={callMode === 'group' ? 'Ignore' : 'Decline'}
                            onClick={rejectCall}
                            className="ic-btn ic-btn--decline"
                        >
                            <PhoneOff size={26} />
                        </button>
                        <span>{callMode === 'group' ? 'Ignore' : 'Decline'}</span>
                    </div>

                    <div className="ic-action">
                        <button
                            type="button"
                            aria-label={muted ? 'Unmute ringtone' : 'Silence ringtone'}
                            aria-pressed={muted}
                            onClick={toggleMute}
                            className="ic-btn ic-btn--mute"
                        >
                            {muted ? <BellOff size={21} /> : <BellRing size={21} />}
                        </button>
                        <span>{muted ? 'Silenced' : 'Ringtone'}</span>
                    </div>

                    <div className="ic-action">
                        <button
                            type="button"
                            aria-label={callMode === 'group' ? 'Join' : 'Accept'}
                            disabled={answering}
                            onClick={answerCall}
                            className="ic-btn ic-btn--accept"
                        >
                            {answering ? (
                                <span className="ic-spinner" aria-hidden="true" />
                            ) : isVideo ? (
                                <Video size={26} />
                            ) : (
                                <Phone size={26} />
                            )}
                        </button>
                        <span>{answering ? 'Joining…' : callMode === 'group' ? 'Join' : 'Accept'}</span>
                    </div>
                </div>
            </footer>
        </section>
    );
}
