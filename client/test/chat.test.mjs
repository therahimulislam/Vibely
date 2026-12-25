import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envFile: false, logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const load = async path => (await vite.ssrLoadModule('/src/' + path + '.js')).default;
const api = await load('api/axios');
const auth = await load('store/useAuthStore');
const store = await load('store/useChatStore');
const state = store.getState;
const A = { _id: 'A' }, B = { _id: 'B' };
const message = (chatId, id = chatId) => ({ _id: id, chatId, senderId: 'peer', createdAt: '2026-12-17' });
let pending;
beforeEach(() => {
    state().clearCachedHistory();
    store.setState(store.getInitialState(), true);
    auth.setState({ user: { _id: 'me' }, isAuthenticated: true });
    store.setState({ chats: [A,B] });
    pending = [];
    // Deliberately ignore AbortSignal to exercise the stale response guard.
    api.get = url => new Promise(resolve => pending.push((...rows) => resolve({
        data: { messages: rows, scheduledMessages: rows, pinnedMessages: rows, results: rows, pagination: { hasMore: true } },
    })));
});
const loadChat = chat => {
    const done = state().setActiveChat(chat);
    const requests = pending.splice(0);
    return async (...items) => {
        requests.forEach(resolve => resolve(...items));
        await done;
    };
};

test('late A results cannot change B history, pins or schedule', async () => {
    const a = loadChat(A), b = loadChat(B);
    await b(message('B'));
    await a(message('A'));
    for (const key of ['messages','pinnedMessages','scheduledMessages']) {
        assert.deepEqual(state()[key].map(m => m.chatId), ['B']);
    }
});
test('A → B → A drops stale pages and searches, including same chat', async () => {
    await loadChat(A)(message('A'));
    const page = state().loadMoreMessages(), search = state().searchChatMessages('A');
    const stale = pending.splice(0);
    await loadChat(B)();
    await loadChat(A)(message('A','fresh'));
    stale.forEach(resolve => resolve(message('A','stale')));
    await Promise.all([page,search]);
    assert.deepEqual(state().messages.map(m => m._id), ['fresh']);
    assert.deepEqual(state().messageSearchResults, []);
});
test('warm chat paint excludes short-lived data, reconciles stale rows and respects logout', async () => {
    await loadChat(A)(message('A','old'),message('A','remove'),
        {...message('A','secret'),viewOnce:{enabled:true}}, {...message('A','timed'),expiresAt:'2099-01-01'},
        {...message('A','sealed'),type:'sealed'}, {...message('A','envelope'),privateEnvelope:{}},
        {...message('A','quoted'),replyTo:{...message('A','once'),viewOnce:{enabled:true}}});
    await loadChat(B)();
    state().removeMessage('remove');
    const refresh = loadChat(A);
    assert.deepEqual(state().messages.map(m=>m._id),['old']);
    state().addMessage(message('A','live'));
    await refresh(message('A','fresh'));
    assert.deepEqual(state().messages.map(m=>m._id).sort(),['fresh','live']);
    auth.setState({user:{_id:'another'}});
    const newUser = loadChat(A);
    assert.equal(state().messages.length,0);
    await newUser();
});

test('warm inline history only reuses verified in-memory messages, never view-once or expiring rows', async () => {
    const {primeChat, evictDecryptedMessage} = await vite.ssrLoadModule('/src/utils/privateChat.js');
    const row = {...message('A','first'),type:'sealed',senderId:'me',inlineEncrypted:true};
    const timed = {...row,_id:'timed',expiresAt:'2099-01-01'};
    primeChat(row,{text:'private'});
    primeChat(timed,{text:'short lived'});
    await loadChat(A)(row,timed,{...row,_id:'once',viewOnce:{enabled:true}},{...row,_id:'unopened'});
    await loadChat(B)();
    const refresh = loadChat(A);
    assert.deepEqual(state().messages,[row]);
    await refresh(row);
    await loadChat(B)();
    evictDecryptedMessage(row._id);
    const cold = loadChat(A);
    assert.deepEqual(state().messages,[]);
    await cold();
});

test('recent chat pages expire, stay bounded and invalidate after membership changes', async () => {
    const now = Date.now;
    const clock = now();
    try {
        Date.now = () => clock;
        const group = { ...A, participants:[{_id:'me'},{_id:'peer'}] };
        await loadChat(group)(message('A','personal'));
        let refresh = loadChat({...group,participants:[{_id:'me'}]});
        assert.equal(state().messages.length,0);
        await refresh();
        await loadChat(A)(message('A','expired'));
        Date.now = () => clock + 180001;
        refresh = loadChat(A);
        assert.equal(state().messages.length,0);
        await refresh(message('A','oldest'));
        for (let i=0; i<12; i++) {
            const id='chat'+i;
            await loadChat({_id:id})(message(id));
        }
        refresh = loadChat(A);
        assert.equal(state().messages.length,0);
        await refresh(message('A'));
        auth.setState({user:{_id:'me',blockedUsers:['peer']}});
        refresh=loadChat(A);
        assert.equal(state().messages.length,0);
        await refresh();
    } finally {Date.now=now;}
});

test('duplicate background event adds only one unread', async () => {
    await loadChat(B)();
    state().addMessage(message('A'));
    state().addMessage(message('A'));
    assert.equal(state().chats.find(c=>c._id==='A').unreadCount.me,1);
});
test('the first page merges a concurrent live message once', async () => {
    const finish = loadChat(A);
    state().addMessage(message('A','live'));
    await finish(message('A','old'));
    assert.deepEqual(state().messages.map(m=>m._id).sort(),['live','old']);
});
test('logout invalidates pending reads and clears the previous account', async () => {
    const a = loadChat(A);
    auth.setState({user:null,isAuthenticated:false});
    await a(message('A'));
    assert.deepEqual(state().messages,[]);
    assert.deepEqual(state().chats,[]);
});

test('late delivery acknowledgements never downgrade seen messages or other chats', async () => {
    await loadChat(A)(message('A','first'));
    state().applyReceipt('A',['first'],'seen');
    state().applyReceipt('A',['first'],'delivered');
    assert.equal(state().messages[0].status,'seen');
    await loadChat(B)(message('B','second'));
    state().applyReceipt('A',['first'],'seen');
    assert.equal(state().messages[0].status,undefined);
});

test('offline text keeps one ID across disconnect, retry and duplicate confirmation', async () => {
    const queue = await load('store/useOutbox');
    await loadChat(A)();
    const outbox = queue.getState;
    const ids = [];
    let confirm;
    const socket = { connected:true };
    api.post = (url, payload) => {
        assert.equal(url, '/security/letters/A');
        assert.equal(payload.text, undefined);
        assert.equal(payload.ciphertext, 'encrypted fixture');
        ids.push(payload.clientMessageId);
        return new Promise(resolve => { confirm = data => resolve({data}); });
    };
    outbox().enqueue({chatId:'A',text:'test'});
    // Resume after encryption, before delivery was confirmed.
    const item = outbox().items[0];
    queue.setState({items:[{...item, envelope:{
        clientMessageId:item.payload.clientMessageId, ciphertext:'encrypted fixture',
    }}]});
    assert.equal(outbox().items[0].state,'queued');
    outbox().connect(socket);
    assert.equal(outbox().items[0].state,'sending');
    outbox().disconnect();
    outbox().connect(socket);
    confirm({error:'Unconfirmed'});
    await new Promise(setImmediate);
    assert.equal(outbox().items[0].state,'failed');
    outbox().retry(ids[0]);
    const row={...message('A','saved'),senderId:'me'};
    state().addMessage(row);
    confirm({message:row});
    await new Promise(setImmediate);
    assert.equal(ids.length,3);
    assert.equal(new Set(ids).size,1);
    assert.equal(outbox().items.length,0);
    assert.equal(state().messages.length,1);
    outbox().disconnect();
    outbox().enqueue({chatId:'A',text:'clear me'});
    auth.setState({user:null,isAuthenticated:false});
    assert.equal(outbox().items.length,0);
});

test('deletion clears the preview, the reply target and an in-flight quoted excerpt', async () => {
    const finish = loadChat(A);
    const row = { ...message('A','source'), text:'gone', fileUrl:'private' };
    state().addMessage(row);
    state().setReplyingTo(row);
    state().removeMessage(row._id, 'me');
    await finish(row, { ...message('A','quote'), replyTo:row });
    assert.equal(state().messages.length,1);
    assert.equal(state().messages[0].replyTo.text,undefined);
    assert.equal(state().messages[0].replyTo.fileUrl,undefined);
    assert.equal(state().replyingTo,null);
    assert.equal(state().activeChat.lastMessage,null);
});

test('an older inbox response cannot erase a concurrent unread', async () => {
    const calls=[];
    api.get=() => new Promise(resolve => calls.push(chats => resolve({data:{chats}})));
    const fetching=state().fetchChats();
    state().addMessage(message('A','new'));
    calls.shift()([A,B]);
    await new Promise(setImmediate);
    calls.shift()([{...A,lastMessage:message('A','new'),unreadCount:{me:1}},B]);
    await fetching;
    assert.equal(state().chats[0].unreadCount.me,1);
    assert.equal(state().chats[0].lastMessage._id,'new');
});

test('encrypted queue restores after a reload and clears at logout', {timeout:4000}, async t => {
    const queue = await load('store/useOutbox');
    const saved = new Map();
    const { promise, resolve } = Promise.withResolvers();
    for (const [name, value] of Object.entries({
        localStorage: {getItem: () => 'fixture-session'},
        sessionStorage: {
            setItem: (k,v) => { saved.set(k,v); resolve([k,v]); },
            getItem: k => saved.get(k),
            removeItem: k => saved.delete(k),
        },
    })) {
        const original = Object.getOwnPropertyDescriptor(globalThis,name);
        Object.defineProperty(globalThis,name,{ configurable:true, value });
        t.after(() => {
            if (original) Object.defineProperty(globalThis,name,original);
            else delete globalThis[name];
        });
    }
    queue.getState().enqueue({chatId:'A',text:'private fixture'});
    const [key, ciphertext] = await promise;
    assert.equal(ciphertext.includes('private fixture'),false);
    const id=queue.getState().items[0].payload.clientMessageId;
    auth.setState({user:null,isAuthenticated:false});
    assert.equal(saved.size,0);
    saved.set(key,ciphertext);
    const restored = Promise.withResolvers();
    const unsubscribe = queue.subscribe(state=>{ if(state.items.length) restored.resolve(state.items[0]); });
    auth.setState({user:{_id:'me'},isAuthenticated:true});
    const row=await restored.promise;
    unsubscribe();
    assert.equal(row.payload.clientMessageId,id);
    assert.equal(row.payload.text,'private fixture');
    auth.setState({user:null,isAuthenticated:false});
    assert.equal(saved.size,0);
});

test('mention completion respects caret position, whitespace and email addresses', async () => {
    const { mentionAt } = await vite.ssrLoadModule('/src/utils/conversation.js');
    assert.deepEqual(mentionAt('Hi @mira here', 6), { start: 3, end: 8, query: 'mi' });
    assert.equal(mentionAt('hi@mira', 7), null);
    assert.equal(mentionAt('Hi @Mira ', 9), null);
    assert.equal(mentionAt('Line\n@', 6).query, '');
});

test('voice envelopes preserve peaks and durations use finite time', async () => {
    const { waveform, formatDuration } = await vite.ssrLoadModule('/src/utils/conversation.js');
    assert.deepEqual(waveform([1, 50, 40, 20, 220, 5], 3), [50, 40, 100]);
    assert.deepEqual(waveform([42], 3), [42, 42, 42]);
    assert.equal(formatDuration(Infinity), '0:00');
    assert.equal(formatDuration(61.99), '1:01');
});

test('search highlights literal symbols and uses the local calendar day', async () => {
    const { dateBoundary, splitMatch } = await vite.ssrLoadModule('/src/utils/conversation.js');
    assert.deepEqual(splitMatch('Find [a+b] soon', '[A+B]'), ['Find ', '[a+b]', ' soon']);
    assert.equal(new Date(dateBoundary('2026-12-18')).getHours(), 0);
    assert.equal(new Date(dateBoundary('2026-12-18', true)).getHours(), 23);
});

test('plan times preserve half-hour offsets and handle skipped or repeated wall times', async () => {
    const { instants, wallTime } = await vite.ssrLoadModule('/src/utils/plans.js');
    const instant = '2027-01-03T02:30:00.000Z';
    assert.equal(wallTime(instant, 'Asia/Kolkata'), '2027-01-03T08:00');
    assert.deepEqual(instants('2027-01-03T08:00', 'Asia/Kolkata'), [instant]);
    assert.deepEqual(instants('2026-03-08T02:30', 'America/New_York'), []);
    assert.deepEqual(instants('2026-11-01T01:30', 'America/New_York'), [
        '2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z',
    ]);
});

test('only current RSVPs count, even after several changes', async () => {
    const { attendance } = await vite.ssrLoadModule('/src/utils/plans.js');
    const plan = { version: 3, responses: {
        a: {version:1, choice:'going'}, b: {version:3, choice:'maybe'}, c: {version:3, choice:'going'},
    }};
    const result = attendance(plan, 'a');
    assert.deepEqual(result.groups, {going:['c'], maybe:['b'], no:[], pending:['a']});
    assert.equal(result.reconfirm, true);
    assert.equal(result.choice, null);
    assert.equal(attendance(plan, 'b').choice, 'maybe');
    assert.equal(attendance(plan, 'd').reconfirm, false);
});

test('reconfirmation compares with the version each attendee answered', async () => {
    const { previousDetails } = await vite.ssrLoadModule('/src/utils/plans.js');
    const plan = {id:'walk', version:3, responses:{a:{version:1}, b:{version:2}, c:{version:3}}};
    const events = [
        {id:'walk',version:3,previous:{version:3,location:'Roof'}},
        {id:'walk',version:3,previous:{version:2,location:'Cafe'}},
        {id:'walk',version:2,previous:{version:1,location:'Gate 2'}},
    ];
    assert.equal(previousDetails(plan,'a',events).location,'Gate 2');
    assert.equal(previousDetails(plan,'b',events).location,'Cafe');
    assert.equal(previousDetails(plan,'c',events),null);
    assert.equal(previousDetails(plan,'a',[]),null);
});

test('linked browsers read earlier attachments and retain their own keys for new messages', async () => {
    const {createKeyPair,identityFromBytes,pack,seal,unseal,shareHistoryKey,receiveHistoryKey} =
        await vite.ssrLoadModule('/src/utils/vault.js');
    const generate = async uid => identityFromBytes(uid,(await createKeyPair()).privateKey);
    const profile = device => ({id:device.uid,keyId:device.keyId,publicKey:pack(device.key.toPublic().write())});
    const [phone,laptop,tablet,sender] = await Promise.all(['alice','alice','alice','bob'].map(generate));
    const author = profile(sender), primary = profile(phone);
    const send = async member => ({chatId:'chat',author,...await seal(sender,'chat',[author,member],
        'Photo',new File(['photo bytes'],'test.png',{type:'image/png'}))});
    const read = (device,message) => unseal(device,message,{...message,senderId:author.id},{attachmentBlob:true});
    const old = await send(primary);
    await assert.rejects(read(laptop,old),{code:'HISTORY_LINK_REQUIRED'});
    const recent = await send({...primary,deviceKeys:[profile(laptop)]});
    assert.equal((await read(laptop,recent)).text,'Photo');
    const link = async (source,target) => {
        const id = crypto.randomUUID();
        const reply = await shareHistoryKey(source,{...profile(target),id});
        await assert.rejects(receiveHistoryKey(target,primary,{id:'different',reply}));
        await assert.rejects(receiveHistoryKey({...target,uid:'bob'},primary,{id,reply}));
        await assert.rejects(receiveHistoryKey(sender,primary,{id,reply}));
        await assert.rejects(receiveHistoryKey(target,author,{id,reply}));
        target.history = await receiveHistoryKey(target,primary,{id,reply});
        assert.equal(await (await read(target,old)).file.blob.text(),'photo bytes');
    };
    await link(phone,laptop);
    await link(laptop.history,tablet);
    assert.equal((await read(tablet,recent)).text,'Photo');
});

test('key backups are bound to one account, passphrase and authenticated file', async () => {
    const {wrap, unwrap}=await vite.ssrLoadModule('/src/utils/vault.js');
    const data={privateKey:'fictional private key bytes'};
    const secret='a unique passphrase for tests';
    const backup=await wrap('alice',secret,data);
    assert.notEqual(backup,await wrap('alice',secret,data));
    assert.equal(backup.includes('fictional'),false);
    assert.deepEqual(await unwrap('alice',secret,backup),data);
    await assert.rejects(unwrap('bob',secret,backup));
    await assert.rejects(unwrap('alice','incorrect password',backup));
    const damaged=JSON.parse(backup);
    damaged.data=(damaged.data[0]==='a'?'b':'a')+damaged.data.slice(1);
    await assert.rejects(unwrap('alice',secret,JSON.stringify(damaged)));
});

test('the service worker ignores untrusted notification text and links',async()=>{
    const {readFile}=await import('node:fs/promises');
    const {runInNewContext}=await import('node:vm');
    const worker=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
    const handlers={}, notifications=[];
    let opened;
    const self={addEventListener:(event,handler)=>{handlers[event]=handler;},
        registration:{showNotification:(title,options)=>notifications.push({title,...options})},
        clients:{matchAll:async()=>[],openWindow:async url=>{opened=url;}}};
    runInNewContext(worker,{self});
    let ready;
    const event={data:{json:()=>({body:'secret',silent:true,url:'https://example.com/'})},
        notification:{close:()=>{}},waitUntil:promise=>{ready=promise;}};
    handlers.push(event);
    await ready;
    assert.equal(notifications[0].body,'You have a new message.');
    assert.equal(notifications[0].silent,true);
    handlers.notificationclick(event);
    await ready;
    assert.equal(opened,'/');
});

test('the service worker shows an incoming call alert for call pushes', async () => {
    const { readFile } = await import('node:fs/promises');
    const { runInNewContext } = await import('node:vm');
    const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
    const handlers = {}, notifications = [];
    const self = {
        addEventListener: (event, handler) => { handlers[event] = handler; },
        registration: { showNotification: (title, options) => notifications.push({ title, ...options }) },
        clients: { matchAll: async () => [], openWindow: async () => {} },
    };
    runInNewContext(worker, { self });
    let ready;
    handlers.push({
        data: { json: () => ({ kind: 'call', silent: false, caller: 'should-be-ignored' }) },
        waitUntil: promise => { ready = promise; },
    });
    await ready;
    assert.equal(notifications[0].body, 'Incoming call.');
    assert.equal(notifications[0].silent, false);
    assert.equal(notifications[0].tag, 'vibely-call');
});

test('picker snapshots keep the original bytes and metadata after the selection expires', async () => {
    const {snapshotAttachment} = await vite.ssrLoadModule('/src/utils/media.js');
    const source = new File(['original'], 'image.png', {type:'image/png',lastModified:1234});
    const copy = await snapshotAttachment(source);
    source.arrayBuffer = async () => { throw new DOMException('Expired','NotReadableError'); };
    assert.notEqual(copy,source);
    assert.equal(copy.name,source.name);
    assert.equal(copy.type,source.type);
    assert.equal(copy.lastModified,source.lastModified);
    assert.equal(new TextDecoder().decode(await copy.arrayBuffer()),'original');
    await assert.rejects(snapshotAttachment({size:42,arrayBuffer:async()=>new ArrayBuffer(5)}),/Incomplete/);
});

test('attachment MIME resolution handles aliases, missing MIME and unsafe types', async () => {
    const { resolveAttachmentMime } = await vite.ssrLoadModule('/src/utils/media.js');
    assert.deepEqual(
        { mime: resolveAttachmentMime({ mime: 'image/jpg', name: 'a.jpg' }).mime, kind: resolveAttachmentMime({ mime: 'image/jpg', name: 'a.jpg' }).kind },
        { mime: 'image/jpeg', kind: 'image' }
    );
    assert.equal(resolveAttachmentMime({ mime: 'IMAGE/PNG; charset=binary', name: 'shot.PNG' }).mime, 'image/png');
    assert.equal(resolveAttachmentMime({ mime: '', name: 'photo.webp' }).kind, 'image');
    assert.equal(resolveAttachmentMime({ mime: 'application/octet-stream', name: 'clip.mov' }).kind, 'video');
    assert.equal(resolveAttachmentMime({ mime: '', name: 'report.pdf' }).isPdf, true);
    assert.equal(resolveAttachmentMime({ mime: '', name: 'data.csv' }).isText, true);
    for (const [name, kind] of [
        ['cover.PNG','image'],['walk.JPG','image'],['view.jpeg','image'],['movie.mkv','video'],
        ['clip.MP4','video'],['audio.mp3','audio'],['music.m4a','audio'],['track.opus','audio'],
    ]) assert.equal(resolveAttachmentMime({mime:'application/octet-stream',name}).kind,kind);
    assert.equal(resolveAttachmentMime({name:'voice.m4a',mime:'video/mp4'}).kind,'audio');
    assert.equal(resolveAttachmentMime({mime:'video/mkv'}).mime,'video/x-matroska');
    for (const file of [{name:'deck.PPTX'},{name:'deck.ppt'},{mime:'application/vnd.ms-powerpoint'}]) {
        const info = resolveAttachmentMime(file);
        assert.equal(info.previewableDoc,true);
        assert.equal(info.isPresentation,true);
    }
    const svg = resolveAttachmentMime({ mime: 'image/svg+xml', name: 'icon.svg' });
    assert.equal(svg.kind, 'document');
    assert.equal(svg.mime, 'application/octet-stream');
    const html = resolveAttachmentMime({ mime: 'text/html', name: 'evil.html' });
    assert.equal(html.kind, 'document');
    assert.equal(html.mime, 'application/octet-stream');
});

test('a full encrypted page shares a request and limits concurrent large downloads even after a failure', async t => {
    const {readChat} = await vite.ssrLoadModule('/src/utils/privateChat.js');
    const privacy = await load('store/usePrivacy');
    const original = privacy.getState();
    t.after(() => privacy.setState(original,true));
    privacy.setState({mode:'manual',keyId:'local',identity:{uid:'me',keyId:'local'}});
    const ids = Array.from({length:30},(_,i)=>String(i));
    const pages = [], downloads = [];
    let active = 0, peak = 0;
    t.mock.method(api,'post',async (url,body) => {
        pages.push([url,body.ids]);
        // Five large files. All other messages are no longer available.
        return {data:{letters:{},separate:ids.slice(-5)}};
    });
    t.mock.method(api,'get',async url => {
        downloads.push(url.split('/').pop());
        peak = Math.max(peak,++active);
        await new Promise(setImmediate);
        active--;
        throw Error('Connection lost');
    });
    const results = await Promise.allSettled(ids.map(id=>readChat({...message('A',id),inlineEncrypted:true})));
    assert.deepEqual(pages,[['/security/letters/A/batch',ids]]);
    assert.equal(peak,2);
    assert.deepEqual(downloads.slice(0,2).sort(),ids.slice(-2));
    assert.deepEqual(downloads.sort(),ids.slice(-5));
    assert.ok(results.every(result=>result.status==='rejected'));
});

test('inbox reads batch across chats without claiming view-once items or fetching large files', async t => {
    const {readChat} = await vite.ssrLoadModule('/src/utils/privateChat.js');
    const privacy = await load('store/usePrivacy');
    const original = privacy.getState();
    t.after(() => privacy.setState(original,true));
    privacy.setState({mode:'manual',keyId:'local',identity:{uid:'me',keyId:'local'}});
    const calls = [];
    t.mock.method(api,'post',async (url,body) => {
        calls.push([url,body]);
        return {data:{letters:{},separate:body.ids}};
    });
    t.mock.method(api,'get',async () => assert.fail('Previews must not download an attachment'));
    const preview = row => readChat(row,undefined,{previewOnly:true});
    const results = await Promise.all([
        preview({...message('A'),inlineEncrypted:true}),
        preview({...message('B'),inlineEncrypted:true}),
        preview({...message('C'),inlineEncrypted:true,viewOnce:{enabled:true}}),
        preview({...message('D'),inlineEncrypted:true,isDeleted:true}),
        preview({...message('E'),inlineEncrypted:true,expiresAt:'2020-01-01'}),
        preview({...message('F'),inlineEncrypted:false}),
    ]);
    assert.deepEqual(results,Array(6).fill(null));
    assert.deepEqual(calls,[['/security/previews',{ids:['A','B'],chatIds:['A','B']}]]);
});

test('sent inline messages are promoted once from memory and cleared on delete or logout', async () => {
    const privateChat = await vite.ssrLoadModule('/src/utils/privateChat.js');
    const msg = { _id: 'm1', chatId: 'A', senderId: 'me', clientMessageId: 'cid-1', inlineEncrypted: true };
    privateChat.stageSentContent('A', 'cid-1', { text: 'hello world' });
    // Other users cannot claim the staged plaintext.
    assert.equal(privateChat.peekChat({ ...msg, senderId: 'peer' }), null);
    // Sender gets instant content and promotes it into the message cache.
    assert.equal(privateChat.peekChat(msg).text, 'hello world');
    assert.equal(privateChat.peekChat(msg).text, 'hello world');
    // View-once messages never read from or promote staged plaintext.
    assert.equal(privateChat.peekChat({ ...msg, viewOnce: { enabled: true } }), null);
    // Deleting the message or clearing chat evicts it immediately.
    privateChat.evictDecryptedMessage('m1');
    assert.equal(privateChat.peekChat(msg), null);
    privateChat.primeChat({ ...msg, _id: 'm2' }, { text: 'second' });
    assert.equal(privateChat.peekChat({ ...msg, _id: 'm2' }).text, 'second');
    privateChat.evictDecryptedChat('A');
    assert.equal(privateChat.peekChat({ ...msg, _id: 'm2' }), null);
    // Switching accounts clears all staged and cached entries.
    privateChat.stageSentContent('A', 'cid-3', { text: 'secret' });
    auth.setState({ user: { _id: 'other' }, isAuthenticated: true });
    assert.equal(privateChat.peekChat({ ...msg, _id: 'm3', senderId: 'other', clientMessageId: 'cid-3' }), null);
});

test('offline pages exclude private, view-once, expiring and location content including referenced messages', async () => {
    const {eligible} = await vite.ssrLoadModule('/src/utils/offlineMessages.js');
    const row = { ...message('A','sealed-1'), type:'sealed', inlineEncrypted:true, text:'' };
    assert.equal(eligible(row), true);
    for (const override of [
        {inlineEncrypted:false}, {privateEnvelope:{ciphertext:'private'}},
        {expiresAt:'2099-01-01'}, {viewOnce:{enabled:true}}, {type:'location'},
    ]) {
        const sensitive = {...row,...override};
        assert.equal(eligible(sensitive), false);
        assert.equal(eligible({...row,replyTo:sensitive}), false);
    }
});

test('history revisions merge only confirmed rows, discard deletions and reject incomplete deltas', async t => {
    const {syncHistory} = await vite.ssrLoadModule('/src/utils/offlineHistory.js');
    const a = message('A','1'), b = message('A','2'), c = message('A','3');
    const saved = { rows:[a,b,c], versions:['v1','v2','v3'] };
    const edited = {...c, isPinned:true};
    let response = { messages:[edited], order:['3','1'], revisions:['v4','v1'] };
    t.mock.method(api,'get', async (_,config) => {
        assert.equal(config.headers['X-Vibely-History'],'v1,v2,v3');
        return {data:response};
    });
    const result = await syncHistory('A',1,saved);
    assert.deepEqual(result.messages,[edited,a]);
    response = { messages:[], order:['2'], revisions:['unknown'] };
    await assert.rejects(syncHistory('A',1,saved), /Incomplete history/);
});

test('gallery downloads use dated Vibely names while document uploads preserve the source', async () => {
    const {galleryFile, attachmentLabel} = await vite.ssrLoadModule('/src/utils/media.js');
    const now = new Date(2026, 11, 20, 13, 40, 25);
    const photo = new File(['same bytes'],'private holiday.jpeg',{type:'image/jpeg'});
    const first = galleryFile(photo,'image',now);
    assert.equal(first.name,'IMG-20261220-134025-VB0001.jpg');
    assert.equal(await first.text(),await photo.text());
    assert.equal(first.type,photo.type);
    const clip = new File(['encoded'],'original.mp4',{type:'video/webm'});
    assert.equal(galleryFile(clip,'video',now).name,'VID-20261220-134025-VB0002.webm');
    assert.equal(galleryFile(clip,'document',now),clip);
    assert.equal(galleryFile(photo,'document',now),photo);
    assert.equal(attachmentLabel('image',photo.name),'Photo');
    assert.equal(attachmentLabel('document',photo.name),photo.name);
    assert.equal(galleryFile(photo,'image',new Date(2026,11,21,1,2,3)).name,'IMG-20261221-010203-VB0001.jpg');
});

test('clock formats midnight and afternoon in the selected hour cycle without changing time zones', async () => {
    const {clockFormatter} = await vite.ssrLoadModule('/src/utils/formatters.js');
    const midnight = '2026-12-20T00:05:00Z';
    const digits = value => value.match(/\d+:\d+/)?.[0];
    assert.equal(digits(clockFormatter('24','time','UTC')(midnight)),'00:05');
    assert.equal(digits(clockFormatter('12','time','UTC')(midnight)),'12:05');
    assert.equal(digits(clockFormatter('24','time','America/New_York')(midnight)),'19:05');
    assert.equal(digits(clockFormatter('12','time','America/New_York')(midnight)),'7:05');
});

test('verifying a second device preserves the saved contact key and still blocks unknown devices', async () => {
    const {checkPin, rememberVerified, isVerified} = await import('../src/utils/keyTrust.js');
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const primary = 'a'.repeat(64), phone = 'b'.repeat(64), other = 'c'.repeat(64);
    const entries = new Map([['vibely:verified:me:peer',primary]]);
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
        getItem: key => entries.get(key), setItem: (key,value) => entries.set(key,value),
    }});
    try {
        const peer = {id:'peer',keyId:primary,deviceKeys:[{keyId:phone}]};
        assert.throws(()=>checkPin('me',peer),{code:'KEY_REVIEW_REQUIRED'});
        rememberVerified('me',{id:'peer',keyId:phone},true);
        assert.ok(isVerified('me',peer));
        checkPin('me',peer);
        checkPin('me',{id:'peer',keyId:primary});
        assert.throws(()=>checkPin('me',{...peer,keyId:other}),{code:'KEY_REVIEW_REQUIRED'});
        rememberVerified('me',{...peer,keyId:other},false);
        assert.throws(()=>checkPin('me',{id:'peer',keyId:primary}),{code:'KEY_REVIEW_REQUIRED'});
        assert.equal(isVerified('another',peer),false);
    } finally {
        if (previous) Object.defineProperty(globalThis,'localStorage',previous);
        else delete globalThis.localStorage;
    }
});

test('wallpaper modes, overrides, intensity and ranges respect all 288 combinations',async()=>{
    const {collections,palettes,ranges,empty,resolve,valid,validBook,colors,defaults}=await import('../src/wallpapers/catalog.js');
    const book=empty();
    const light=defaults('light');
    assert.equal(collections.length,16);
    assert.equal(palettes.length,18);
    assert.equal(resolve(book,'dark','one').paletteId,'midnight-forest');
    for (const {id:collectionId} of collections) for (const preset of palettes) {
        const item={...light,collectionId,paletteId:preset.id};
        const rgb=hex=>'rgb('+hex.match(/../g).map(v=>parseInt(v,16)).join(',')+')';
        assert.ok(valid(item));
        assert.equal(colors(item).ink,rgb(preset.pattern.slice(1)));
        assert.equal(colors({...item,intensity:0}).ink,rgb(preset.background.slice(1)));
    }
    const custom={...light,paletteId:'custom',background:'#001133',pattern:'#FFFFFF'};
    assert.equal(colors({...custom,intensity:150}).ink,'rgb(255,255,255)');
    assert.ok(valid(custom));
    assert.ok(!valid({...custom,pattern:'red'}));
    for (const field of ['intensity','scale']) {
        const [min,max]=ranges[field];
        assert.ok(valid({...light,[field]:max}));
        assert.ok(!valid({...light,[field]:min-1}));
        assert.ok(!valid({...light,[field]:max+1}));
    }
    const chat='1234567890abcdef12345678';
    book.chats[chat]={light:custom};
    book.global.light={...light,collectionId:'evergreen'};
    assert.deepEqual(resolve(book,'light',chat),custom);
    assert.deepEqual(resolve(book,'light','two'),book.global.light);
    delete book.chats[chat].light;
    assert.deepEqual(resolve(book,'light',chat),book.global.light);
    assert.ok(validBook(book));
    assert.ok(!validBook({...book,version:0}));
    assert.ok(!validBook({...book,chats:{bad:{light}}}));
    assert.ok(!validBook({...book,global:[]}));
    assert.ok(!validBook({...book,favorites:[{...custom,density:['airy']}]}));
    assert.ok(!validBook({...book,favorites:[{...custom,density:'bad'}]}));
});

test('wallpaper art is deterministic with distinct density editions and wrapped corners',async()=>{
    const {collections,densities}=await import('../src/wallpapers/catalog.js');
    const {tiers,art}=await import('../scripts/wallpapers/plates.mjs');
    const {copies,distance,place}=await import('../scripts/wallpapers/pattern.mjs');
    assert.deepEqual(copies({x:1,y:2047,r:4}),[[1,2047],[1,-1],[2049,2047],[2049,-1]]);
    assert.equal(distance({x:0,y:2},{x:2045,y:2046}),25);
    const sets=new Set();
    for (const group of collections) {
        const names=tiers(group.id);
        sets.add([...names[0]].sort().join(','));
        for (const n of names.flat()) assert.doesNotMatch(art[n],/<(text|image|script)\b/);
    }
    assert.equal(sets.size,collections.length);
    const layers=tiers(collections[0].id);
    assert.ok(layers[0].length>=80);
    const make=key=>place(collections[0],layers,key);
    const classic=make('classic');
    assert.deepEqual(classic,make('classic'));
    for (const [key,factor] of Object.entries(densities)) {
        const result=make(key);
        assert.ok(Math.abs(result.length-classic.length*factor)<2);
    }
});
