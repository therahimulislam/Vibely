const opaque = require('./opaque');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { io } = require('../../client/node_modules/socket.io-client');
const { start } = require('./fixture');
let app, alice, bob, a, b, chat, Message, Chat, User;
const sockets = [];
const wait = async (s, event) => (await once(s,event,{signal: AbortSignal.timeout(4000)}))[0];
async function request(path, token, body, method = body ? 'POST' : 'GET', expected = 200) {
    const res = await fetch(app.url + '/api/' + path, {
        method, headers: { 'Content-Type':'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(()=>({}));
    assert.equal(res.status, expected, path + ' ' + (data.error || res.status));
    return data;
}
async function connect(token, event='connect') {
    const s = io(app.url, { auth: { token }, forceNew:true, reconnection:false, transports:['websocket'] });
    sockets.push(s);
    await wait(s,event);
    return s;
}
async function login(name, deviceId = name) {
    return request('auth/login', null, { email: name+'@example.com', password:'test-pass', deviceId });
}
before(async () => {
    app = await start();
    ({ Message, Chat, User } = mongoose.models);
    for (const username of ['alice','bobby']) {
        await User.create({ username, name: username, email: username+'@example.com', password:'test-pass', isVerified:true });
    }
    alice = await login('alice');
    bob = await login('bobby');
    for (const account of [alice,bob]) {
        const {generateIdentity} = await import('../../client/src/utils/vault.js');
        const {publicKey} = await generateIdentity(account.user._id,'test fixture passphrase');
        await request('security/key', account.accessToken, {publicKey});
    }
    a = await connect(alice.accessToken);
    b = await connect(bob.accessToken);
    chat = await Chat.create({ participants: [alice.user._id, bob.user._id] });
});
after(async () => {
    for (const s of sockets) s.disconnect();
    if (app) await app.stop();
});
test('concurrent socket and HTTP sends share a durable ID, counters and receipts',async () => {
    const chatId = String(chat._id);
    const data = {chatId,...await opaque(chat)};
    const incoming=wait(b,'receiveMessage');
    const [socket, http] = await Promise.all([
        a.timeout(4000).emitWithAck('sendMessage',data),
        request('security/letters/'+chat.id,alice.accessToken,data,'POST',201),
    ]);
    const {message} = await incoming;
    assert.equal(message._id,http.message._id);
    assert.equal(socket.message._id,message._id);
    assert.equal(await Message.countDocuments({chatId}),1);
    assert.equal((await Chat.findById(chatId)).unreadCount.get(bob.user._id),1);
    const { chats } = await request('chats', bob.accessToken);
    assert.deepEqual(chats[0].unreadCount, { [bob.user._id]: 1 });
    assert.equal(message.status,'sent');
    const delivered = wait(a,'messageDelivered');
    b.emit('delivered',{chatId,messageIds:[message._id]});
    assert.equal((await delivered).messageId,message._id);
    const seen=wait(a,'messagesSeen');
    await request('messages/seen',bob.accessToken,{chatId,through:message._id},'PATCH');
    assert.deepEqual((await seen).ids,[message._id]);
    assert.equal((await Message.findById(message._id)).status,'seen');
    const conflict = await a.timeout(4000).emitWithAck('sendMessage',{...data,ciphertext:(await opaque(chat)).ciphertext});
    assert.equal(conflict.code,409);
});
test('a failed inbox update rolls back the message and retry commits once', async t => {
    const data = {chatId:chat.id,...await opaque(chat)};
    const fail = t.mock.method(Chat, 'updateOne', async () => { throw new Error('simulated write failure'); });
    const result = await a.timeout(4000).emitWithAck('sendMessage', data);
    fail.mock.restore();
    assert.equal(result.code, 500);
    assert.equal(await Message.countDocuments({clientMessageId:data.clientMessageId}), 0);
    const first = await a.timeout(4000).emitWithAck('sendMessage', data);
    const retry = await request('security/letters/'+chat.id, alice.accessToken, data, 'POST', 201);
    assert.equal(first.message._id, retry.message._id);
    assert.equal(await Message.countDocuments({clientMessageId:data.clientMessageId}), 1);
});

test('presence requires accepted, unblocked contacts and reciprocal permission', async () => {
    const { audience } = require('../src/services/privacy');
    const from = alice.user._id;
    const to = bob.user._id;
    assert.deepEqual(await audience(from), [to]);
    const offline = wait(a, 'onlineUsers');
    await request('users/privacy/presence', bob.accessToken, {hidePresence:true}, 'PUT');
    assert.deepEqual((await offline).userIds, []);
    assert.deepEqual(await audience(to), []);
    assert.deepEqual(await audience(from), []);
    await request('users/privacy/presence', bob.accessToken, {hidePresence:false}, 'PUT');
    const pending=await Chat.create({participants:[from, new mongoose.Types.ObjectId()],requestStatus:'pending'});
    const deny=wait(a,'callError');
    a.emit('callUser', {callId:crypto.randomUUID(),recipientId:String(pending.participants[1]),offer:{type:'offer'}});
    await deny;
    await Chat.findByIdAndDelete(pending._id);
});

test('simultaneous refresh requests preserve a valid device session', async () => {
    const tokens = await Promise.all([1,2].map(() => request('auth/refresh', null, { refreshToken:alice.refreshToken })));
    for (const token of tokens) {
        assert.equal((await request('auth/me',token.accessToken)).user._id,alice.user._id);
    }
});

test('revocation disconnects both tabs, preserves other devices and rejects refresh', async () => {
    const laptop=await login('alice','laptop');
    const s=await connect(laptop.accessToken), t=await connect(laptop.accessToken);
    const {sessions}=await request('auth/sessions',laptop.accessToken);
    const disconnected=Promise.all([wait(s,'disconnect'),wait(t,'disconnect')]);
    await request('auth/sessions/'+sessions.find(row=>row.isCurrent)._id,alice.accessToken,undefined,'DELETE');
    await disconnected;
    assert.equal(a.connected,true);
    await request('auth/refresh',null,{refreshToken:laptop.refreshToken},'POST',401);
    await request('auth/me',laptop.accessToken,undefined,'GET',401);
    await connect(laptop.accessToken,'connect_error');
});
test('losing the acknowledgement and reconnecting on another device does not double-count', async () => {
    const device = await login('alice', 'recovery');
    const first = await connect(device.accessToken);
    const data = {chatId:chat.id,...await opaque(chat)};
    const before = (await Chat.findById(chat._id)).unreadCount.get(bob.user._id);
    const echo = wait(a, 'messageSent');
    first.emit('sendMessage', data);
    const saved = await echo;
    first.disconnect();
    const next = await connect(device.accessToken);
    const retried = await next.timeout(4000).emitWithAck('sendMessage', data);
    assert.equal(retried.message._id, saved.message._id);
    assert.equal((await Chat.findById(chat._id)).unreadCount.get(bob.user._id), before + 1);
    next.disconnect();
});

test('an authenticated media grant is signed locally and bounded by message expiry', () => {
    const { cloudinary } = require('../src/config/cloudinary');
    cloudinary.config({cloud_name:'fixture', api_key:'fixture', api_secret:'fixture'});
    const { mediaGrant } = require('../src/services/cloudinaryService');
    const expiresAt = new Date(Date.now()+30000);
    const url = new URL(mediaGrant({ protectedMedia:true, publicId:'fixture', mediaFormat:'jpg', mediaResourceType:'image', expiresAt }));
    assert.equal(url.searchParams.get('type'), 'authenticated');
    assert.ok(url.searchParams.has('signature'));
    assert.equal(Number(url.searchParams.get('expires_at')), Math.floor(expiresAt.getTime()/1000));
});

test('view-once claims allow one simultaneous open and hide stored URLs from history', async () => {
    const media=await Message.create({senderId:alice.user._id, chatId:chat._id,type:'image',fileUrl:'https://example.invalid/fixture',viewOnce:{enabled:true}});
    const history=await request('messages/'+chat._id,bob.accessToken);
    assert.equal(history.messages.find(m=>m._id===String(media._id)).fileUrl,'');
    const open=()=>fetch(app.url+'/api/messages/'+media._id+'/view-once/open',{method:'POST',headers:{Authorization:'Bearer '+bob.accessToken}});
    const results=await Promise.all([open(),open()]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,410]);
    const receipts = async () => (await request('messages/'+media._id+'/info',alice.accessToken)).messageInfo.opened;
    assert.deepEqual(await receipts(), []);
    const displayed = () => request('messages/'+media._id+'/view-once/displayed',bob.accessToken,{},'POST',204);
    await displayed();
    const first = await receipts();
    assert.equal(first.length,1);
    assert.ok(Date.parse(first[0].viewedAt));
    await displayed();
    assert.deepEqual(await receipts(), first);
});
test('removed group members and expired sources lose access to history and derived content', async () => {
    const group=await Chat.create({isGroup:true, groupName:'Test',participants:[alice.user._id,bob.user._id]});
    const row=await Message.create({chatId:group._id,senderId:alice.user._id,text:'obsolete'});
    const reply=await Message.create({chatId:group._id,senderId:bob.user._id,text:'reply',replyTo:row._id});
    await Message.updateOne({_id:row._id},{$set:{expiresAt:new Date(0)}});
    const history=await request('messages/'+group._id,bob.accessToken);
    assert.equal(history.messages.length,1);
    assert.equal(history.messages[0]._id,String(reply._id));
    assert.equal(history.messages[0].replyTo.isDeleted,true);
    assert.equal(history.messages[0].replyTo.text,undefined);
    await Chat.updateOne({_id:group._id},{$pull:{participants:bob.user._id}});
    await request('messages/'+group._id,bob.accessToken,undefined,'GET',403);
    const result=await b.timeout(4000).emitWithAck('sendMessage',{chatId:String(group._id),text:'later',clientMessageId:crypto.randomUUID()});
    assert.equal(result.code,403);
});

test('call identity is server-derived, blocking prevents ringing and the report queue is restricted',async () => {
    const call={recipientId:bob.user._id,offer:{type:'offer'},callerInfo:{name:'other'},callId:crypto.randomUUID()};
    const ring=wait(b,'incomingCall');
    a.emit('callUser',call);
    assert.equal((await ring).callerInfo.name,'alice');
    await request('users/'+alice.user._id+'/block',bob.accessToken,{},'PUT');
    const failed=wait(a,'callError');
    a.emit('callUser',{...call,callId:crypto.randomUUID()});
    await failed;
    const denied=await a.timeout(4000).emitWithAck('sendMessage',{chatId:String(chat._id),text:'test',clientMessageId:crypto.randomUUID()});
    assert.equal(denied.code,400);
    assert.equal(denied.error,'Encrypted messages only');
    await request('users/'+alice.user._id+'/report',bob.accessToken,{reason:'test evidence'},'POST',201);
    await request('users/moderation/reports',alice.accessToken,undefined,'GET',403);
    process.env.REVIEWER_IDS=bob.user._id;
    const {reports}=await request('users/moderation/reports',bob.accessToken);
    assert.equal(reports[0].reason,'test evidence');
    await request('users/'+alice.user._id+'/block',bob.accessToken,undefined,'DELETE');
});
test('a blocked sender keeps their encrypted copies without delivery, even on replay or unblock',async t => {
    const id = chat.id, peer = bob.user._id;
    const inbox = async account => (await request('chats',account.accessToken)).chats.find(c=>c._id===id);
    const before = await inbox(bob);
    const events = [];
    const collect = data => events.push(data);
    b.on('receiveMessage',collect);
    a.on('blocksChanged',collect);
    t.after(()=>{ b.off('receiveMessage',collect); a.off('blocksChanged',collect); });
    const push = t.mock.method(require('../src/services/push'),'enqueue',async()=>{});
    const block = 'users/'+alice.user._id+'/block';
    const letters = 'security/letters/';
    const payload = {...await opaque(chat),inline:true};
    await request(block,bob.accessToken,{},'PUT');
    const {members} = await request('security/keys/'+id,alice.accessToken);
    assert.equal(members.length,2);
    const {message} = await request(letters+id,alice.accessToken,payload,'POST',201);
    const socket = await a.timeout(4000).emitWithAck('sendMessage',{chatId:id,...await opaque(chat),inline:true});
    assert.equal(socket.message.status,'sent');
    await request('messages/seen',alice.accessToken,{chatId:id,through:message._id},'PATCH');
    assert.equal(message.deletedFor,undefined);
    assert.equal(message.status,'sent');
    assert.equal((await inbox(alice)).lastMessage._id,socket.message._id);
    const previews = { ids:[socket.message._id], chatIds:[id] };
    assert.deepEqual(Object.keys((await request('security/previews',alice.accessToken,previews)).letters),previews.ids);
    assert.deepEqual((await request('security/previews',bob.accessToken,previews)).letters,{});
    assert.equal((await request(letters+message._id,alice.accessToken)).ciphertext,payload.ciphertext);
    await request(letters+id,bob.accessToken,{...await opaque(chat),inline:true},'POST',403);
    const scheduled = {...await opaque(chat),inline:true,scheduledFor:new Date(Date.now()+60000)};
    const {scheduledMessage} = await request(letters+id,alice.accessToken,scheduled,'POST',201);
    assert.equal(scheduledMessage.senderOnly,undefined);
    await request(block,bob.accessToken,undefined,'DELETE');
    await mongoose.models.ScheduledMessage.updateOne({_id:scheduledMessage._id},{$set:{scheduledFor:new Date(0)}});
    await require('../src/services/cronService').dispatchDueScheduledMessages(app.io);
    const delayed = await Message.findOne({clientMessageId:scheduled.clientMessageId});
    assert.equal(delayed.status,'sent');
    assert.equal((await request(letters+id,alice.accessToken,payload,'POST',201)).message._id,message._id);
    const ids = [message._id,socket.message._id,delayed.id];
    const after = await inbox(bob);
    assert.equal(after.senderPreviews,undefined);
    assert.equal(after.lastMessage?._id,before.lastMessage?._id);
    assert.deepEqual(after.unreadCount,before.unreadCount);
    assert.equal(after.updatedAt,before.updatedAt);
    assert.deepEqual((await request(letters+id+'/batch',bob.accessToken,{ids})).letters,{});
    await request(letters+message._id,bob.accessToken,undefined,'GET',404);
    const history = await request('messages/'+id,bob.accessToken);
    assert.equal(history.messages.some(row=>ids.includes(row._id)),false);
    await require('../src/services/messageDelivery').confirmDelivery(app.io,peer,id,ids);
    assert.equal(await Message.countDocuments({_id:{$in:ids},status:'sent'}),3);
    assert.equal(push.mock.callCount(),0);
    // A new message reaches the peer, with no inaccessible reply metadata.
    const next = wait(b,'receiveMessage');
    const fresh = await request(letters+id,alice.accessToken,{...await opaque(chat),replyTo:message._id},'POST',201);
    const result = await next;
    assert.equal(result.message._id,fresh.message._id);
    assert.equal(result.message.replyTo,null);
    assert.equal((await inbox(bob)).lastMessage.replyTo,undefined);
    await request('messages/seen',bob.accessToken,{chatId:id,through:fresh.message._id},'PATCH');
    assert.equal(await Message.countDocuments({_id:{$in:ids},status:'sent'}),3);
    assert.deepEqual(events.map(event=>event.message?._id),[fresh.message._id]);
});
test('concurrent schedulers publish one message and trigger one reminder', async () => {
    const {dispatchDueScheduledMessages,dispatchDueReminders}=require('../src/services/cronService');
    const {ScheduledMessage,Reminder}=mongoose.models;
    const payload = await opaque(chat);
    const {scheduledMessage} = await request('security/letters/'+chat.id,alice.accessToken,
        {...payload,scheduledFor:new Date(Date.now()+60000)},'POST',201);
    await ScheduledMessage.updateOne({_id:scheduledMessage._id},{$set:{scheduledFor:new Date(0)}});
    await Promise.all([dispatchDueScheduledMessages(app.io), dispatchDueScheduledMessages(app.io)]);
    const rows=await Message.find({clientMessageId:payload.clientMessageId});
    assert.equal(rows.length,1);
    await Reminder.create({userId:bob.user._id,messageId:rows[0]._id,remindAt:new Date(0)});
    const due=wait(b,'reminderDue');
    await Promise.all([dispatchDueReminders(app.io), dispatchDueReminders(app.io)]);
    assert.equal((await due).reminder.status,'triggered');
});
test('legacy plaintext drafts are rejected for both direct chats and groups', async () => {
    const group = await Chat.create({ isGroup:true, groupName:'Drafts', participants:[alice.user._id,bob.user._id] });
    const write = (chatId,text) => request('users/chat-draft',alice.accessToken,{chatId,text},'PUT',400);
    await Promise.all([write(group._id, 'a group'),write(chat._id, '$5 at the gate')]);
    const { user } = await request('auth/me',alice.accessToken);
    assert.deepEqual(user.preferences.chatDrafts, []);
});

async function planningGroup(enabled = true) {
    const group = await Chat.create({ isGroup: true, participants: [alice.user._id, bob.user._id],
        groupOwner: alice.user._id, groupName: 'Hiking', plansEnabled: enabled });
    const cache = new Map();
    const call = async (person, body, expected) => {
        const payload = body && {...body};
        for (const field of ['title','location']) if (payload?.[field]) {
            const key = person.user._id + field + body[field];
            if (!cache.has(key)) cache.set(key, 'vibely-plan-v1:' + JSON.stringify({
                ...await opaque(group), sender:person.user._id,
            }));
            payload[field] = cache.get(key);
        }
        return request('planning/' + group._id, person.accessToken, payload, body ? 'POST' : 'GET', expected);
    };
    const create = { action: 'create', title: 'Sunrise', location: 'Gate 2', timeZone: 'Asia/Kolkata',
        startsAt: new Date(Date.now() + 7200000).toISOString() };
    return { group, call, create };
}

test('group opt-in, concurrent responses and versioned plan changes', async () => {
    const { group, call, create } = await planningGroup(false);
    await request('planning/' + chat._id, alice.accessToken, {action:'enable'}, 'POST', 404);
    await call(bob, { action: 'enable' }, 403);
    await call(alice, create, 403);
    await call(alice, {action:'enable'});
    const { plan } = await call(alice, create);
    await call(bob, create, 409);
    const {id, revision, version} = plan;
    const edit = { ...create, action:'edit', id, revision, title:'Sunrise walk' };
    await call(bob, edit, 403);
    const vote = {action:'rsvp', choice:'going', id, version};
    await Promise.all([call(alice, vote), call(bob, vote)]);
    const quiet = await call(alice, edit);
    assert.equal(quiet.plan.version, version);
    assert.equal(quiet.events[0].quiet, false);
    assert.equal(Object.keys(quiet.plan.responses).length, 2);
    await call(alice, edit, 409);
    await call(bob, { action:'reminder', minutes:30, id, version });
    assert.equal((await call(alice)).reminder, 0);
    const moved = await call(alice, {...edit, revision:2, location:'Gate 3'});
    assert.equal(moved.plan.version, 2);
    assert.equal(moved.events[0].previous.location, plan.location);
    assert.equal(moved.events[0].previous.version, 1);
    assert.equal(moved.events[0].version, 2);
    assert.equal(moved.plan.responses[bob.user._id].version, 1);
    assert.equal((await call(bob)).reminder, 0);
    await call(bob, vote, 409);
    await call(bob, {...vote,version:2,choice:'maybe'});
    assert.equal((await call(alice)).plan.responses[bob.user._id].choice, 'maybe');
    assert.equal((await Chat.findById(group._id).lean()).planning, undefined);
    await call(alice, { action:'cancel', id, revision:3 });
    assert.equal((await call(bob)).plan, null);
});

test('catch up separates review, decisions, message visibility and directed questions', async () => {
    const {group, call, create} = await planningGroup();
    const make = (text, extra) => Message.create({chatId:group._id, senderId:alice.user._id, text, ...extra});
    const q = await make('Hey @bobby, coming?');
    await make('@bobbytwo, joining?');
    await make('Everyone ready?');
    const hidden = await make('@bobby private?', {deletedFor:[bob.user._id]});
    const once = await make('secret', { viewOnce:{enabled:true} });
    for (const sourceId of [hidden.id, once.id, chat.id]) await call(bob, {...create, sourceId}, 410);
    const { decisions } = await call(alice, {action:'decide', title:'Bring film', sourceId:q.id});
    const {id, revision} = decisions[0];
    const recap = await call(bob);
    assert.deepEqual(recap.questions.map(row => row._id), [q.id]);
    assert.equal(recap.events[0].sourceId, q.id);
    await call(bob, {action:'reopen', id, revision}, 403);
    await call(alice, {action:'reopen', id, revision});
    await call(alice, {action:'revise', id, revision, title:'New'}, 409);
    const changed = await call(alice, {action:'revise', id, revision:2, title:'Bring two rolls'});
    assert.equal(changed.events[0].previous.title, decisions[0].title);
    await call(bob, {action:'review', through:recap.seq});
    assert.equal((await call(bob)).reviewed, 1);
    assert.equal((await call(alice)).reviewed, 0);
    assert.equal((await Message.findById(q.id)).status,'sent');
    await make('Yes', {senderId:bob.user._id, replyTo:q._id});
    assert.equal((await call(bob)).questions.length, 0);
    await Message.updateOne({_id:q.id}, {$set:{isDeleted:true}});
    assert.equal((await call(bob)).decisions[0].sourceId, null);
});

test('reminders are private, claimed once, cancelled on closure and inaccessible after removal', async () => {
    const { dispatchReminders } = require('../src/services/planning');
    const { group, call, create } = await planningGroup();
    const { plan } = await call(bob, create);
    const reminder = {action:'reminder', minutes:30, id:plan.id, version:plan.version};
    await call(bob, reminder);
    const due = new Date(Date.parse(plan.startsAt) - 60000);
    const events = [];
    const server = { to: room => ({ emit: (name, payload) => events.push({room,name,payload}) }) };
    await Promise.all([dispatchReminders(server,due),dispatchReminders(server,due)]);
    assert.deepEqual(events, [{room:'user:'+bob.user._id,name:'planReminder',payload:{chatId:group.id}}]);
    await call(bob, reminder);
    await request('chats/'+group.id+'/members/'+bob.user._id,alice.accessToken,undefined,'DELETE');
    await call(bob, undefined, 404);
    await call(bob, reminder, 404);
    await call(alice, reminder);
    await call(alice, {action:'complete', id:plan.id, revision:plan.revision});
    await dispatchReminders(server,due);
    assert.equal(events.length, 1);
    assert.equal((await call(alice)).events[0].kind,'completed');
});

test('linked plans recheck sources and private follows alert only on significant edits', async () => {
    const { group, call, create } = await planningGroup();
    const source = await Message.create({chatId:group._id, senderId:alice.user._id, text:'Meet outside?'});
    const expiring = await Message.create({chatId:group._id, senderId:alice.user._id, text:'Not for linking',
        expiresAt: new Date(Date.now()+30000)});
    await call(alice, {...create,sourceId:expiring.id}, 410);
    const { plan } = await call(alice, {...create,sourceId:source.id});
    const reminder = {action:'reminder', minutes:30, id:plan.id, version:plan.version};
    await call(bob, reminder);
    await call(alice, reminder);
    await request('messages/'+source.id+'?type=me', bob.accessToken, undefined, 'DELETE');
    const hidden = await call(bob);
    assert.equal(hidden.reminder, 0);
    assert.equal(hidden.plan.canRemind, false);
    assert.equal(hidden.plan.sourceId, null);
    assert.equal((await call(alice)).reminder, 30);
    await call(bob, reminder, 410);
    await request('messages/'+source.id+'?type=everyone', alice.accessToken, undefined, 'DELETE');
    assert.equal((await Chat.findById(group.id).select('+planning')).planning.reminders.length, 0);
    await call(bob, {action:'follow', id:plan.id, enabled:true});
    assert.equal((await call(alice)).following, false);
    const alerts = [];
    const server = {to:room=>({emit:(event, payload) => {
        if (event === 'followedPlanChanged') alerts.push([room,payload]);
    }})};
    const { planning } = require('../src/services/planning');
    const edit = {...create, action:'edit', id:plan.id, revision:1, location:plan.location,
        title:'vibely-plan-v1:' + JSON.stringify({...await opaque(group),sender:alice.user._id})};
    await planning(group.id, alice.user, edit, server);
    assert.equal(alerts.length, 1);
    alerts.length = 0;
    await planning(group.id, alice.user, {...edit, revision:2, startsAt:new Date(Date.now()+3600000).toISOString()},server);
    assert.deepEqual(alerts, [['user:'+bob.user._id, {chatId:group.id}]]);
    await call(bob, {action:'follow', id:plan.id, enabled:false});
    await planning(group.id, alice.user, {...edit, action:'cancel', revision:3}, server);
    assert.equal(alerts.length, 1);
});

test('expired reset codes cannot change the password', async () => {
    const email = 'alice@example.com';
    await request('auth/forgot-password', null, {email});
    for (let i=0; i<40 && !app.codes.has(email); i++) await new Promise(resolve => setTimeout(resolve,10));
    const otp = app.codes.get(email);
    assert.match(otp,/^\d{6}$/);
    await User.updateOne({email}, {$set:{resetOtpExpiry:new Date(0)}});
    await request('auth/reset-password', null, {email, otp, newPassword:'new-password1'}, 'POST', 400);
    assert.equal(a.connected,true);
});

test('password recovery is generic, single-use, and ends all sessions',async () => {
    const email='bobby@example.com';
    const one=await request('auth/forgot-password',null,{email});
    const two=await request('auth/forgot-password',null,{email:'unknown@example.com'});
    assert.deepEqual(one,two);
    for(let i=0;i<20 && !app.codes.has(email);i++) await new Promise(resolve=>setTimeout(resolve,10));
    const otp=app.codes.get(email);
    assert.match(otp,/^\d{6}$/);
    assert.notEqual((await User.findOne({email}).select('+resetOtp')).resetOtp, otp);
    const disconnected=wait(b,'disconnect');
    const payload={email,otp,newPassword:'new-password1'};
    await request('auth/reset-password',null,payload);
    await disconnected;
    await request('auth/reset-password',null,payload,'POST',400);
    assert.equal(a.connected,true);
});

test('parallel attachment retries share one message and reject changed ciphertext', async () => {
    const data = await opaque(chat);
    const upload = (body,expected=201) => request('security/letters/'+chat.id,alice.accessToken,body,'POST',expected);
    const [first,second] = await Promise.all([upload(data),upload(data)]);
    assert.equal(first.message._id, second.message._id);
    assert.equal(await Message.countDocuments({clientMessageId:data.clientMessageId}),1);
    await upload({...data,ciphertext:(await opaque(chat)).ciphertext},409);
    await request('messages/send',alice.accessToken,{chatId:chat.id,text:'plaintext'},'POST',400);
});

test('search pages with tied timestamps and nearby context respect visibility', async () => {
    const chatId = String(chat._id);
    const createdAt = new Date();
    const rows = await Message.insertMany(['a', 'b', 'c', 'd', 'e'].map((label, i) => ({
        chatId, senderId: alice.user._id, text: 'page-' + label, createdAt,
        deletedFor: i === 3 ? [alice.user._id] : [], isDeleted: i === 4,
    })));
    const path = 'messages/' + chatId;
    const search = path + '/search?query=page-&limit=2';
    const page = await request(search, alice.accessToken);
    assert.deepEqual(page.results.map(m => m.text), ['page-c', 'page-b']);
    const rest = await request(search + '&before=' + page.next, alice.accessToken);
    assert.deepEqual(rest.results.map(m => m.text), ['page-a']);
    assert.equal(rest.next, null);
    const context = await request(path + '/context/' + rows[1]._id, alice.accessToken);
    assert.deepEqual(context.messages.filter(m => m.text.startsWith('page-')).map(m => m.text), ['page-a', 'page-b', 'page-c']);
    await request(path + '/context/' + rows[3]._id, alice.accessToken, undefined, 'GET', 404);
    const separate = await Chat.create({ isGroup:true, groupName:'Private', participants:[bob.user._id] });
    await request('messages/' + separate._id + '/context/' + rows[0]._id, alice.accessToken, undefined, 'GET', 403);
});
test('new sessions last 30 days and renewal cannot extend their original deadline', async t => {
    const { verifyAccessToken, verifyRefreshToken } = require('../src/services/tokenService');
    const refresh = verifyRefreshToken(alice.refreshToken);
    const access = verifyAccessToken(alice.accessToken);
    assert.equal(refresh.exp - refresh.iat, 30 * 86400);
    assert.equal(access.exp - access.iat, 15 * 60);

    const { refreshAccessToken } = require('../src/services/authService');
    const clock = t.mock.method(Date, 'now', () => (refresh.exp - 45) * 1000);
    try {
        const renewed = await refreshAccessToken(alice.refreshToken);
        assert.equal(verifyAccessToken(renewed.accessToken).exp, refresh.exp);
        clock.mock.mockImplementation(() => refresh.exp * 1000);
        assert.throws(() => verifyAccessToken(renewed.accessToken), { name: 'TokenExpiredError' });
        await assert.rejects(refreshAccessToken(alice.refreshToken), { name: 'TokenExpiredError' });
    } finally {
        clock.mock.restore();
    }
});

test('accounts keep at most 5 active devices and evict the oldest inactive session', async () => {
    const authService = require('../src/services/authService');
    const email = 'five-limit@example.com';
    await User.create({ username: 'fivelimit', name: 'Five Limit', email, password: 'test-pass', isVerified: true });
    const logins = [];
    for (let i = 1; i <= 5; i++) {
        const res = await authService.login(email, 'test-pass', '127.0.0.1', 'Chrome', 'dev-' + i, {});
        logins.push(res);
        // Space out lastActive deterministically so dev-1 is strictly the oldest.
        await User.updateOne(
            { email, 'sessions.deviceId': 'dev-' + i },
            { $set: { 'sessions.$.lastActive': new Date(Date.now() - (6 - i) * 60_000) } }
        );
    }
    const before = await request('auth/sessions', logins[4].accessToken);
    assert.equal(before.sessions.length, 5);

    // 6th distinct device evicts dev-1 (oldest inactive session).
    const sixth = await authService.login(email, 'test-pass', '127.0.0.1', 'Chrome', 'dev-6', {});
    assert.equal(sixth.evictedSessionIds.length, 1);
    const after = await request('auth/sessions', sixth.accessToken);
    assert.equal(after.sessions.length, 5);
    assert.equal(after.sessions[0].isCurrent, true);
    await request('auth/sessions', logins[0].accessToken, undefined, 'GET', 401);
    await request('auth/refresh', null, { refreshToken: logins[0].refreshToken }, 'POST', 401);
    await request('auth/sessions', logins[1].accessToken, undefined, 'GET', 200);

    // Re-logging in on an existing device does not evict anyone.
    const repeat = await authService.login(email, 'test-pass', '127.0.0.1', 'Chrome', 'dev-2', {});
    assert.equal(repeat.evictedSessionIds.length, 0);
    const afterRepeat = await request('auth/sessions', repeat.accessToken);
    assert.equal(afterRepeat.sessions.length, 5);
    await request('auth/sessions', sixth.accessToken, undefined, 'GET', 200);
});

test('signup and password reset require eight characters and a number', async () => {
    const email = 'password-check@example.com';
    for (const [password, reason] of [['short12', /8 characters/], ['abcdefgh', /number/]]) {
        const signup = await request('auth/signup', null,
            { name: 'Sam Lee', email, password, termsAccepted: true }, 'POST', 400);
        assert.match(signup.errors[0], reason);
        const reset = await request('auth/reset-password', null,
            { email, otp: '123456', newPassword: password }, 'POST', 400);
        assert.match(reset.errors[0], reason);
    }
    assert.equal(await User.exists({ email }), null);
    assert.equal(app.codes.has(email), false);
});

test('signup requires explicit agreement before creating a user or sending a code', async () => {
    const body = { name: 'Sam Lee', email: 'sam@example.com', password: 'fixture1' };
    for (const termsAccepted of [undefined, false, 'true']) {
        const response = await request('auth/signup', null, { ...body, termsAccepted }, 'POST', 400);
        assert.match(response.error, /Terms and Conditions/);
    }
    assert.equal(await User.exists({ email: body.email }), null);
    assert.equal(app.codes.has(body.email), false);
    await request('auth/signup', null, { ...body, termsAccepted: true }, 'POST', 201);
    const user = await User.findOne({ email: body.email }).select('+termsConsent');
    assert.equal(user.termsConsent.version, '1.0');
    assert.ok(user.termsConsent.acceptedAt instanceof Date);
    const verified = await request('auth/verify-otp', null, { email: body.email, otp: app.codes.get(body.email) });
    assert.equal(verified.user.termsConsent, undefined);
    assert.ok(verified.refreshToken);
});

test('Google requires consent for account creation and keeps subsequent sign-ins simple', async t => {
    const { OAuth2Client } = require('google-auth-library');
    const email = 'nina@example.com';
    const previous = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = 'fixture';
    t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({
        getPayload: () => ({ sub: 'fixture-nina', email, name: 'Nina Lee' }),
    }));
    try {
        const body = { credential: 'fixture', deviceId: 'fixture' };
        const denied = await request('auth/google', null, body, 'POST', 400);
        assert.equal(denied.code, 'TERMS_REQUIRED');
        assert.equal(await User.exists({ email }), null);
        const created = await request('auth/google', null, { ...body, termsAccepted: true });
        assert.equal(created.user.termsConsent, undefined);
        const user = await User.findOne({ email }).select('+termsConsent');
        assert.equal(user.termsConsent.version, '1.0');
        const existing = await request('auth/google', null, body);
        assert.equal(existing.user._id, created.user._id);
    } finally {
        process.env.GOOGLE_CLIENT_ID = previous;
    }
});
