// Only explicit cloud tests may opt into a real media project. Keep database,
// account and other application settings completely isolated from the fixture.
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {parse} = require('dotenv');

module.exports = function cloudMedia() {
    const keys = ['LIVEKIT_URL','LIVEKIT_API_KEY','LIVEKIT_API_SECRET'];
    const source = keys.some(key=>process.env[key]) ? process.env : parse(readFileSync(join(__dirname,'../.env')));
    if (!/^wss:\/\/[a-z0-9-]+\.livekit\.cloud\/?$/i.test(source.LIVEKIT_URL) || !keys.every(key=>source[key])) {
        throw Error('Provide complete server-side LiveKit Cloud settings for the media test.');
    }
    return {LIVEKIT_MANAGED_TURN:'1', ...Object.fromEntries(keys.map(key=>[key,source[key]]))};
};
