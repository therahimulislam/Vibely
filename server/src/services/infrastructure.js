const mongoose = require('mongoose');
const { createHash } = require('node:crypto');

async function configureCluster(io, enabled = process.env.SOCKET_CLUSTER === '1') {
    if (!enabled) return;
    const db = mongoose.connection.db;
    const hello = await db.command({hello:1});
    if (!hello.setName && hello.msg !== 'isdbgrid') throw Error('Socket cluster requires MongoDB change streams.');
    const events = db.collection('socket_events');
    await events.createIndex({createdAt:1},{expireAfterSeconds:60});
    await db.collection('request_limits').createIndex({expiresAt:1},{expireAfterSeconds:0});
    io.adapter(require('@socket.io/mongo-adapter').createAdapter(events,{addCreatedAtField:true,requestsTimeout:3000}));
    io.clustered = true;
}

function limiterStore(namespace, enabled = process.env.SOCKET_CLUSTER === '1') {
    if (!enabled) return {};
    const db = () => mongoose.connection.db.collection('request_limits');
    const keyFor = key => createHash('sha256').update(namespace+'|'+key).digest('hex');
    return {store:{
        init(options) { this.windowMs = options.windowMs; },
        async increment(key) {
            const expiry = new Date(Date.now()+this.windowMs);
            const expired = {$lte:[{$ifNull:['$expiresAt',new Date(0)]},'$$NOW']};
            const row = await db().findOneAndUpdate({_id:keyFor(key)},[{$set:{
                count:{$cond:[expired,1,{$add:['$count',1]}]},
                expiresAt:{$cond:[expired,expiry,'$expiresAt']},
            }}],{upsert:true,returnDocument:'after'});
            return {totalHits:row.count,resetTime:row.expiresAt};
        },
        async decrement(key) { await db().updateOne({_id:keyFor(key),count:{$gt:0}},{$inc:{count:-1}}); },
        async resetKey(key) { await db().deleteOne({_id:keyFor(key)}); },
    }};
}

function validateDeployment() {
    const media = require('./mediaRoom');
    media.configured();
    if (process.env.NODE_ENV !== 'production') return;
    const {JWT_SECRET:a, REFRESH_SECRET:b, CLIENT_URL, CLIENT_URLS} = process.env;
    if (!a || !b || a===b || Math.min(a.length,b.length)<32) throw Error('Use separate JWT secrets of at least 32 characters.');
    const origins = [CLIENT_URL,CLIENT_URLS].filter(Boolean).join(',').split(',').map(value=>value.trim());
    if (origins.some(origin=>!/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(origin))) {
        throw Error('Specify exact HTTPS client origins for production.');
    }
    if (!media.managedTurn() && (process.env.TURN_URLS || process.env.TURN_SECRET || process.env.TURN_RELAY_ONLY==='1') &&
        !require('./relay').relayConfigured()) throw Error('Incomplete TURN configuration.');
    if (['VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT'].some(key=>process.env[key])) {
        const keys = require('./push').vapid();
        if (!keys) throw Error('Incomplete Web Push configuration.');
        try {
            const signer = require('node:crypto').createECDH('prime256v1');
            signer.setPrivateKey(Buffer.from(keys.privateKey,'base64url'));
            if (!signer.getPublicKey().equals(Buffer.from(keys.publicKey,'base64url'))) throw Error();
            require('web-push').setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
        } catch {
            throw Error('Check the Web Push contact and matching VAPID key pair.');
        }
    }
}
module.exports = { configureCluster, limiterStore, validateDeployment };
