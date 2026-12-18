export const contactEmail = 'general@vibely.com';
export const updated = '2026-12-18';
export const termsVersion = '1.0';
export const updatedLabel = new Intl.DateTimeFormat('en-GB', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
}).format(new Date(updated));

export function emailLink(subject) {
    return 'mailto:' + contactEmail + '?subject=' + encodeURIComponent('Vibely · ' + subject);
}
