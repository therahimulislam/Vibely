const media = require('../services/mediaRoom');
const {directory,validEnvelope} = require('../services/encryptedContent');
const MAX_PEERS = 32;

const history = require('../services/callHistory');
const Chat = require('../models/Chat');
const Call = require('../models/Call');
const User = require('../models/User');
const { bindDirectCalls, validDescription, validCandidate, deliverPendingDirectCalls } = require('./directCalls');

const profile = user => ({_id:String(user.id || user._id),name:user.name,username:user.username,avatar:user.avatar || ''});
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const groupKey = chatId => 'group:' + chatId;
const endOfLease = () => new Date(Date.now()+90000);
const lease = () => ({expiresAt:{$gt:new Date()}});
const participant = (id,socket) => ({peers:{$elemMatch:{id,socket}}});

async function announceKeys(io, call) {
    if (!call.sfu) return;
    // Commit a new roster only after the socket joined the room. Concurrent
    // admissions can finish their history writes in a different order.
    const live = await Call.findOneAndUpdate({_id:call._id,room:call.room,...lease()},
        {$inc:{revision:1}},{new:true});
    if (!live) return;
    const members = await directory({participants:live.peers.map(p=>p.id)});
    io.to(live.room).emit('callRoster',{chatId:live.chatId,room:live.room,revision:live.revision,members});
}

async function leave(io,chatId,id,socketId) {
    const query = {_id:groupKey(chatId),...participant(id,socketId)};
    const closed = await Call.findOneAndDelete({...query,host:id});
    if (closed) {
        void media.remove(closed);
        await history.finish(io,closed);
        // The cluster adapter delivers broadcasts asynchronously. Address the
        // sockets directly so removing the room cannot swallow the hangup.
        io.to(closed.peers.map(peer=>peer.socket)).to(closed.invited.map(uid=>'user:'+uid))
            .emit('groupCallEnded',{chatId,room:closed.room,endedBy:id});
        io.in(closed.room).socketsLeave(closed.room);
        return;
    }
    const room = await Call.findOneAndUpdate(query,{$pull:{peers:{id,socket:socketId}},$inc:{revision:1}},{new:true});
    if (!room) return;
    void media.remove(room,id);
    io.in(socketId).socketsLeave(room.room);
    io.to(room.room).emit('groupParticipantLeft',{chatId,userId:id});
    await Promise.all([announceKeys(io,room),history.finish(io,room,{owner:id})]);
}

module.exports = (io,socket) => {
    const id = socket.userId;
    const fail = (error='Call unavailable') => socket.emit('callError',{error});
    // Preserve signaling order while admission and device ownership checks run.
    let chain = Promise.resolve();
    const on = (event,handler) => socket.on(event,data=>{
        chain = chain.then(()=>handler(data)).catch(()=>fail());
    });
    bindDirectCalls(io,socket,on,profile);

    const enter = start => async ({chatId,callType='video'})=>{
        if (!validId(chatId) || !['audio','video'].includes(callType)) return fail();
        const chat = await Chat.findOne({_id:chatId,isGroup:true,participants:id}).select('participants groupName groupAvatar').lean();
        if (!chat || !socket.connected) return fail();
        const _id = groupKey(chatId);
        const peer = {...profile(socket.user),id,socket:socket.id};
        const info = {chatId,chatName:chat.groupName,chatAvatar:chat.groupAvatar || ''};
        let call = await Call.findOne({_id,...lease()});
        const starting = !call && start;
        const sfu = starting ? media.configured() : !!call?.sfu;
        if (sfu && !await User.exists({_id:id,$or:[{'encryptionKey.keyId':{$exists:true}},{'deviceKeys.keyId':{$exists:true}}]})) {
            return fail('Finish setting up your encryption key before joining.');
        }
        if (starting) {
            const self = await User.findById(id).select('blockedUsers');
            const invited = (await User.distinct('_id',{_id:{$in:chat.participants,$nin:[id,...self.blockedUsers]},
                blockedUsers:{$ne:id},disableCalls:{$ne:true}})).map(String);
            call = await Call.create({_id,chatId,room:'call:'+crypto.randomUUID(),invited,host:id,socket:socket.id,
                kind:callType,sfu,revision:1,peers:[peer],expiresAt:endOfLease()});
        } else {
            if (!call || (start && call.kind!==callType)) return fail('Group call unavailable');
            if (call.peers.length>=MAX_PEERS) return fail('This call already has 32 participants.');
            if (await User.exists({_id:id,blockedUsers:call.host}) ||
                await User.exists({_id:call.host,blockedUsers:id})) return fail();
            call = await Call.findOneAndUpdate({_id,room:call.room,'peers.id':{$ne:id},['peers.'+(MAX_PEERS-1)]:{$exists:false},...lease()},
                {$push:{peers:peer},$pull:{invited:id},$inc:{revision:1}},{new:true});
            if (!call) return fail();
            socket.to('user:'+id).emit('groupCallEnded',{chatId});
        }
        if (!socket.connected || !await Chat.exists({_id:chatId,participants:id})) return leave(io,chatId,id,socket.id);
        let server;
        try {
            server = call.sfu ? await media.ticket(call.room,id) : null;
            if (starting) await history.begin(io,call);
            else await history.answer(io,call,id);
            await socket.join(call.room);
            if (!socket.connected || !await Call.exists({_id,room:call.room,...participant(id,socket.id),...lease()})) {
                await socket.leave(call.room);
                return fail('Group call ended.');
            }
        } catch (error) {
            await leave(io,chatId,id,socket.id);
            throw error;
        }
        socket.emit('groupCallJoined',{...info,server,room:call.room,callType:call.kind,hostId:call.host,participants:call.peers.map(profile)});
        if (starting) {
            if (call.invited.length) {
                io.to(call.invited.map(uid=>'user:'+uid)).emit('incomingCall',{...info,callerId:id,
                    callerInfo:profile(socket.user),callType,isGroupCall:true});
                void require('../services/push').enqueueCall(call).catch(()=>{});
            }
        } else socket.to(call.room).emit('groupParticipantJoined',{chatId,participant:profile(socket.user),callType:call.kind});
        try {
            await announceKeys(io,call);
        } catch (error) {
            await leave(io,chatId,id,socket.id);
            throw error;
        }
    };
    on('callKey',async ({chatId,callId,room,revision,envelope})=>{
        if (!validId(chatId) || typeof room !== 'string' || !Number.isSafeInteger(revision)) return;
        const direct = typeof callId==='string' && /^[a-f0-9-]{36}$/.test(callId);
        const call = await Call.findOne({_id:direct?callId:groupKey(chatId),chatId,sfu:true,room,host:id,socket:socket.id,revision,...lease()});
        if (!call || (direct && !call.answerer)) return;
        const participants = direct ? [id,call.to] : call.peers.map(p=>p.id);
        const members = await directory({participants});
        if (!validEnvelope(envelope,members,32000)) return fail('Could not protect the call.');
        socket.to(direct?call.answerer:room).emit('callKey',{chatId,callId:direct?callId:undefined,room,revision,members,envelope});
    });
    on('startGroupCall',enter(true));
    on('joinGroupCall',enter(false));
    for (const [event,field] of [['groupCallOffer','offer'],['groupCallAnswer','answer'],['groupCallIceCandidate','candidate']]) {
        on(event,async data=>{
            const {chatId,targetUserId} = data;
            if (!validId(chatId) || !validId(targetUserId) || targetUserId===id) return;
            if (field==='candidate' ? !validCandidate(data[field]) : !validDescription(data[field],field)) return;
            const call = await Call.findOne({_id:groupKey(chatId),...participant(id,socket.id),...lease()}).lean();
            if (call?.sfu) return;
            const peer = call?.peers.find(row=>row.id===targetUserId);
            if (!peer) return;
            io.to(peer.socket).emit(event,{chatId,[field]:data[field],senderId:id,senderInfo:profile(socket.user)});
        });
    }
    on('toggleMedia',async ({chatId,type,enabled})=>{
        if (!validId(chatId) || !['audio','video','screen'].includes(type)) return;
        const room = await Call.findOne({_id:groupKey(chatId),...participant(id,socket.id),...lease()});
        if (room) socket.to(room.room).emit('mediaToggled',{chatId,userId:id,type,enabled:!!enabled});
    });
    on('declineGroupCall',async ({chatId})=>{
        if (!validId(chatId)) return;
        const call = await Call.findOneAndUpdate({_id:groupKey(chatId),invited:id,...lease()},{$pull:{invited:id}});
        if (call) await history.finish(io,call,{owner:id,declined:true});
    });
    on('leaveGroupCall',async ({chatId})=>{
        if (validId(chatId)) await leave(io,chatId,id,socket.id);
    });
    on('disconnect',async ()=>{
        if (io.closing) return;
        const calls = await Call.find(participant(id,socket.id)).select('_id');
        for (const call of calls) await leave(io,call._id.slice(6),id,socket.id);
    });
};

module.exports.removeMember = async (io,chatId,userId) => {
    const call = await Call.findOneAndUpdate({_id:groupKey(chatId)},{$pull:{invited:userId}});
    if (!call) return;
    io.to('user:'+userId).emit('groupCallEnded',{chatId});
    const peer = call.peers.find(row=>row.id===userId);
    if (peer) await leave(io,chatId,userId,peer.socket);
    else await history.finish(io,call,{owner:userId});
};

module.exports.deliverPendingCalls = async (io,socket) => {
    await deliverPendingDirectCalls(io,socket);
    const userId = socket.userId;
    if (!socket.connected || !await User.exists({_id:userId,disableCalls:{$ne:true}})) return;
    const calls = await Call.find({invited:userId,room:{$exists:true},to:{$exists:false},expiresAt:{$gt:new Date()}}).lean();
    for (const call of calls) {
        if (!socket.connected) break;
        if (call.peers?.some(p=>p.id===userId)) continue;
        if (await require('../services/privacy').isBlocked(call.host,userId)) continue;
        const chat = await Chat.findOne({_id:call.chatId,isGroup:true,participants:userId}).select('groupName groupAvatar').lean();
        if (!chat) continue;
        const host = await User.findById(call.host).select('name username avatar').lean();
        if (!host) continue;
        socket.emit('incomingCall',{
            chatId:call.chatId,chatName:chat.groupName,chatAvatar:chat.groupAvatar || '',
            callerId:call.host,callerInfo:profile(host),callType:call.kind,isGroupCall:true,
        });
    }
};

module.exports.renew = async io => {
    const hosts = [...io.sockets.sockets.keys()];
    if (hosts.length) await Call.updateMany({socket:{$in:hosts},...lease(),$or:[{room:{$exists:true}},{answerer:{$exists:true}}]},
        {$set:{expiresAt:endOfLease()}});
};
