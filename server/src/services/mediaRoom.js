const {AccessToken, RoomServiceClient} = require('livekit-server-sdk');

// LiveKit Cloud supplies short-lived ICE servers during the room handshake.
function managedTurn() {
    return /^wss:\/\/[a-zA-Z0-9-]+\.livekit\.cloud\/?$/.test(process.env.LIVEKIT_URL||'');
}

function configured() {
    const {LIVEKIT_URL:url, LIVEKIT_API_KEY:key, LIVEKIT_API_SECRET:secret} = process.env;
    if (process.env.LIVEKIT_MANAGED_TURN==='1' && !managedTurn()) {
        throw Error('Managed TURN requires the LiveKit Cloud project URL.');
    }
    if (!url && !key && !secret) return false;
    const local = process.env.NODE_ENV !== 'production' && /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url);
    if ((!local && !/^wss:\/\/[\w.-]+(:\d+)?\/?$/.test(url)) || !key || !secret) {
        throw Error('Configure LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET together.');
    }
    return true;
}

async function ticket(room, identity) {
    const {LIVEKIT_API_KEY:key, LIVEKIT_API_SECRET:secret, LIVEKIT_URL:url} = process.env;
    const grant = new AccessToken(key,secret,{identity,ttl:'2m'});
    grant.addGrant({roomJoin:true,room,canPublish:true,canSubscribe:true,canPublishData:false});
    return {url,token:await grant.toJwt()};
}

async function remove(call, id) {
    if (!call.sfu || !call.room) return;
    const {LIVEKIT_API_KEY:key, LIVEKIT_API_SECRET:secret, LIVEKIT_URL:url} = process.env;
    try {
        const service = new RoomServiceClient(url.replace(/^ws/,'http'),key,secret);
        if (id) await service.removeParticipant(call.room,id);
        else await service.deleteRoom(call.room);
    } catch { /* The room or participant may already be gone. */ }
}
module.exports = {configured,managedTurn,ticket,remove};
