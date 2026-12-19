const { createHmac, randomBytes } = require('node:crypto');
const media = require('./mediaRoom');

function relayConfigured() {
    const urls = (process.env.TURN_URLS || '').split(',').map(value => value.trim()).filter(Boolean);
    const valid = urls.length && urls.length <= 8 && urls.every(url =>
        /^turns?:[\w.-]+(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/.test(url));
    return valid && process.env.TURN_SECRET?.length >= 32 ? urls : null;
}

function iceConfiguration(relayOnly = false) {
    if (media.configured() && media.managedTurn()) {
        return {managedTurn:true, directServer:true, groupServer:true, iceTransportPolicy:'relay', iceServers:[]};
    }
    const urls = relayConfigured();
    const required = relayOnly || process.env.TURN_RELAY_ONLY === '1';
    if (!urls && (required || process.env.TURN_URLS || process.env.TURN_SECRET)) {
        throw Object.assign(new Error('Private relay unavailable. Ask the server administrator to configure TURN.'), { statusCode: 503 });
    }
    const iceServers = [];
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    if (urls) {
        // coturn REST credentials. The opaque suffix keeps account identifiers out of relay logs.
        const username = expiresAt + ':' + randomBytes(16).toString('hex');
        const credential = createHmac('sha1', process.env.TURN_SECRET).update(username).digest('base64');
        iceServers.push({ urls, username, credential });
    }
    const stun = process.env.STUN_URL || (!urls && process.env.NODE_ENV === 'production' ? 'stun:stun.l.google.com:19302' : '');
    if (!required && /^stuns?:[\w.-]+(:\d{1,5})?$/.test(stun)) {
        iceServers.push({urls:stun});
    }
    return { iceServers, iceTransportPolicy: required ? 'relay' : 'all', expiresAt };
}
module.exports = { iceConfiguration, relayConfigured };
