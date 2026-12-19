const mongoose = require('mongoose');
const {createHash} = require('node:crypto');

// Keep individual BSON documents small. References are created here only,
// never accepted as ciphertext from a sender.
const Part = require('../models/CipherPart');
const size = 4 * 1024 * 1024;
const digest = value => createHash('sha256').update(value).digest('hex');

async function store(chatId, kind, value) {
    if (value.length <= (kind === 'plan' ? 12000 : size)) return value;
    const ref = kind + ':' + digest(value);
    const total = Math.ceil(value.length / size);
    const checkedAt = new Date();
    for (let index=0; index<total; index++) {
        const data = value.slice(index*size,(index+1)*size);
        await Part.updateOne({chatId,ref,index},{$setOnInsert:{total,data},$set:{checkedAt}},{upsert:true});
    }
    return ref;
}

async function load(chatId, ref) {
    if (!/^(message|plan):[a-f0-9]{64}$/.test(ref)) return ref;
    const rows = await Part.find({chatId,ref}).select('+data').sort({index:1}).lean();
    const value = rows.map(row=>row.data).join('');
    if (!rows.length || rows[0].total !== rows.length || !ref.endsWith(digest(value))) {
        throw Object.assign(Error('Encrypted content unavailable.'),{statusCode:410});
    }
    return value;
}

const planPaths = ['plan','decisions','events','events.previous'].flatMap(path =>
    ['title','location'].map(field=>'planning.'+path+'.'+field));
function linkedPlan(chatId, ref, uid) {
    return mongoose.model('Chat').exists({_id:chatId, ...(uid && {participants:uid,plansEnabled:true}),
        $or:planPaths.map(path=>({[path]:ref}))});
}

// Collect failed uploads and deleted content. A schedule and its delivered
// message can share a reference while the scheduler holds the delivery lease.
async function collect() {
    const cutoff = new Date(Date.now()-3600000);
    const rows = await Part.find({index:0,checkedAt:{$lt:cutoff}}).sort({checkedAt:1}).limit(500).lean();
    for (const {chatId,ref} of rows) {
        const filter = {chatId,'privateEnvelope.ciphertext':ref};
        const linked = ref.startsWith('plan:') ? await linkedPlan(chatId,ref) :
            await mongoose.model('ScheduledMessage').exists(filter) || await mongoose.model('Message').exists(filter);
        if (linked) await Part.updateOne({chatId,ref,index:0},{$set:{checkedAt:new Date()}});
        else await Part.deleteMany({chatId,ref,checkedAt:{$lt:cutoff}});
    }
}
module.exports = {store,load,linkedPlan,planPaths,collect};
