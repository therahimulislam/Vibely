const {isIP} = require('node:net');
const geo = require('geoip-lite');
const regions = new Intl.DisplayNames(['en'], {type:'region'});

// Only use Express's resolved client IP. Never forward session data to a lookup provider.
function deviceLocation(raw, lookup = geo.lookup) {
    const input = String(raw || '').trim();
    const address = input.replace(/^::ffff:(?=\d+\.)/i, '');
    const family = isIP(address);
    if (!family) return {ip:'', location:'Location unavailable'};
    const ip = family === 6 ? new URL('http://['+address+']/').hostname.slice(1,-1) : address;
    if (ip === '::1' || ip.startsWith('127.')) return {ip, location:'Local device'};
    if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i.test(ip)) {
        return {ip, location:'Private network'};
    }
    try {
        const info = lookup(ip);
        if (info?.country) {
            const country = regions.of(info.country);
            const parts = [...new Set([info.city, info.region, country].filter(Boolean))];
            return {ip, location:parts.join(', ')};
        }
    } catch { /* A missing database must never prevent sign-in. */ }
    return {ip, location:'Location unavailable'};
}
module.exports = deviceLocation;
