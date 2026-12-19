// client/src/components/call/IncomingCall.jsx
// Incoming call controls with default looping ringtone

import { useEffect, useState } from 'react';
import { BellOff, BellRing, Phone, PhoneOff, Video, Users, ShieldCheck, Volume2 } from 'lucide-react';
import useCallStore from '../../store/useCallStore';
import useWebRTC from '../../hooks/useWebRTC';
import { resumeRingtone, setRingtoneMuted, startRingtone, stopRingtone } from '../../utils/audio';
import AvatarFallback from '../ui/AvatarFallback';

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
        <div className="fixed inset-0 z-50 overflow-y-auto text-center flex flex-col items-center justify-between animate-fade-in"
            style={{ background: 'linear-gradient(180deg, #123d34 0%, #102f2c 40%, #091f1c 100%)' }}>

            {/* Call background */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-[420px] h-[420px] rounded-full blur-[120px] opacity-25"
                    style={{ background: 'radial-gradient(circle, #20a980, transparent)' }} />
                <div className="absolute bottom-0 left-1/4 w-[320px] h-[320px] rounded-full blur-[110px] opacity-15"
                    style={{ background: 'radial-gradient(circle, #e8b55a, transparent)' }} />
            </div>

            {/* Top status */}
            <div className="relative z-10 pt-16 text-center px-6 flex flex-col items-center gap-3">
                <p className="text-sm text-white/45 mb-1 tracking-wider uppercase font-medium">
                    {isVideo ? 'Video' : 'Audio'} call
                </p>
                {soundBlocked && !muted && !answering && (
                    <button
                        type="button"
                        onClick={resumeRingtone}
                        className="inline-flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 text-white px-4 py-1.5 text-xs font-medium backdrop-blur-sm transition-colors"
                    >
                        <Volume2 size={14} /> Tap for ringtone
                    </button>
                )}
            </div>

            {/* Center caller info */}
            <div className="relative z-10 flex flex-col items-center px-6">
                {/* Concentric pulse rings */}
                <div className="relative mb-8">
                    <div className="absolute inset-0 rounded-full animate-ping"
                        style={{ background: 'rgba(28,181,139,0.12)', transform: 'scale(1.6)', animationDuration: '2s' }} />
                    <div className="absolute inset-0 rounded-full animate-ping"
                        style={{ background: 'rgba(28,181,139,0.08)', transform: 'scale(2.1)', animationDuration: '2s', animationDelay: '0.5s' }} />

                    <div className="relative w-32 h-32 rounded-full overflow-hidden ring-4"
                        style={{ boxShadow: '0 0 0 4px rgba(28,181,139,0.35), 0 20px 60px rgba(0,0,0,0.5)' }}>
                        {avatar ? (
                            <img src={avatar} alt={title} className="w-full h-full object-cover" />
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

                <h2 className="text-3xl font-bold text-white mb-2 tracking-tight">{title}</h2>
                <p className="text-white/75 text-sm mb-3">{answering ? 'Connecting…' : subtitle}</p>
                <span className="inline-flex items-center gap-2 text-xs text-emerald-200"><ShieldCheck size={15}/>End-to-end encrypted</span>

            </div>

            {/* Bottom controls */}
            <div className="relative z-10 pb-16 px-10 w-full">
                <div className="flex items-center justify-center gap-12 sm:gap-16">
                    {/* Decline */}
                    <div className="flex flex-col items-center gap-3">
                        <button
                            aria-label={callMode === 'group' ? 'Ignore' : 'Decline'}
                            onClick={rejectCall}
                            className="w-16 h-16 rounded-full flex items-center justify-center transition-all active:scale-95"
                            style={{
                                background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                                boxShadow: '0 8px 28px rgba(239,68,68,0.5)',
                            }}
                        >
                            <PhoneOff className="w-7 h-7 text-white" />
                        </button>
                        <span className="text-white/60 text-xs font-medium">
                            {callMode === 'group' ? 'Ignore' : 'Decline'}
                        </span>
                    </div>

                    {/* Silence ringtone */}
                    <div className="flex flex-col items-center gap-3">
                        <button
                            type="button"
                            aria-label={muted ? 'Unmute ringtone' : 'Silence ringtone'}
                            aria-pressed={muted}
                            onClick={toggleMute}
                            className="w-12 h-12 rounded-full flex items-center justify-center bg-white/15 hover:bg-white/25 text-white transition-all active:scale-95"
                        >
                            {muted ? <BellOff className="w-5 h-5" /> : <BellRing className="w-5 h-5" />}
                        </button>
                        <span className="text-white/60 text-xs font-medium">
                            {muted ? 'Silenced' : 'Ringtone'}
                        </span>
                    </div>

                    {/* Accept */}
                    <div className="flex flex-col items-center gap-3">
                        <button
                            aria-label={callMode === 'group' ? 'Join' : 'Accept'}
                            disabled={answering} onClick={answerCall}
                            className="w-16 h-16 rounded-full flex items-center justify-center transition-all active:scale-95"
                            style={{
                                background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                                boxShadow: '0 8px 28px rgba(34,197,94,0.5)',
                                animation: 'callPulse 1.8s ease-in-out infinite',
                            }}
                        >
                            {isVideo ? <Video className="w-7 h-7 text-white" /> : <Phone className="w-7 h-7 text-white" />}
                        </button>
                        <span className="text-white/60 text-xs font-medium">
                            {callMode === 'group' ? 'Join' : 'Accept'}
                        </span>
                    </div>
                </div>
            </div>

            <style>{`
                @keyframes callPulse {
                    0%, 100% { box-shadow: 0 8px 28px rgba(34,197,94,0.5); }
                    50% { box-shadow: 0 8px 40px rgba(34,197,94,0.75), 0 0 0 8px rgba(34,197,94,0.15); }
                }
            `}</style>
        </div>
    );
}
