// Opaque transport fixtures. Real encryption and signature checks run in phase3 and Chrome.
const {randomBytes,randomUUID} = require('node:crypto');
async function opaque(chat) {
    const {directory} = require('../src/services/encryptedContent');
    const members = await directory(chat);
    return {ciphertext:randomBytes(350).toString('base64'),
        recipients:members.map(row => [row.id,row.keyId]),clientMessageId:randomUUID()};
}
module.exports = opaque;
