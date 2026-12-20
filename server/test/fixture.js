// Ephemeral only. Never connects to an existing database.
const { randomBytes } = require('node:crypto');
const http = require('node:http');
const { MongoMemoryServer, MongoMemoryReplSet } = require('mongodb-memory-server-core');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

async function start(port = 0, clustered = false, beforeListen) {
    const cloud = port && process.env.VIBELY_BROWSER_TEST==='1' && process.env.VIBELY_TEST_CLOUD==='1';
    Object.assign(process.env, {
        NODE_ENV: 'test', CLIENT_URL: 'http://127.0.0.1:5180',
        JWT_SECRET: randomBytes(32).toString('hex'), REFRESH_SECRET: randomBytes(32).toString('hex'),
        // Disable all external media by default.
        ...((port && process.env.VIBELY_TEST_SFU==='1') ? {
            LIVEKIT_URL:'ws://127.0.0.1:7880', LIVEKIT_API_KEY:'devkey', LIVEKIT_API_SECRET:'secret',
        } : {LIVEKIT_URL:'', LIVEKIT_API_KEY:'', LIVEKIT_API_SECRET:''}),
        LIVEKIT_MANAGED_TURN:'', ...(cloud ? require('./cloudMedia')() : {}),
        STUN_URL:'', SOCKET_CLUSTER:'', TURN_SECRET:'', TURN_URLS:'', TURN_RELAY_ONLY:'', VAPID_PUBLIC_KEY:'', VAPID_PRIVATE_KEY:'', VAPID_SUBJECT:'',
        REVIEWER_IDS: '', EMAIL_SCRIPT_URL: '', GOOGLE_CLIENT_ID: '',
    });
    const codes = new Map();
    require('../src/services/emailService').sendOTPEmail = async (email, code) => { codes.set(email, code); };
    const media = await require('./mediaFixture')(port);
    const app = require('../src/app');
    const db = port ? await MongoMemoryServer.create()
        : await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(db.getUri());
    await require('../src/services/messageDelivery').initializeDelivery();
    // All simulated accounts share one IP. Isolate their per-test request budgets.
    if (port && process.env.VIBELY_BROWSER_TEST === '1') {
        const { apiLimiter, authLimiter } = require('../src/middleware/rateLimiter');
        media.app.post('/fixture/new-test', async (req, res) => {
            await Promise.all([apiLimiter.resetKey(req.ip), authLimiter.resetKey(req.ip)]);
            res.sendStatus(204);
        });
    }
    media.app.use(app);
    const server = http.createServer(media.app);
    const io = new Server(server, { cors: { origin: process.env.CLIENT_URL } });
    app.set('io', io);
    if (clustered) await require('../src/services/infrastructure').configureCluster(io,true);
    require('../src/sockets').initializeSocket(io);
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    // Playwright treats an open port as ready to sign in.
    await beforeListen?.(io);
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    media.setPort(server.address().port);
    return {
        url: 'http://127.0.0.1:' + server.address().port, io, codes,
        async stop() {
            io.closing = true;
            await io.close();
            await mongoose.disconnect();
            await db.stop();
            await media.dispose();
        },
    };
}

module.exports = { start };
if (require.main === module) {
    async function seedAccounts(io) {
        const User = mongoose.model('User'), Chat = mongoose.model('Chat'), Message = mongoose.model('Message');
        const users = await Promise.all(['Riya Sen', 'Mira Shah', 'Ayaan Ali', 'Ira Kapoor', 'Kabir Bose', 'Tara Roy'].map(name => {
            const username = name.split(' ')[0].toLowerCase();
            return User.create({ name, username, email: username + '@example.com', password: 'local-fixture', isVerified: true });
        }));
        // A mutual pair can see each other's 24-hour updates.
        await User.updateOne({_id:users[0]._id},{$addToSet:{contacts:users[1]._id}});
        await User.updateOne({_id:users[1]._id},{$addToSet:{contacts:users[0]._id}});
        for (const [i, name] of ['Weekend Club', 'Mira Shah', 'Ayaan Ali', 'Ira Kapoor', 'Kabir Bose', 'Tara Roy'].entries()) {
            const chat = await Chat.create({
                participants: (i ? [users[0],users[i]] : users).map(u=>u._id), groupName: i ? '' : name,
                isGroup: !i, groupOwner: i ? null : users[0]._id,
            });
            const lines = i ? [[i,['','I’ll bring the maps.','See you on Sunday','The prints came out so well!','Did you get the tickets?','Lunch is at our place.'][i]]] :
                [[1,'Morning everyone! Who’s up for a photo walk this Sunday?'],[2,'I’m in. Shall we try Lodhi Garden?'],
                [0,'That sounds lovely. Is it still 7?'],[1,'Let’s meet at 8 instead. That way everyone can make it.'],
                [0,'Perfect, see you at Gate 3 🌿'],[2,'@Riya can you bring your spare camera? I’ll bring the film.']];
            const messageIds = [];
            for (const [index,text] of lines) {
                const row = await Message.create({ senderId: users[index]._id, chatId: chat._id, text });
                chat.lastMessage = row._id;
                messageIds.push(row.id);
            }
            if (i === 1 || !i) chat.unreadCount.set(String(users[0]._id), 1);
            if (!i) {
                chat.plansEnabled = true;
                chat.pinnedBy = [users[0]._id];
                chat.inviteLinks.push({ code: 'weekend-demo', createdBy: users[0]._id });
            }
            await chat.save();
            if (!i) {
                const { planning, dispatchReminders } = require('../src/services/planning');
                const act = (who, body) => planning(chat.id, users[who], body);
                const sunday = new Date();
                sunday.setUTCDate(sunday.getUTCDate() + 7 - sunday.getUTCDay());
                sunday.setUTCHours(1, 30, 0, 0);
                if (sunday.getTime() < Date.now() + 3600000) sunday.setUTCDate(sunday.getUTCDate() + 7);
                const details = { title: 'Sunday photo walk', location: 'Gate 3, Lodhi Garden', timeZone: 'Asia/Kolkata' };
                const { plan } = await act(1, { action: 'create', ...details, startsAt: sunday.toISOString(), sourceId: messageIds[0] });
                const vote = { action: 'rsvp', id: plan.id, choice: 'going', version: 1 };
                await act(0, vote);
                await act(0, { action: 'review', through: 1 });
                await act(1, { action: 'edit', ...details, id: plan.id, revision: 1, sourceId: messageIds[3], startsAt: new Date(+sunday + 3600000).toISOString() });
                await act(2, { action: 'decide', title: 'Meet at Gate 3 and walk to the lake together.', sourceId: messageIds[4] });
                for (const who of [1, 2, 3, 4]) await act(who, { ...vote, version: 2, choice: who === 3 ? 'maybe' : 'going' });
                setInterval(() => dispatchReminders(io).catch(console.error), 30000).unref();
            }
        }
        // Zoe and Alex start without a direct chat so the request flow works in the demo.
        const names = process.env.VIBELY_BROWSER_TEST === '1'
            ? ['Lina Patel','Iris Park','Nora Ali','Zoe Lane','Alex Soto','Dina Patel','Isla Park','Mona Sun','Gina Sky','Elle Lee','Cleo Rose','Nico Dale','Sana Ray','Noel Reed','Eli Fox','Ada West','Lara Dale','Omar Chen']
            : ['Zoe Lane','Alex Soto'];
        const people = await Promise.all(names.map(name => {
            const username = name.split(' ')[0].toLowerCase();
            return User.create({name, username, email:username+'@example.com', password:'local-fixture', isVerified:true});
        }));
        if (process.env.VIBELY_BROWSER_TEST === '1') {
            await Chat.create({participants:people.slice(0,2).map(person=>person._id)});
            await Chat.create({participants:people.slice(5,7).map(person=>person._id)});
            await Chat.create({participants:people.slice(7,10).map(person=>person._id),isGroup:true,groupName:'Test club'});
            // Isolate interrupted reads and key recovery from other history tests.
            await Chat.create({participants:people.slice(12,14).map(person=>person._id)});
            // Independent accounts for private blocking and on-device search.
            await Chat.create({participants:people.slice(14,16).map(person=>person._id)});
            await Chat.create({participants:people.slice(16,18).map(person=>person._id)});
            // Use fresh account keys for the encrypted follow-up after hangup.
            const pair = await Chat.create({participants:people.slice(10,12).map(person=>person._id)});
            const initial = await Message.create({senderId:people[11]._id,chatId:pair._id,text:'Did you get the tickets?'});
            pair.lastMessage = initial._id;
            await pair.save();
        }
    }
    (async () => {
        const fixture = await start(5179, false, seedAccounts);
        const {dispatchDueScheduledMessages} = require('../src/services/cronService');
        let dispatch;
        const timer = setInterval(() => {
            dispatch ??= dispatchDueScheduledMessages(fixture.io).catch(console.error).finally(() => { dispatch = null; });
        }, 5000).unref();
        console.log('Fictional accounts ready at', fixture.url);
        process.once('SIGINT', async () => {
            clearInterval(timer);
            await dispatch;
            await fixture.stop();
            process.exit(0);
        });
    })();
}
