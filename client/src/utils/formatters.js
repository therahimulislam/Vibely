// client/src/utils/formatters.js
// Date and time formatting utilities

export const defaultClock = new Intl.DateTimeFormat(undefined, {hour:'numeric'}).resolvedOptions().hour12 ? '12' : '24';

const clockStyles = {
    time: {},
    short: {day:'numeric', month:'short'},
    schedule: {weekday:'short', day:'numeric', month:'short'},
    full: {day:'numeric', month:'short', year:'numeric', second:'2-digit'},
};
const clocks = new Map();

export function clockFormatter(mode = defaultClock, style = 'time', timeZone) {
    const key = [mode,style,timeZone].join('|');
    if (!clocks.has(key)) {
        const formatter = new Intl.DateTimeFormat(undefined, {
            ...clockStyles[style], hour: mode === '12' ? 'numeric' : '2-digit', minute:'2-digit',
            hourCycle: mode === '12' ? 'h12' : 'h23', timeZone,
        });
        if (clocks.size >= 64) clocks.clear();
        clocks.set(key, value => value == null ? '' : formatter.format(new Date(value)));
    }
    return clocks.get(key);
}

export const formatDate = (date) => {
    const now = new Date();
    const d = new Date(date);
    const diff = now - d;
    const days = Math.floor(diff / 86400000);

    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
};

export const formatLastSeen = (date) => {
    if (!date) return '';
    const now = new Date();
    const d = new Date(date);
    const diff = now - d;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);

    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    return formatDate(date);
};

export const formatMessagePreview = (text, maxLength = 40) => {
    if (!text) return 'Photo';
    return text.length > maxLength ? text.substring(0, maxLength) + '...' : text;
};
