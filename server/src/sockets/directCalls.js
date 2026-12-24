const Chat = require('../models/Chat');
const User = require('../models/User');
const Call = require('../models/Call');
const { isBlocked } = require('../services/privacy');

const history = require('../services/callHistory');
const media = require('../services/mediaRoom');
const { directory } = require('../services/encryptedContent');
async function ended(io,call,reason = 'callEnded') {
    if (!call) return;
    if (call.sfu) void media.remove(call);
    await history.finish(io,call,{declined:reason==='callRejected'});
    io.to(call.socket).to('user:' + call.to).emit(reason,{callId:call._id});
}
async function stopBetween(io,a,b) {
    const call = await Call.findOneAndDelete({host:{$in:[a,b]},to:{$in:[a,b]}});
    await ended(io,call);
}
const validDescription = (value,type) => value?.type === type &&
    (value.sdp === undefined || (typeof value.sdp === 'string' && value.sdp.length <= 100000));
const validCandidate = candidate => typeof candidate?.candidate === 'string' && JSON.stringify(candidate).length < 4096;

function bindDirectCalls(io,socket,on,profile) {
    const from = socket.userId;
    const unavailable = () => socket.emit('callError',{error:'Call unavailable'});
    // Only the two connected devices can negotiate a change. Never route consent to
    // the account room, which can include other tabs and unanswered devices.
    on('switchCallMode',async (data={})=>{
        const {callId,action,id}=data || {};
        if (typeof callId!=='string' || (action!=='request' && action!=='audio' && typeof id!=='string')) return;
        const query={_id:callId,to:{$exists:true},answerer:{$type:'string'},expiresAt:{$gt:new Date()},
            $or:[{host:from,socket:socket.id},{to:from,answerer:socket.id}]};
        const send=(call,stage,requestId=id)=>{
            if (call) io.to([call.socket,call.answerer]).emit('callModeChanged',{callId,stage,id:requestId});
        };
        const clear={$unset:{videoRequest:1}};
        if (action==='audio') {
            const call=await Call.findOneAndUpdate({...query,kind:'video'},{$set:{kind:'audio'}});
            return send(call,'audio');
        }
        query.kind='audio';
        if (action==='request') {
            const token=crypto.randomUUID();
            const until=new Date(Date.now()+45000);
            const call=await Call.findOneAndUpdate({...query,videoRequest:null},
                {$set:{videoRequest:{id:token,requester:socket.id,accepted:false,ready:[],until}}});
            if (!call) return;
            socket.emit('callModeChanged',{callId,stage:'waiting',id:token});
            io.to(call.socket===socket.id?call.answerer:call.socket).emit('callModeChanged',{callId,stage:'incoming',id:token});
            setTimeout(async()=>{
                try {
                    const expired=await Call.findOneAndUpdate({_id:callId,'videoRequest.id':token},clear);
                    send(expired,'expired',token);
                } catch { /* The call lease removes abandoned sessions. */ }
            },45000).unref();
            return;
        }
        query['videoRequest.id']=id;
        if (action==='cancel' || action==='failed') {
            return send(await Call.findOneAndUpdate(query,clear),action);
        }
        query['videoRequest.until']={$gt:new Date()};
        if (action==='accept') {
            const call=await Call.findOneAndUpdate({...query,'videoRequest.requester':{$ne:socket.id},
                'videoRequest.accepted':false},{$set:{'videoRequest.accepted':true}});
            return send(call,'preparing');
        }
        if (action==='ready') {
            query['videoRequest.accepted']=true;
            const call=await Call.findOneAndUpdate(query,{$addToSet:{'videoRequest.ready':socket.id}},{new:true});
            if (call?.videoRequest.ready.length!==2) return;
            send(await Call.findOneAndUpdate(query,{...clear,$set:{kind:'video'}}),'video');
        }
    });
    on('callUser',async ({callId,recipientId:to,offer,callType,managed})=>{
        const sfu = media.managedTurn();
        if (sfu ? managed!==true || offer!=null : managed || !validDescription(offer,'offer')) return unavailable();
        if (typeof callId !== 'string' || !/^[a-f0-9-]{36}$/.test(callId) || typeof to !== 'string' ||
            !/^[a-f0-9]{24}$/.test(to) || to===from) return unavailable();
        const accepted = await Chat.exists({isGroup:false,requestStatus:'accepted',participants:{$all:[from,to],$size:2}});
        if (!accepted || await isBlocked(from,to) || !await User.exists({_id:to,disableCalls:{$ne:true}}) ||
            !socket.connected) return unavailable();
        const kind = callType==='audio'?'audio':'video';
        const callerInfo = profile(socket.user);
        const recipientOnline = await io.hasUser(to);
        const call = new Call({
            _id:callId, chatId:String(accepted._id), sfu, host:from, to, socket:socket.id, kind,
            callerInfo, ...(sfu ? {} : { offer }), ringing:recipientOnline,
            expiresAt:new Date(Date.now()+46000),
        });
        await call.save();
        const timer = setTimeout(async()=>{
            try { await ended(io,await Call.findOneAndDelete({_id:callId,socket:socket.id,answerer:null})); }
            catch { /* TTL removes abandoned invitations. */ }
        },45000);
        timer.unref();
        if (!socket.connected || await isBlocked(from,to)) {
            await Call.deleteOne({_id:callId,socket:socket.id});
            return unavailable();
        }
        await history.begin(io,call);
        if (recipientOnline) {
            io.to('user:'+to).emit('incomingCall',{callerId:from,callerInfo,callId,
                offer,managed:sfu,callType:kind,isGroupCall:false});
            socket.emit('callRinging',{callId});
        } else {
            socket.emit('callStatus',{callId,state:'calling',offline:true});
            void require('../services/push').enqueueCall(call).catch(()=>{});
        }
    });
    on('callReceived',async ({callId})=>{
        if (typeof callId !== 'string') return;
        const call = await Call.findOneAndUpdate(
            {_id:callId,to:from,answerer:null,expiresAt:{$gt:new Date()}},
            {$set:{ringing:true}}
        ).lean();
        if (call) io.to(call.socket).emit('callRinging',{callId});
    });
    on('answerCall',async ({callId,answer,managed})=>{
        const sfu = media.managedTurn();
        if (typeof callId!=='string' || (sfu ? managed!==true || answer!=null : managed || !validDescription(answer,'answer'))) return;
        const room = sfu ? 'call:'+crypto.randomUUID() : null;
        const call = await Call.findOneAndUpdate({_id:callId,to:from,sfu,answerer:null,expiresAt:{$gt:new Date()}},
            {$set:{answerer:socket.id,expiresAt:new Date(Date.now()+90000),early:[],...(sfu?{room,revision:1}:{})},$unset:{offer:1,callerInfo:1}});
        if (!call) return;
        await history.answer(io,call,from);
        socket.to('user:'+from).emit('callEnded',{callId});
        if (sfu) {
            // Only the answering device and the original calling socket get tickets.
            try {
                const [members,caller,recipient]=await Promise.all([
                    directory({participants:[call.host,from]}),
                    media.ticket(room,call.host),media.ticket(room,from),
                ]);
                if (!members.every(m=>m.keyId)) throw Error('Missing encryption key');
                if (!await Call.exists({_id:callId,room,answerer:socket.id})) return;
                const info={callId,room,revision:1,members,hostId:call.host,chatId:call.chatId};
                socket.emit('directRoomJoined',{...info,server:recipient});
                io.to(call.socket).emit('directRoomJoined',{...info,server:caller});
            } catch {
                await ended(io,await Call.findOneAndDelete({_id:callId,room}));
                unavailable();
            }
            return;
        }
        io.to(call.socket).emit('callAnswered',{callId,answer,responderId:from});
        for (const candidate of call.early) socket.emit('iceCandidate',{callId,candidate,senderId:call.host});
    });
    for (const event of ['rejectCall','endCall','iceCandidate','toggleMedia','restartOffer','restartAnswer','restartRequest']) {
        on(event,async ({callId,candidate,type,enabled,chatId,description})=>{
            if (chatId || typeof callId!=='string') return;
            const query = {_id:callId,to:{$exists:true},expiresAt:{$gt:new Date()},
                $or:[{socket:socket.id},{to:from,answerer:null},{answerer:socket.id}]};
            if (event==='endCall') return ended(io,await Call.findOneAndDelete(query));
            if (event==='rejectCall') return ended(io,await Call.findOneAndDelete({...query,to:from,answerer:null}),'callRejected');
            if (event!=='toggleMedia') query.sfu={$ne:true};
            if (event==='iceCandidate') {
                if (!validCandidate(candidate)) return;
                const buffered = await Call.updateOne({...query,socket:socket.id,answerer:null,'early.79':{$exists:false}},
                    {$push:{early:candidate}});
                if (buffered.modifiedCount) return;
            }
            const call = await Call.findOne(query).lean();
            if (!call?.answerer) return;
            const caller = call.socket === socket.id;
            const peer = io.to(caller ? call.answerer : call.socket);
            if (event==='iceCandidate') peer.emit(event,{callId,candidate,senderId:from});
            else if (event==='toggleMedia' && ['audio','video','screen'].includes(type)) peer.emit('mediaToggled',{callId,type,enabled:!!enabled,userId:from});
            else if ((caller && event==='restartOffer' && validDescription(description,'offer')) ||
                (!caller && event==='restartAnswer' && validDescription(description,'answer')) ||
                (!caller && event==='restartRequest')) peer.emit(event,{callId,senderId:from,description});
        });
    }
    on('disconnect',async ()=>{
        const calls = await Call.find({to:{$exists:true},$or:[{socket:socket.id},{answerer:socket.id}]}).lean();
        for (const call of calls) await ended(io,await Call.findOneAndDelete({_id:call._id, socket:call.socket}));
    });
}
async function deliverPendingDirectCalls(io,socket) {
    const userId = socket.userId;
    if (!socket.connected || !await User.exists({_id:userId,disableCalls:{$ne:true}})) return;
    const pending = await Call.find({to:userId,answerer:null,expiresAt:{$gt:new Date()}}).lean();
    for (const call of pending) {
        if (!socket.connected) break;
        if (await isBlocked(call.host,userId)) continue;
        if (!await Chat.exists({_id:call.chatId,isGroup:false,requestStatus:'accepted',participants:{$all:[call.host,userId],$size:2}})) continue;
        let callerInfo = call.callerInfo;
        if (!callerInfo) {
            const host = await User.findById(call.host).select('name username avatar').lean();
            if (!host) continue;
            callerInfo = {_id:String(host._id),name:host.name,username:host.username,avatar:host.avatar || ''};
        }
        if (!call.sfu && !call.offer) continue;
        await Call.updateOne({_id:call._id,answerer:null},{$set:{ringing:true}});
        socket.emit('incomingCall',{
            callerId:call.host,callerInfo,callId:call._id,
            offer:call.offer,managed:!!call.sfu,callType:call.kind,isGroupCall:false,
        });
        io.to(call.socket).emit('callRinging',{callId:call._id});
    }
}

module.exports = {bindDirectCalls,stopBetween,validCandidate,validDescription,deliverPendingDirectCalls};
