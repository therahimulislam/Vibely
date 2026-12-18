const { isObjectIdOrHexString } = require('mongoose');
const User = require('../models/User');
const Report = require('../models/Report');
const { audience } = require('../services/privacy');
const { publishPresence } = require('../sockets');

const handle = fn => (req, res, next) => fn(req, res).catch(next);
const targetExists = async req => isObjectIdOrHexString(req.params.id)
    && req.params.id !== String(req.userId) && await User.exists({ _id: req.params.id });

const refresh = async (req, ids) => {
    const io = req.app.get('io');
    if (!io) return;
    await Promise.all([...new Set(ids.map(String))].map(id => publishPresence(io, id, true)));
};

exports.setBlock = handle(async (req, res) => {
    if (!await targetExists(req)) return res.status(404).json({ error: 'User unavailable' });
    const block = req.method === 'PUT';
    const user = await User.findByIdAndUpdate(req.userId, {
        [block ? '$addToSet' : '$pull']: { blockedUsers: req.params.id },
    }, { new: true }).select('blockedUsers');
    const io = req.app.get('io');
    if (block) await require('../sockets/directCalls').stopBetween(io, String(req.userId), req.params.id);
    io?.to(`user:${req.userId}`).emit('blocksChanged', { blockedUsers: user.blockedUsers });
    io?.to([`user:${req.userId}`, `user:${req.params.id}`]).emit('status:updated');
    await refresh(req, [req.userId, req.params.id]);
    res.json({ blockedUsers: user.blockedUsers });
});

exports.presence = handle(async (req, res) => {
    const { hidePresence } = req.body;
    if (typeof hidePresence !== 'boolean') return res.sendStatus(400);
    const before = await audience(req.userId);
    await User.updateOne({ _id: req.userId }, { $set: { hidePresence } });
    req.app.get('io')?.to(`user:${req.userId}`).emit('privacyChanged', { hidePresence });
    await refresh(req, [req.userId, ...before, ...await audience(req.userId)]);
    res.json({ hidePresence });
});

exports.report = handle(async (req, res) => {
    const reason = typeof req.body.reason === 'string' && req.body.reason.trim();
    if (!reason || reason.length > 500) return res.status(400).json({ error: 'Describe the problem in up to 500 characters' });
    if (!await targetExists(req)) return res.status(404).json({ error: 'User unavailable' });
    await Report.create({ reporter: req.userId, subject: req.params.id, reason });
    res.status(201).json({ received: true });
});

exports.reviewAccess = (req, res, next) => {
    const allowed = (process.env.REVIEWER_IDS || '').split(',').map(id => id.trim());
    if (!allowed.includes(String(req.userId))) return res.sendStatus(403);
    next();
};

exports.queue = handle(async (req, res) => {
    const reports = await Report.find({ status: 'open' }).sort({ createdAt: 1 }).limit(50).lean();
    res.json({ reports });
});

exports.review = handle(async (req, res) => {
    const found = await Report.findOneAndUpdate({ _id: req.params.id, status: 'open' },
        { status: 'reviewed', reviewer: req.userId });
    res.sendStatus(found ? 204 : 404);
});
