const { Types } = require('mongoose');
const History = require('../models/CallHistory');
const Call = require('../models/Call');

// Keep the live call available if historical storage is temporarily unavailable.
async function save(io, chatId, owners, action) {
    try {
        await action();
        for (const id of owners) io.to('user:'+id).emit('historyChanged', {chatId:String(chatId)});
    } catch {
        console.error('Call history update unavailable');
    }
}
function begin(io, call, offline = false) {
    const owners = [call.host, ...(call.to ? [call.to] : call.invited)];
    const now = new Date();
    return save(io, call.chatId, owners, () => History.insertMany(owners.map(owner=>({
        owner, trace:call.trace, chatId:call.chatId, group:!call.to && !!call.room, kind:call.kind,
        startedAt:now, outgoing:owner === call.host, endedAt:offline ? now : undefined,
    }))));
}
function answer(io,call,id) {
    const owners = [call.host,id];
    const joinedAt = new Date();
    return save(io,call.chatId,owners,async ()=>{
        await History.updateMany({
            trace:call.trace,owner:{$in:owners},joinedAt:null,endedAt:null,
        },{$set:{joinedAt}});
        // A group member may join after declining, leaving, or silencing invitations.
        if (!call.to && call.room) {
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
    // Only the original two callers have a history entry in the private chat.
    const viewers = call.originalChatId ? [call.host,call.originalRecipient] : new Set(owners);
    return save(io,call.originalChatId || call.chatId,viewers,()=>History.updateMany({
        trace:call.trace,endedAt:null,...(owner ? {owner} : {}),
    },{$set:{endedAt:new Date(),declined}}));
}
async function list(req,res,next) {
    try {
        const {before, chatId, latest} = req.query;
        if (latest != null && (latest !== '1' || chatId != null || before != null)) {
            return res.status(400).json({error:'Invalid call summary query'});
        }
        const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
        const filter = {owner:req.userId};
        if (before != null) {
            if (!validId(before)) return res.status(400).json({error:'Invalid cursor'});
            filter._id = {$lt:before};
        }
        if (chatId != null) {
            if (!validId(chatId)) return res.status(400).json({error:'Invalid chat'});
            filter.chatId = chatId;
            filter.hiddenInChat = {$ne:true};
        }
        // A busy thread must not push other chats' previews off the first page.
        const results = latest ? await History.aggregate([
            {$match:{owner:new Types.ObjectId(req.userId),hiddenInChat:{$ne:true}}},
            {$sort:{chatId:1,_id:-1}},
            {$group:{_id:'$chatId',latest:{$first:'$$ROOT'}}},
            {$replaceRoot:{newRoot:'$latest'}},
        ]) : await History.find(filter).sort({_id:-1}).limit(41).lean();
        const rows = latest ? results : results.slice(0,40);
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
        res.json({calls,next:!latest && results.length>40 ? rows.at(-1)._id : null});
    } catch(err) { next(err); }
}
async function remove(req,res,next) {
    try {
        if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
        const removed = await History.findOneAndDelete({_id:req.params.id,owner:req.userId});
        if (removed) req.app.get('io')?.to('user:'+req.userId).emit('historyChanged',{chatId:String(removed.chatId)});
        res.sendStatus(204);
    } catch(err) {next(err);}
}
module.exports = {begin,answer,finish,list,remove};
