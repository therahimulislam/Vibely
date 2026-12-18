export function wallTime(instant, timeZone) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(instant));
    const fields = Object.fromEntries(parts.map(({type, value}) => [type, value]));
    return fields.year + '-' + fields.month + '-' + fields.day + 'T' + fields.hour + ':' + fields.minute;
}

// Look up both offsets around a daylight saving transition, then round-trip.
// A skipped hour has no matches. During a fold the editor offers both instants.
export function instants(local, zone) {
    const utc = Date.parse(local + ':00Z');
    if (!Number.isFinite(utc)) return [];
    const offsets = [-86400000, 0, 86400000].map(delta => {
        const probe = utc + delta;
        return probe - Date.parse(wallTime(probe, zone) + ':00Z');
    });
    return Array.from(new Set(offsets)).map(offset => new Date(utc + offset).toISOString())
        .filter(instant => wallTime(instant, zone) === local).sort();
}

export const choices = { going: 'Going', maybe: 'Maybe', no: 'Can’t make it' };

// A person may have missed several edits. Compare against the details they
// answered, ignoring later punctuation corrections and unrelated plans.
export function previousDetails(plan, userId, events) {
    const answered = plan.responses[userId]?.version;
    if (!answered || answered === plan.version) return null;
    return events.find(event => event.id === plan.id && event.previous?.version === answered &&
        event.version > answered)?.previous || null;
}

export function attendance(plan, userId) {
    const groups = { going: [], maybe: [], no: [], pending: [] };
    for (const [id, answer] of Object.entries(plan.responses)) {
        groups[answer.version === plan.version ? answer.choice : 'pending'].push(id);
    }
    const prior = plan.responses[userId];
    return { groups, choice: prior?.version === plan.version ? prior.choice : null,
        reconfirm: !!prior && prior.version !== plan.version };
}
