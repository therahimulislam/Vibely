const { randomUUID } = require('node:crypto');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { visible } = require('./messageDelivery');
const { ensureGroupAdmin, ensureCanPostInGroup, isGroupAdmin } = require('../utils/chatRules');

const check = (condition, message, statusCode = 400) => {
    if (!condition) throw Object.assign(new Error(message), { statusCode });
};
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const clean = (value, limit, required = true) => {
    if (value?.startsWith?.('vibely-plan-v1:') && limit !== 60 && value.length <= 12000) return value;
    const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    check((!required || text) && text.length <= limit, 'Enter up to ' + limit + ' characters.');
    return text;
};
const normalize = text => /^(plan:|vibely-plan-v1:)/.test(text) ? text : text.normalize('NFC').toLowerCase().replace(/[.,!?\s]+/g, ' ').trim();
const available = (chatId, userId) => ({ chatId, ...visible(userId), 'viewOnce.enabled': { $ne: true } });
const empty = () => ({ rev: 0, seq: 0, plan: null, events: [], decisions: [], reviews: {}, reminders: [] });
const privateActions = new Set(['review', 'dismiss', 'reminder', 'follow']);
const stale = 'Things changed. Review the latest details and try again.';

function details(input) {
    const title = clean(input.title, 80);
    const location = clean(input.location, 120, false);
    const timeZone = clean(input.timeZone, 60);
    try { new Intl.DateTimeFormat('en', { timeZone }); }
    catch { check(false, 'Choose a valid time zone.'); }
    const start = typeof input.startsAt === 'string' && Date.parse(input.startsAt);
    check(start > Date.now() && start <= Date.now() + 732 * 86400000, 'Choose a future time within two years.');
    return { title, location, timeZone, startsAt: new Date(start).toISOString() };
}

async function source(chatId, uid, id) {
    if (!id) return null;
    check(validId(id) && await Message.exists({
        ...available(chatId, uid), _id: id, expiresAt: null, type: { $ne: 'sealed' },
    }), 'This message cannot be linked. Choose a permanent, visible message.', 410);
    return id.toLowerCase();
}

// Store ids only. Re-evaluate access for every read, including historical changes.
async function questions(chatId, user, dismissed) {
    if (!user.username) return [];
    const handle = user.username.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');
    const mention = new RegExp('(?:^|[^\\w@])@' + handle + '(?![\\w.\\-])', 'i');
    const filter = available(chatId, user._id);
    const candidates = await Message.find({
        ...filter, _id: { $nin: dismissed }, senderId: { $ne: user._id }, type: 'text',
        createdAt: { $gt: new Date(Date.now() - 7 * 86400000) },
        $and: [{ text: mention }, { text: /[?？]/ }],
    }).sort({ createdAt: -1 }).limit(20).select('text senderId createdAt expiresAt').lean();
    if (!candidates.length) return [];
    const answered = await Message.distinct('replyTo', {
        ...filter, senderId: user._id, replyTo: { $in: candidates.map(row => row._id) },
    });
    const ids = new Set(answered.map(String));
    return candidates.filter(row => !ids.has(String(row._id)))
        .map(row => ({ ...row, text: row.text.slice(0, 400) }));
}

async function snapshot(chat, user) {
    if (!chat.plansEnabled) return { enabled: false };
    const uid = String(user._id);
    const b = chat.planning || empty();
    const mine = b.reviews?.[uid] || {};
    const refs = [b.plan, ...b.events, ...b.decisions].filter(row => row?.sourceId).map(row => row.sourceId);
    const [sources, asked] = await Promise.all([
        refs.length ? Message.find({ ...available(chat._id, uid), _id: { $in: refs }, expiresAt: null }).select('_id').lean() : [],
        questions(chat._id, user, mine.dismissed || []),
    ]);
    const allowed = new Set(sources.map(row => String(row._id)));
    const link = row => ({ ...row, sourceId: allowed.has(row.sourceId) ? row.sourceId : null });
    const members = chat.participants.map(String);
    const plan = b.plan && link(b.plan);
    if (plan) {
        plan.responses = Object.fromEntries(Object.entries(plan.responses || {}).filter(([id]) => members.includes(id)));
        plan.canRemind = !b.plan.sourceId || !!plan.sourceId;
        plan.canEdit = plan.organizerId === uid;
        plan.canClose = plan.canEdit || (!members.includes(plan.organizerId) && isGroupAdmin(chat, uid));
    }
    const reminder = b.reminders.find(item => item.uid === uid);
    return {
        enabled: true, rev: b.rev, seq: b.seq, plan, events: b.events.map(link),
        decisions: b.decisions.map(row => ({
            ...link(row), canEdit: row.authorId === uid || isGroupAdmin(chat, uid),
        })),
        reviewed: mine.through || 0, questions: asked,
        following: !!b.followers?.includes(uid),
        reminder: reminder && plan?.canRemind ? reminder.minutes : 0,
    };
}

function record(b, uid, kind, row, before, quiet = false) {
    const { id, title, location, startsAt, timeZone, status, sourceId } = row;
    const previous = before && { title: before.title, location: before.location, startsAt: before.startsAt,
        timeZone: before.timeZone, status: before.status, version: before.version };
    b.events.unshift({ seq: ++b.seq, kind, id, title, location, startsAt, timeZone, status, sourceId,
        previous, version: row.version, quiet, authorId: uid, at: new Date() });
    b.events.length = Math.min(120, b.events.length);
}

async function change(chat, user, input) {
    const uid = String(user._id);
    const b = chat.planning;
    const plan = b.plan;
    const { action, id } = input;
    if (action === 'enable' || action === 'disable') {
        ensureGroupAdmin(chat, uid);
        chat.plansEnabled = action === 'enable';
        if (!chat.plansEnabled) {
            b.reminders = [];
            b.followers = [];
        }
        return;
    }
    check(chat.plansEnabled, 'Plans are off in this group.', 403);
    if (action === 'review' || action === 'dismiss') {
        b.reviews ||= {};
        const review = b.reviews[uid] ||= {};
        if (action === 'review') {
            check(Number.isSafeInteger(input.through) && input.through >= 0 && input.through <= b.seq, 'Invalid review.');
            review.through = Math.max(review.through || 0, input.through);
        } else {
            check(validId(id), 'Invalid question.');
            review.dismissed = [...new Set([id, ...(review.dismissed || [])])].slice(0, 100);
        }
        return;
    }

    if (['create', 'decide', 'revise', 'reopen', 'edit'].includes(action)) {
        await ensureCanPostInGroup(chat, uid, { skipSlowMode: !['create', 'decide'].includes(action) });
        const delay = chat.groupSettings?.slowModeSeconds || 0;
        if (delay && !isGroupAdmin(chat, uid)) {
            const last = b.events.find(row => row.authorId === uid);
            check(!last || Date.now() - new Date(last.at).getTime() >= delay * 1000, 'Slow mode is on. Try again shortly.', 429);
        }
    }
    if (action === 'create') {
        check(!plan, 'This group already has a plan. Review it first.', 409);
        b.plan = { ...details(input), organizerId: uid, createdAt: new Date(), id: randomUUID(),
            sourceId: await source(chat._id, uid, input.sourceId), revision: 1, version: 1, responses: {} };
        record(b, uid, 'created', b.plan);
        return;
    }
    if (action === 'decide') {
        const row = { id: randomUUID(), title: clean(input.title, 240), authorId: uid, status: 'decided',
            revision: 1, updatedAt: new Date(), sourceId: await source(chat._id, uid, input.sourceId) };
        b.decisions = [row, ...b.decisions].slice(0, 50);
        record(b, uid, 'decided', row);
        return;
    }
    if (action === 'revise' || action === 'reopen') {
        const before = b.decisions.find(row => row.id === id);
        check(before && before.revision === input.revision, stale, 409);
        check(before.authorId === uid || isGroupAdmin(chat, uid), 'Only the author or a group admin can revise this.', 403);
        const next = { ...before, updatedAt: new Date(), revision: before.revision + 1,
            status: action === 'reopen' ? 'open' : 'decided',
            title: action === 'reopen' ? before.title : clean(input.title, 240) };
        check(next.status !== before.status || next.title !== before.title, 'Make a change first.');
        b.decisions = [next, ...b.decisions.filter(row => row.id !== id)];
        record(b, uid, action === 'reopen' ? 'reopened' : 'revised', next, before);
        return;
    }

    check(plan && plan.id === id, stale, 409);
    if (action === 'follow') {
        check(typeof input.enabled === 'boolean', 'Choose whether to follow this plan.');
        b.followers = (b.followers || []).filter(id => id !== uid);
        if (input.enabled) b.followers.push(uid);
        return;
    }
    if (action === 'rsvp' || action === 'reminder') {
        check(plan.version === input.version, stale, 409);
        if (action === 'rsvp') {
            check(['going', 'maybe', 'no'].includes(input.choice), 'Choose a response.');
            plan.responses ||= {};
            plan.responses[uid] = { choice: input.choice, version: plan.version, at: new Date() };
            if (input.choice !== 'no') return;
        }
        b.reminders = b.reminders.filter(item => item.uid !== uid);
        if (action === 'reminder' && input.minutes !== 0) {
            check([10, 30, 60, 1440].includes(input.minutes), 'Choose a reminder interval.');
            const at = new Date(Date.parse(plan.startsAt) - input.minutes * 60000);
            check(at > new Date(), 'That reminder time has passed.');
            await source(chat._id, uid, plan.sourceId);
            b.reminders.push({ uid, at, minutes: input.minutes });
        }
        return;
    }

    const orphan = !chat.participants.some(member => String(member) === plan.organizerId);
    check(plan.organizerId === uid || (orphan && action !== 'edit' && isGroupAdmin(chat, uid)),
        'Only the organizer can change this plan.', 403);
    check(input.revision === plan.revision, stale, 409);
    if (action === 'edit') {
        const fields = details(input);
        const changed = Object.keys(fields).filter(key => fields[key] !== plan[key]);
        check(changed.length, 'Make a change first.');
        const reset = fields.startsAt !== plan.startsAt || fields.timeZone !== plan.timeZone ||
            normalize(fields.location) !== normalize(plan.location);
        const quiet = !reset && normalize(fields.title) === normalize(plan.title);
        b.plan = { ...plan, ...fields, revision: plan.revision + 1, version: plan.version + Number(reset) };
        if (reset) b.reminders = [];
        const sourceId = await source(chat._id, uid, input.sourceId);
        record(b, uid, 'edited', { ...b.plan, sourceId }, plan, quiet);
        return;
    }
    check(['complete', 'cancel'].includes(action), 'Unknown planning action.');
    record(b, uid, action === 'complete' ? 'completed' : 'cancelled', plan);
    b.plan = null;
    b.followers = [];
    b.reminders = [];
}

function notify(io, chat, uid, action, followers = []) {
    const alert = ['complete', 'cancel', 'edit'].includes(action) && !chat.planning.events[0].quiet;
    const recipients = privateActions.has(action) ? [uid] : chat.participants;
    for (const member of recipients) {
        const room = io?.to('user:' + member);
        room?.emit('planningChanged', { chatId: String(chat._id) });
        if (alert && String(member) !== String(uid) && followers.includes(String(member))) {
            room?.emit('followedPlanChanged', { chatId: String(chat._id) });
        }
        if (['enable', 'disable', 'remove'].includes(action)) room?.emit('chatsChanged');
    }
}

// One compare-and-swap covers the plan, responses, history and reminder invalidation.
// Retry independent writes. A stale editor or attendee must explicitly review again.
async function planning(chatId, user, input, io, validate) {
    check(validId(chatId), 'Group not found.', 404);
    const access = { _id: chatId, participants: user._id, isGroup: true };
    for (let attempt = 0; attempt < 6; attempt++) {
        const chat = await Chat.findOne(access).select('+planning').lean();
        check(chat, 'Group not found.', 404);
        if (!input) return snapshot(chat, user);
        const rev = chat.planning?.rev ?? { $exists: false };
        chat.planning ||= empty();
        const followers = chat.planning.followers;
        const changeInput = validate ? await validate(chat, user._id, input) : input;
        await change(chat, user, changeInput);
        chat.planning.rev++;
        const saved = await Chat.updateOne({ ...access, 'planning.rev': rev, __v: chat.__v }, {
            $set: { planning: chat.planning, plansEnabled: chat.plansEnabled },
        }, { timestamps: false });
        if (saved.matchedCount) {
            notify(io, chat, user._id, input.action, followers);
            return snapshot(chat, user);
        }
    }
    check(false, stale, 409);
}

async function removeMember(chat, uid, io) {
    const id = String(uid);
    if (!validId(id)) return;
    await Chat.updateOne({ _id: chat._id, planning: { $exists: true } }, {
        $inc: { 'planning.rev': 1 }, $pull: { 'planning.reminders': { uid: id }, 'planning.followers': id },
        $unset: { ['planning.reviews.' + id]: 1, ['planning.plan.responses.' + id]: 1 },
    }, { timestamps: false });
    if (chat.plansEnabled) notify(io, chat, id, 'remove');
}

async function unlinkSource(chatId, messageId, uid) {
    // Deleted-for-me only affects that member. Keep the original reference so
    // future reads and attempts to schedule still check message visibility.
    const change = uid ? { $pull: { 'planning.reminders': { uid: String(uid) } } }
        : { $set: { 'planning.reminders': [] } };
    await Chat.updateOne({ _id: chatId, 'planning.plan.sourceId': String(messageId) },
        { ...change, $inc: { 'planning.rev': 1 } }, { timestamps: false });
}

async function dispatchReminders(io, now = new Date()) {
    const due = await Chat.find({ plansEnabled: true, 'planning.reminders.at': { $lte: now } })
        .select('+planning').limit(100).lean();
    for (const chat of due) {
        const { plan, reminders, rev } = chat.planning;
        const pending = reminders.filter(item => item.at <= now);
        const claimed = await Chat.updateOne({ _id: chat._id, 'planning.rev': rev, plansEnabled: true },
            { $inc: { 'planning.rev': 1 }, $set: { 'planning.reminders': reminders.filter(item => item.at > now) } },
            { timestamps: false });
        if (!claimed.matchedCount || !plan || Date.parse(plan.startsAt) <= now.getTime()) continue;
        for (const { uid } of pending) {
            if (plan.sourceId && !await Message.exists({ ...available(chat._id, uid), _id: plan.sourceId, expiresAt: null })) continue;
            if (await Chat.exists({ _id: chat._id, participants: uid, plansEnabled: true,
                'planning.plan.id': plan.id, 'planning.plan.version': plan.version })) {
                io?.to('user:' + uid).emit('planReminder', { chatId: String(chat._id) });
            }
        }
    }
}
module.exports = { planning, removeMember, unlinkSource, dispatchReminders };
