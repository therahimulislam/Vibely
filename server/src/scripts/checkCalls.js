// Read-only LiveKit Cloud preflight. No calls, rooms or join tokens are created.
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const {RoomServiceClient} = require('livekit-server-sdk');
const {configured,managedTurn} = require('../services/mediaRoom');
const {iceConfiguration} = require('../services/relay');

require('dotenv').config({path:join(__dirname,'../../.env')});

async function check() {
    if (!configured() || !managedTurn()) throw Error();
    const policy = iceConfiguration();
    if (!policy.directServer || !policy.groupServer || policy.iceTransportPolicy!=='relay') throw Error();
    const {LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET} = process.env;
    const service = new RoomServiceClient(LIVEKIT_URL.replace(/^wss:/,'https:'),LIVEKIT_API_KEY,LIVEKIT_API_SECRET);
    // Scope the query to a random name so no active room information is retrieved.
    await service.listRooms(['vibely-check-'+randomUUID()]);
    console.log('LiveKit Cloud authenticated. Managed TURN is required for direct and group calls.');
}

check().catch(()=>{
    // The SDK's error may contain provider details. Never print raw responses.
    console.error('LiveKit Cloud preflight failed. Check the project URL, server credentials and network access.');
    process.exitCode=1;
});
