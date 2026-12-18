const history = require('../services/callHistory');
const Chat = require('../models/Chat');
const Call = require('../models/Call');
const User = require('../models/User');
const { bindDirectCalls, validDescription, validCandidate } = require('./directCalls');

const profile = user => ({_id:String(user.id || user._id),name:user.name,username:user.username,avatar:user.avatar || ''});
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const groupKey = chatId => 'group:' + chatId;
const endOfLease = () => new Date(Date.now()+90000);
const lease = () => ({expiresAt:{$gt:new Date()}});
const participant = (id,socket) => ({peers:{$elemMatch:{id,socket}}});

async function leave(io,chatId,id,socketId) {
    const query = {_id:groupKey(chatId),...participant(id,socketId)};
    const closed = await Call.findOneAndDelete({...query,host:id});
    if (closed) {
        await history.finish(io,closed);
        io.to(closed.room).to(closed.invited.map(uid=>'user:'+uid)).emit('groupCallEnded',{chatId,endedBy:id});
        io.in(closed.room).socketsLeave(closed.room);
        return;
    }
    const room = await Call.findOneAndUpdate(query,{$pull:{peers:{id,socket:socketId}}});
    if (!room) return;
    await history.finish(io,room,{owner:id});
    io.in(socketId).socketsLeave(room.room);
    io.to(room.room).emit('groupParticipantLeft',{chatId,userId:id});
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
        const chat = await Chat.findOne({_id:chatId,isGroup:true,participants:id});
        if (!chat || !socket.connected) return fail();
        const _id = groupKey(chatId);
        const peer = {...profile(socket.user),id,socket:socket.id};
        const info = {chatId,chatName:chat.groupName,chatAvatar:chat.groupAvatar || ''};
        let call = await Call.findOne({_id,...lease()});
        const starting = !call && start;
        if (starting) {
            const self = await User.findById(id).select('blockedUsers');
            const invited = (await User.distinct('_id',{_id:{$in:chat.participants,$nin:[id,...self.blockedUsers]},
                blockedUsers:{$ne:id},disableCalls:{$ne:true}})).map(String);
            call = await Call.create({_id,chatId,room:'call:'+crypto.randomUUID(),invited,host:id,socket:socket.id,
                kind:callType,peers:[peer],expiresAt:endOfLease()});
        } else {
            if (!call || (start && call.kind!==callType)) return fail('Group call unavailable');
            if (call.peers.length>=6) return fail('This call already has six participants.');
            if (await User.exists({_id:id,blockedUsers:call.host}) ||
                await User.exists({_id:call.host,blockedUsers:id})) return fail();
            call = await Call.findOneAndUpdate({_id,room:call.room,'peers.id':{$ne:id},'peers.5':{$exists:false},...lease()},
                {$push:{peers:peer},$pull:{invited:id}},{new:true});
            if (!call) return fail();
            socket.to('user:'+id).emit('groupCallEnded',{chatId});
        }
        if (!socket.connected || !await Chat.exists({_id:chatId,participants:id})) return leave(io,chatId,id,socket.id);
        if (starting) await history.begin(io,call);
        else await history.answer(io,call,id);
        socket.join(call.room);
        socket.emit('groupCallJoined',{...info,callType:call.kind,hostId:call.host,participants:call.peers.map(profile)});
        if (starting) {
            for (const uid of call.invited) io.to('user:'+uid).emit('incomingCall',{...info,callerId:id,
                callerInfo:profile(socket.user),callType,isGroupCall:true});
        } else socket.to(call.room).emit('groupParticipantJoined',{chatId,participant:profile(socket.user),callType:call.kind});
    };
    on('startGroupCall',enter(true));
    on('joinGroupCall',enter(false));
    for (const [event,field] of [['groupCallOffer','offer'],['groupCallAnswer','answer'],['groupCallIceCandidate','candidate']]) {
        on(event,async data=>{
            const {chatId,targetUserId} = data;
            if (!validId(chatId) || !validId(targetUserId) || targetUserId===id) return;
            if (field==='candidate' ? !validCandidate(data[field]) : !validDescription(data[field],field)) return;
            const call = await Call.findOne({_id:groupKey(chatId),...participant(id,socket.id),...lease()}).lean();
            const peer = call?.peers.find(row=>row.id===targetUserId);
            if (!peer) return;
            io.to(peer.socket).emit(event,{chatId,[field]:data[field],senderId:id,senderInfo:profile(socket.user)});
        });
    }
    on('toggleMedia',async ({chatId,type,enabled})=>{
        if (!validId(chatId) || !['audio','video'].includes(type)) return;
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

module.exports.renew = async io => {
    const hosts = [...io.sockets.sockets.keys()];
    if (hosts.length) await Call.updateMany({socket:{$in:hosts},...lease(),$or:[{room:{$exists:true}},{answerer:{$exists:true}}]},
        {$set:{expiresAt:endOfLease()}});
};
