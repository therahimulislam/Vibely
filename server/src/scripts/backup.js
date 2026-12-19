const {createCipheriv, createDecipheriv, randomBytes} = require('node:crypto');
const fs = require('node:fs/promises');
const {MongoClient, BSON} = require('mongoose').mongo;

const collections = ['User','Chat','Message','BookmarkCollection','Report','Reminder','ScheduledMessage','Status','CallHistory','CipherPart']
    .map(model=>require('../models/'+model));
const names = new Set(collections.map(model=>model.collection.name));
const magic = Buffer.from('VIBELY01');
const exclusions = {sessions:0,otp:0,otpExpiry:0,resetOtp:0,resetOtpExpiry:0,verificationOtp:0,verificationOtpExpiry:0};
const ephemeral = new Set(['messages','statuses']);
function validateKey(key) {
    if (!Buffer.isBuffer(key) || key.length!==32) throw Error('Use a 32-byte backup key.');
}
async function writeAll(file,bytes) {
    for (let offset=0;offset<bytes.length;) {
        const {bytesWritten} = await file.write(bytes,offset,bytes.length-offset);
        if (!bytesWritten) throw Error('Backup write interrupted.');
        offset += bytesWritten;
    }
}

// A snapshot session keeps cross-collection references at the same point in time.
// Transient infrastructure, device sessions, OTPs and externally hosted media are excluded.
async function backup(db,path,key) {
    validateKey(key);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(magic);
    const output = await fs.open(path,'wx',0o600);
    const session = db.client.startSession({snapshot:true});
    let count = 0;
    try {
        await writeAll(output,Buffer.concat([magic,iv]));
        const live = {$or:[{expiresAt:null},{expiresAt:{$gt:new Date()}}]};
        for (const collection of names) {
            const options = {session,batchSize:100};
            if (collection==='users') options.projection = exclusions;
            const query = ephemeral.has(collection) ? live : {};
            if (collection === 'cipherparts') options.sort = {chatId:1,ref:1,index:1};
            let previous, include;
            for await (const row of db.collection(collection).find(query,options)) {
                // Retention may not yet have removed an expired or abandoned upload.
                if (collection === 'cipherparts') {
                    const {chatId,ref} = row;
                    const id = chatId + ':' + ref;
                    if (previous !== id) {
                        const lookup = {session,projection:{_id:1}};
                        const filter = {chatId,'privateEnvelope.ciphertext':ref};
                        include = ref.startsWith('plan:')
                            ? await db.collection('chats').findOne({_id:chatId,
                                $or:require('../services/cipherParts').planPaths.map(path=>({[path]:ref}))},lookup)
                            : await db.collection('messages').findOne({...filter,...live},lookup) ||
                                await db.collection('scheduledmessages').findOne(filter,lookup);
                        previous = id;
                    }
                    if (!include) continue;
                }
                // Live tracking is transient and must never resume from a snapshot.
                if (collection === 'messages' && row.liveUntil) delete row.locationPoint;
                const bytes = BSON.serialize({collection,row});
                await writeAll(output,cipher.update(bytes));
                count++;
            }
        }
        await writeAll(output,Buffer.concat([cipher.final(),cipher.getAuthTag()]));
        await output.sync();
        return count;
    } finally {
        await session.endSession();
        await output.close();
    }
}

async function* decoded(file,key,verifyOnly) {
    const {size} = await file.stat();
    if (size<36) throw Error('Invalid backup.');
    const header = Buffer.alloc(20), tag = Buffer.alloc(16);
    await file.read(header,0,20,0);
    await file.read(tag,0,16,size-16);
    if (!header.subarray(0,8).equals(magic)) throw Error('Unsupported backup version.');
    const decipher = createDecipheriv('aes-256-gcm',key,header.subarray(8));
    decipher.setAAD(magic);
    decipher.setAuthTag(tag);
    const buffer = Buffer.alloc(256*1024);
    let partial = Buffer.alloc(0);
    for (let position=20;position<size-16;) {
        const {bytesRead} = await file.read(buffer,0,Math.min(buffer.length,size-16-position),position);
        if (!bytesRead) throw Error('Incomplete backup.');
        position += bytesRead;
        const clear = decipher.update(buffer.subarray(0,bytesRead));
        if (verifyOnly) continue;
        partial = partial.length ? Buffer.concat([partial,clear]) : clear;
        while (partial.length>=4) {
            const length = partial.readInt32LE();
            if (length<5 || length>17*1024*1024) throw Error('Invalid record length.');
            if (partial.length<length) break;
            const record = BSON.deserialize(partial.subarray(0,length));
            if (!names.has(record.collection) || !record.row?._id) throw Error('Unrecognized record.');
            yield record;
            partial = partial.subarray(length);
        }
    }
    decipher.final();
    if (partial.length) throw Error('Incomplete record.');
}

async function restore(db,path,key) {
    validateKey(key);
    if ((await db.listCollections().toArray()).length) throw Error('Restore requires an empty database.');
    const file = await fs.open(path,'r');
    let count = 0;
    try {
        // Authenticate the entire file before parsing or inserting the first document.
        for await (const _ of decoded(file,key,true)) { /* verification only */ }
        for (const model of collections) {
            const collection = await db.createCollection(model.collection.name);
            for (const [fields,options] of model.schema.indexes()) await collection.createIndex(fields,options);
        }
        for await (const {collection,row} of decoded(file,key,false)) {
            if (ephemeral.has(collection) && row.expiresAt && row.expiresAt<=new Date()) continue;
            if (collection==='users') {
                for (const field of Object.keys(exclusions)) delete row[field];
                row.sessions=[];
                row.isOnline=false;
            }
            if (collection==='scheduledmessages') delete row.leaseUntil;
            await db.collection(collection).insertOne(row);
            count++;
        }
        return count;
    } finally { await file.close(); }
}

async function main() {
    const [operation,path] = process.argv.slice(2);
    if (!['create','restore'].includes(operation) || !path) throw Error('Expected create or restore and a file path.');
    const uri = operation==='create' ? process.env.MONGO_URI : process.env.RESTORE_URI;
    if (!uri) throw Error('A database URI is required.');
    const key = Buffer.from(process.env.BACKUP_KEY_BASE64 || '', 'base64');
    validateKey(key);
    const client = new MongoClient(uri);
    try {
        await client.connect();
        const records = await (operation==='create'?backup:restore)(client.db(),path,key);
        console.log('Completed '+operation+' with '+records+' records.');
    } finally { await client.close(); }
}
module.exports = {backup,restore};
if (require.main===module) main().catch(()=>{console.error('Operation failed. Check the file, key, database and empty restore target. Do not promote a partial restore.');process.exitCode=1;});
