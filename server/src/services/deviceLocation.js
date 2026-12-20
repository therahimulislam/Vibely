const { isIP } = require('node:net');
const geo = require('geoip-lite');
const regions = new Intl.DisplayNames(['en'], { type: 'region' });

const PRIVATE_IP_RE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i;

function normalizeIp(raw) {
    const input = String(raw || '').trim();
    const address = input.replace(/^::ffff:(?=\d+\.)/i, '');
    const family = isIP(address);
    if (!family) return '';
    return family === 6 ? new URL('http://[' + address + ']/').hostname.slice(1, -1) : address;
}

function isLoopbackIp(ip) {
    return ip === '::1' || ip.startsWith('127.');
}

function isPrivateIp(ip) {
    return PRIVATE_IP_RE.test(ip);
}

function isNonPublicIp(raw) {
    const ip = normalizeIp(raw);
    return !ip || isLoopbackIp(ip) || isPrivateIp(ip);
}

// Resolve client IP for display-only session geolocation. Prefers Express's
// req.ip; if req.ip is loopback/private (common behind unconfigured proxies),
// walks X-Forwarded-For right-to-left to skip proxy hops and avoid spoofed
// left-hand client entries. Never forwards session data to external providers.
function resolveClientIp(req) {
    const direct = normalizeIp(req?.ip);
    if (!isNonPublicIp(direct)) return direct;

    const forwarded = req?.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        const hops = forwarded.split(',').map(normalizeIp).filter(Boolean);
        for (let i = hops.length - 1; i >= 0; i--) {
            if (!isNonPublicIp(hops[i])) return hops[i];
        }
    }

    const realIp = normalizeIp(req?.headers?.['x-real-ip']);
    if (!isNonPublicIp(realIp)) return realIp;

    return direct || String(req?.ip || '').trim();
}

function deviceLocation(raw, lookup = geo.lookup) {
    const ip = normalizeIp(raw);
    if (!ip) return { ip: '', location: 'Location unavailable' };
    if (isLoopbackIp(ip)) return { ip, location: 'Local device' };
    if (isPrivateIp(ip)) return { ip, location: 'Private network' };
    try {
        const info = lookup(ip);
        if (info?.country) {
            const country = regions.of(info.country);
            const parts = [...new Set([info.city, info.region, country].filter(Boolean))];
            return { ip, location: parts.join(', ') };
        }
    } catch { /* A missing database must never prevent sign-in. */ }
    return { ip, location: 'Location unavailable' };
}

deviceLocation.resolveClientIp = resolveClientIp;
deviceLocation.isNonPublicIp = isNonPublicIp;
module.exports = deviceLocation;
