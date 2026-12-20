import { useId } from 'react';

const stripTrailingZeros = text => String(text || '').trim().replace(/(\d+)(?:\.0+)+(?=\b|$)/g, '$1');

export function formatBrowser(browser) {
    const clean = stripTrailingZeros(browser);
    return clean || 'Unknown browser';
}

export function formatOs(os) {
    const clean = stripTrailingZeros(os);
    return clean || 'Unknown OS';
}

export function classifyDevice(session = {}) {
    const os = String(session.os || '');
    const device = String(session.device || '');
    const browser = String(session.browser || '');
    const text = `${os} ${device} ${browser}`.toLowerCase();

    if (/ipad|ipados|tablet|tab\b/.test(text)) {
        return { kind: 'tablet', platform: /ipad/.test(text) ? 'iPadOS' : /android/.test(text) ? 'Android' : 'Tablet' };
    }
    if (/iphone|\bios\b/.test(text)) {
        return { kind: 'ios', platform: 'iOS' };
    }
    if (/android|sm-[a-z0-9]|pixel\b/.test(text)) {
        return { kind: 'android', platform: 'Android' };
    }
    if (/mac\s*os|macintosh|darwin|macbook/.test(text)) {
        return { kind: 'laptop', platform: 'macOS' };
    }
    if (/chrome\s*os|\bcros\b|chromebook/.test(text)) {
        return { kind: 'laptop', platform: 'ChromeOS' };
    }
    if (/mobile|phone/.test(text)) {
        return { kind: 'android', platform: 'Mobile' };
    }
    if (/windows/.test(text)) {
        return { kind: 'desktop', platform: 'Windows' };
    }
    if (/linux|ubuntu|fedora|debian|arch/.test(text)) {
        return { kind: 'desktop', platform: 'Linux' };
    }
    return { kind: 'laptop', platform: 'Desktop' };
}

export function formatDeviceMeta(session = {}) {
    const { kind, platform } = classifyDevice(session);
    const osText = formatOs(session.os);
    const rawModel = String(session.device || '').trim();
    const isStaleDesktop = /^desktop$/i.test(rawModel) && ['ios', 'android', 'tablet'].includes(kind);
    const fallbackModel = kind === 'ios' ? 'iPhone'
        : kind === 'tablet' ? (platform === 'iPadOS' ? 'iPad' : 'Tablet')
        : kind === 'android' ? 'Phone'
        : 'Desktop';
    const model = !rawModel || isStaleDesktop ? fallbackModel : rawModel;
    if (osText.toLowerCase().includes(model.toLowerCase())) return osText;
    return `${osText} · ${model}`;
}

export default function DeviceIcon({ session, size = 32 }) {
    const uid = useId().replace(/:/g, '');
    const { kind } = classifyDevice(session);
    const screenGrad = `dev-scr-${uid}`;
    const frameGrad = `dev-frm-${uid}`;

    if (kind === 'android') {
        return (
            <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id={frameGrad} x1="12" y1="4" x2="36" y2="44" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.92" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0.58" />
                    </linearGradient>
                    <linearGradient id={screenGrad} x1="15" y1="7" x2="34" y2="40" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#34d399" stopOpacity="0.48" />
                        <stop offset="55%" stopColor="#0f766e" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#042f2e" stopOpacity="0.55" />
                    </linearGradient>
                </defs>
                {/* Side hardware buttons */}
                <rect x="35.6" y="14" width="1.8" height="5.5" rx="0.9" fill="currentColor" fillOpacity="0.55" />
                <rect x="35.6" y="21.5" width="1.8" height="8" rx="0.9" fill="currentColor" fillOpacity="0.45" />
                {/* Body */}
                <rect x="12.5" y="4.5" width="23" height="39" rx="5.2" fill={`url(#${frameGrad})`} fillOpacity="0.16" stroke={`url(#${frameGrad})`} strokeWidth="1.9" />
                {/* Screen */}
                <rect x="15.2" y="7.5" width="17.6" height="33" rx="3.2" fill={`url(#${screenGrad})`} stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.9" />
                {/* Diagonal sheen */}
                <path d="M16 14.5L26 7.8H30L16 20V14.5Z" fill="#ffffff" fillOpacity="0.16" />
                {/* Punch-hole camera */}
                <circle cx="24" cy="10.4" r="1.15" fill="currentColor" fillOpacity="0.72" />
                {/* Minimal Android visor emblem */}
                <path d="M21 21.8L19.8 20" stroke="#6ee7b7" strokeWidth="1.2" strokeLinecap="round" />
                <path d="M27 21.8L28.2 20" stroke="#6ee7b7" strokeWidth="1.2" strokeLinecap="round" />
                <path d="M19.5 25.8C19.5 23.15 21.51 21 24 21C26.49 21 28.5 23.15 28.5 25.8H19.5Z" fill="#6ee7b7" fillOpacity="0.92" />
                <circle cx="22.1" cy="24" r="0.8" fill="#062c25" />
                <circle cx="25.9" cy="24" r="0.8" fill="#062c25" />
                {/* Gesture bar */}
                <rect x="20" y="37.2" width="8" height="1.4" rx="0.7" fill="currentColor" fillOpacity="0.65" />
            </svg>
        );
    }

    if (kind === 'ios') {
        return (
            <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id={frameGrad} x1="12" y1="4" x2="36" y2="44" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0.6" />
                    </linearGradient>
                    <linearGradient id={screenGrad} x1="15" y1="7" x2="34" y2="41" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.42" />
                        <stop offset="50%" stopColor="#14b8a6" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#1e1b4b" stopOpacity="0.45" />
                    </linearGradient>
                </defs>
                {/* Side buttons */}
                <rect x="10.7" y="13" width="1.7" height="4.2" rx="0.85" fill="currentColor" fillOpacity="0.5" />
                <rect x="10.7" y="18.8" width="1.7" height="5.8" rx="0.85" fill="currentColor" fillOpacity="0.5" />
                <rect x="35.6" y="16.5" width="1.7" height="7.5" rx="0.85" fill="currentColor" fillOpacity="0.5" />
                {/* Titanium body */}
                <rect x="12.5" y="4.5" width="23" height="39" rx="6.2" fill={`url(#${frameGrad})`} fillOpacity="0.16" stroke={`url(#${frameGrad})`} strokeWidth="1.9" />
                {/* Display */}
                <rect x="15" y="7" width="18" height="34" rx="4.2" fill={`url(#${screenGrad})`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.9" />
                {/* Subtle glass highlight */}
                <path d="M15.8 14L25.5 7.4H30L15.8 19.8V14Z" fill="#ffffff" fillOpacity="0.18" />
                {/* Dynamic Island */}
                <rect x="20" y="9" width="8" height="2.6" rx="1.3" fill="currentColor" fillOpacity="0.88" />
                {/* Minimal UI bars */}
                <rect x="18.5" y="19" width="11" height="2.4" rx="1.2" fill="#ffffff" fillOpacity="0.5" />
                <rect x="20.5" y="23.2" width="7" height="2" rx="1" fill="#ffffff" fillOpacity="0.28" />
                {/* Home indicator */}
                <rect x="19.5" y="37.6" width="9" height="1.5" rx="0.75" fill="currentColor" fillOpacity="0.72" />
            </svg>
        );
    }

    if (kind === 'tablet') {
        return (
            <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id={frameGrad} x1="6" y1="8" x2="42" y2="40" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.92" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0.58" />
                    </linearGradient>
                    <linearGradient id={screenGrad} x1="9" y1="11" x2="39" y2="37" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#34d399" stopOpacity="0.4" />
                        <stop offset="55%" stopColor="#0e7490" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#0f172a" stopOpacity="0.48" />
                    </linearGradient>
                </defs>
                <rect x="6" y="9" width="36" height="30" rx="4.5" fill={`url(#${frameGrad})`} fillOpacity="0.16" stroke={`url(#${frameGrad})`} strokeWidth="1.9" />
                <rect x="9.5" y="12.3" width="29" height="23.4" rx="2.4" fill={`url(#${screenGrad})`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.9" />
                <path d="M10.2 21L22.5 12.6H28L10.2 27.5V21Z" fill="#ffffff" fillOpacity="0.16" />
                <circle cx="24" cy="10.7" r="0.85" fill="currentColor" fillOpacity="0.7" />
                <rect x="19" y="33" width="10" height="1.35" rx="0.68" fill="currentColor" fillOpacity="0.65" />
            </svg>
        );
    }

    if (kind === 'desktop') {
        return (
            <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
                <defs>
                    <linearGradient id={frameGrad} x1="6" y1="7" x2="42" y2="38" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.92" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0.6" />
                    </linearGradient>
                    <linearGradient id={screenGrad} x1="8" y1="10" x2="40" y2="31" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#34d399" stopOpacity="0.44" />
                        <stop offset="55%" stopColor="#0f766e" stopOpacity="0.3" />
                        <stop offset="100%" stopColor="#0b1f22" stopOpacity="0.52" />
                    </linearGradient>
                </defs>
                {/* Display body */}
                <rect x="5.5" y="8" width="37" height="24.5" rx="3.4" fill={`url(#${frameGrad})`} fillOpacity="0.16" stroke={`url(#${frameGrad})`} strokeWidth="1.9" />
                {/* Screen */}
                <rect x="8.5" y="11" width="31" height="18.5" rx="1.8" fill={`url(#${screenGrad})`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.9" />
                <path d="M9 19L21 11.4H26.5L9 24.5V19Z" fill="#ffffff" fillOpacity="0.16" />
                <circle cx="24" cy="9.6" r="0.7" fill="currentColor" fillOpacity="0.65" />
                {/* Chin bar */}
                <rect x="20" y="30.6" width="8" height="0.9" rx="0.45" fill="currentColor" fillOpacity="0.4" />
                {/* Stand neck and base */}
                <path d="M21.2 32.5H26.8L27.8 39H20.2L21.2 32.5Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeOpacity="0.75" strokeWidth="1.4" strokeLinejoin="round" />
                <path d="M15.5 39.6H32.5" stroke="currentColor" strokeOpacity="0.88" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
        );
    }

    // Default: sleek MacBook / laptop SVG
    return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <defs>
                <linearGradient id={frameGrad} x1="7" y1="9" x2="41" y2="38" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0.6" />
                </linearGradient>
                <linearGradient id={screenGrad} x1="10" y1="12" x2="38" y2="32" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#34d399" stopOpacity="0.48" />
                    <stop offset="55%" stopColor="#0f766e" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#062c25" stopOpacity="0.55" />
                </linearGradient>
            </defs>
            {/* Display lid */}
            <path d="M8.5 13.5C8.5 11.57 10.07 10 12 10H36C37.93 10 39.5 11.57 39.5 13.5V31.5H8.5V13.5Z" fill={`url(#${frameGrad})`} fillOpacity="0.16" stroke={`url(#${frameGrad})`} strokeWidth="1.9" strokeLinejoin="round" />
            {/* Screen */}
            <rect x="11.2" y="12.7" width="25.6" height="16.2" rx="1.6" fill={`url(#${screenGrad})`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.9" />
            {/* Glass diagonal sheen */}
            <path d="M11.6 20L22.2 13.1H27.4L11.6 24.8V20Z" fill="#ffffff" fillOpacity="0.18" />
            {/* Camera notch */}
            <rect x="21.4" y="12.7" width="5.2" height="1.5" rx="0.7" fill="currentColor" fillOpacity="0.78" />
            {/* Base chassis */}
            <path d="M4.5 32.5C4.5 31.95 4.95 31.5 5.5 31.5H42.5C43.05 31.5 43.5 31.95 43.5 32.5V33.6C43.5 35.48 41.98 37 40.1 37H7.9C6.02 37 4.5 35.48 4.5 33.6V32.5Z" fill="currentColor" fillOpacity="0.22" stroke={`url(#${frameGrad})`} strokeWidth="1.8" strokeLinejoin="round" />
            {/* Thumb notch */}
            <path d="M20 31.6H28V32.7C28 33.36 27.46 33.9 26.8 33.9H21.2C20.54 33.9 20 33.36 20 32.7V31.6Z" fill="currentColor" fillOpacity="0.58" />
        </svg>
    );
}
