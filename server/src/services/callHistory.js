const History = require('../models/CallHistory');
const Call = require('../models/Call');

// Keep the live call available if historical storage is temporarily unavailable.
async function save(io, owners, action) {
    try {
        await action();
        for (const id of owners) io.to('user:'+id).emit('historyChanged');
    } catch {
        console.error('Call history update unavailable');
    }
}
function begin(io, call, offline = false) {
    const owners = [call.host, ...(call.to ? [call.to] : call.invited)];
    const now = new Date();
    return save(io, owners, () => History.insertMany(owners.map(owner=>({
        owner, trace:call.trace, chatId:call.chatId, group:!!call.room, kind:call.kind,
        startedAt:now, outgoing:owner === call.host, endedAt:offline ? now : undefined,
    }))));
}
function answer(io,call,id) {
    const owners = [call.host,id];
    const joinedAt = new Date();
    return save(io,owners,async ()=>{
        await History.updateMany({
            trace:call.trace,owner:{$in:owners},joinedAt:null,endedAt:null,
        },{$set:{joinedAt}});
        // A group member may join after declining, leaving, or silencing invitations.
        if (call.room) {
            await History.updateOne({trace:call.trace,owner:id},{
                $setOnInsert:{chatId:call.chatId,kind:call.kind,group:true,outgoing:false,startedAt:joinedAt},
                $set:{joinedAt,declined:false},$unset:{endedAt:1},
            },{upsert:true});
        }
    });
}
function finish(io,call,{owner,declined=false}={}) {
    if (!call?.trace) return;
    const owners = owner ? [owner] : [call.host,...(call.to ? [call.to] :
        [...call.invited,...call.peers.map(peer=>peer.id)])];
    return save(io,new Set(owners),()=>History.updateMany({
        trace:call.trace,endedAt:null,...(owner ? {owner} : {}),
    },{$set:{endedAt:new Date(),declined}}));
}
async function list(req,res,next) {
    try {
        const {before} = req.query;
        if (before && !/^[a-f0-9]{24}$/.test(before)) return res.status(400).json({error:'Invalid cursor'});
        const results = await History.find({owner:req.userId,...(before ? {_id:{$lt:before}} : {})})
            .sort({_id:-1}).limit(41).lean();
        const rows = results.slice(0,40);
        const pending = rows.filter(row=>!row.endedAt).map(row=>row.trace);
        const active = new Set(pending.length ? await Call.distinct('trace',{
            trace:{$in:pending}, expiresAt:{$gt:new Date()},
        }) : []);
        const calls = rows.map(({_id,chatId,kind,group,outgoing,startedAt,joinedAt,endedAt,declined,trace})=>{
            const open = !endedAt && active.has(trace);
            const result = open ? (joinedAt?'ongoing':'ringing') : joinedAt ? 'answered' :
                declined ? 'declined' : outgoing ? 'unanswered' : 'missed';
            return {_id,chatId,kind,group,outgoing,startedAt,result,
                seconds:joinedAt && endedAt ? Math.max(0,Math.round((endedAt-joinedAt)/1000)) : null};
        });
        res.json({calls,next:results.length>40 ? rows.at(-1)._id : null});
    } catch(err) { next(err); }
}
async function remove(req,res,next) {
    try {
        if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
        await History.deleteOne({_id:req.params.id,owner:req.userId});
        req.app.get('io')?.to('user:'+req.userId).emit('historyChanged');
        res.sendStatus(204);
    } catch(err) {next(err);}
}
module.exports = {begin,answer,finish,list,remove};
