export function formatDuration(time) {
    const seconds = Number.isFinite(time) ? Math.max(0, Math.floor(time)) : 0;
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function fileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    return bytes < 1024 ** 2 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1024 ** 2).toFixed(1) + ' MB';
}

// Reduce microphone samples into equal time buckets for the message waveform.
export function waveform(samples, count = 48) {
    if (!samples.length) return [];
    return Array.from({ length: count }, (_, i) => {
        const start = Math.floor(i * samples.length / count);
        const end = Math.max(start + 1, Math.floor((i + 1) * samples.length / count));
        let peak = 0;
        for (let j = start; j < end; j++) peak = Math.max(peak, samples[j]);
        return Math.min(100, Math.round(peak));
    });
}

export function mentionAt(text, caret) {
    const match = text.slice(0, caret).match(/(?:^|\s)@([\p{L}\p{N}_.-]*)$/u);
    if (!match) return null;
    const tail = text.slice(caret).match(/^[\p{L}\p{N}_.-]*/u)[0];
    return { start: caret - match[1].length - 1, end: caret + tail.length, query: match[1].toLowerCase() };
}

export function dateBoundary(value, end = false) {
    if (!value) return '';
    const date = new Date(value + 'T00:00:00');
    if (end) date.setHours(23, 59, 59, 999);
    return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

export function splitMatch(text, query) {
    const index = text.toLowerCase().indexOf(query.toLowerCase());
    if (index < 0 || !query) return [text, '', ''];
    const start = index > 54 ? Math.max(index - 32, text.lastIndexOf(' ', index - 24) + 1) : 0;
    return [(start ? '…' : '') + text.slice(start, index),
        text.slice(index, index + query.length), text.slice(index + query.length)];
}
