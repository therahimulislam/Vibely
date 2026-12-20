const slot = (uid, id) => 'vibely:verified:' + uid + ':' + id;

export function verifiedKeys(uid, id) {
    const saved = localStorage.getItem(slot(uid, id));
    if (!saved) return [];
    // Older installations stored one fingerprint per contact.
    return saved.split(',');
}

export function memberKeys(member) {
    return [...new Set([member.keyId, ...(member.deviceKeys || []).map(k => k.keyId)])];
}

export function isVerified(uid, member) {
    const saved = verifiedKeys(uid, member.id);
    return memberKeys(member).every(key => saved.includes(key));
}

export function rememberVerified(uid, member, reading) {
    // A single signed letter identifies only its signing device. Never replace
    // other device pins with that one fingerprint.
    const keys = reading ? [...verifiedKeys(uid, member.id), member.keyId] : memberKeys(member);
    localStorage.setItem(slot(uid, member.id), [...new Set(keys)].join(','));
}

export function checkPin(uid, member) {
    const saved = verifiedKeys(uid, member.id);
    if (saved.length && !memberKeys(member).every(key => saved.includes(key))) {
        throw Object.assign(new Error('Verify ' + (member.name || 'your contact') + '’s new encryption key before continuing.'),
            { code: 'KEY_REVIEW_REQUIRED' });
    }
}
