// WhatsApp-style status controller

const fs = require('fs');
const Status = require('../models/Status');
const { uploadFile, deleteImage } = require('../services/cloudinaryService');
const { sanitizeInput } = require('../utils/helpers');

const safeBackground = value => typeof value === 'string' &&
    /^(#[a-f0-9]{6}|linear-gradient\(135deg, #[a-f0-9]{6} 0%, #[a-f0-9]{6} 100%\))$/i.test(value) ? value : '#086954';
const STATUS_LIFETIME_MS = 24 * 60 * 60 * 1000;
// Only accept known presets and positions, before uploading any media.
function readAppearance(body) {
    const appearance = {};
    for (const field of ['font', 'alignment', 'look', 'frame', 'sticker']) {
        if (body[field] === undefined) continue;
        if (!Status.schema.path('appearance.' + field).enumValues.includes(body[field])) return null;
        appearance[field] = body[field];
    }
    if (appearance.sticker) {
        for (const axis of ['x', 'y']) {
            const value = body[axis];
            const { min, max } = Status.schema.path('appearance.' + axis).options;
            if (!['string','number'].includes(typeof value) || !(Number(value) >= min && Number(value) <= max)) return null;
            appearance[axis] = Number(value);
        }
    }
    return appearance;
}
const cleanupTempFile = (filePath) => {
    if (filePath) {
        fs.unlink(filePath, () => { });
    }
};

const emitStatusUpdate = async (req, ownerId) => {
    const io = req.app.get('io');
    if (!io) return;

    const User = Status.db.model('User');
    const owner = await User.findById(ownerId).select('contacts blockedUsers');
    if (!owner) return;

    const contactIds = (owner.contacts || []).filter(id => !owner.blockedUsers.includes(id)).map((id) => id.toString());
    const contacts = contactIds.length > 0
        ? await User.find({ _id: { $in: contactIds }, contacts: ownerId, blockedUsers: { $ne: ownerId } }).select('_id')
        : [];

    const recipients = new Set([ownerId.toString(), ...contacts.map((contact) => contact._id.toString())]);
    recipients.forEach((userId) => {
        io.to(`user:${userId}`).emit('status:updated', { userId: ownerId.toString() });
    });
};

const buildGroupedStatuses = (statuses, currentUserId) => {
    const currentUser = currentUserId.toString();
    const groups = new Map();

    statuses.forEach((status) => {
        const ownerId = status.userId._id.toString();
        const isViewed = ownerId === currentUser
            ? true
            : status.viewers.some((viewer) => String(viewer.userId?._id || viewer.userId) === currentUser);

        const serialized = {
            _id: status._id,
            text: status.text,
            type: status.type,
            mediaUrl: require('../services/cloudinaryService').mediaGrant(status),
            background: safeBackground(status.background),
            appearance: status.appearance,
            createdAt: status.createdAt,
            expiresAt: status.expiresAt,
            isViewed,
            viewersCount: status.viewers.length,
            viewers: ownerId === currentUser
                ? status.viewers.map((viewer) => ({
                    userId: viewer.userId?._id || viewer.userId,
                    name: viewer.userId?.name || 'Someone',
                    viewedAt: viewer.viewedAt,
                }))
                : [],
        };

        if (!groups.has(ownerId)) {
            groups.set(ownerId, {
                user: status.userId,
                items: [],
                latestAt: status.createdAt,
                hasUnviewed: false,
            });
        }

        const group = groups.get(ownerId);
        group.items.push(serialized);
        group.latestAt = new Date(group.latestAt) > new Date(status.createdAt) ? group.latestAt : status.createdAt;
        group.hasUnviewed = group.hasUnviewed || !isViewed;
    });

    return [...groups.values()].sort((a, b) => new Date(b.latestAt) - new Date(a.latestAt));
};

exports.getStatuses = async (req, res) => {
    try {
        const now = new Date();
        const currentUser = await Status.db.model('User').findById(req.userId).select('contacts blockedUsers');
        const visibleOwnerIds = (currentUser?.contacts || []).map((contactId) => contactId.toString());
        const statuses = await Status.find({
            expiresAt: { $gt: now },
            userId: { $in: [...visibleOwnerIds, req.userId] },
        })
            .populate('userId', 'name username avatar contacts blockedUsers')
            .populate('viewers.userId', 'name')
            .sort({ createdAt: 1 });

        const mutuallyVisibleStatuses = statuses.filter((status) => {
            if (!status.userId) return false;
            if (status.userId._id.toString() === req.userId.toString()) return true;
            if (status.userId.blockedUsers.includes(req.userId) || currentUser.blockedUsers.includes(status.userId._id)) return false;
            return (status.userId.contacts || []).some((contactId) => contactId.toString() === req.userId.toString());
        }).map((status) => {
            const plain = status.toObject();
            delete plain.userId.contacts;
            delete plain.userId.blockedUsers;
            return plain;
        });

        const groupedStatuses = buildGroupedStatuses(mutuallyVisibleStatuses, req.userId);
        const myStatuses = groupedStatuses.find((group) => group.user._id.toString() === req.userId.toString()) || null;
        const contactsStatuses = groupedStatuses.filter((group) => group.user._id.toString() !== req.userId.toString());

        res.json({
            myStatuses,
            statuses: contactsStatuses,
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.createStatus = async (req, res) => {
    try {
        const rawText = typeof req.body.text === 'string' ? req.body.text : '';
        const text = sanitizeInput(rawText).trim();
        if (text.length > 500) return res.status(400).json({ error: 'Use at most 500 characters' });
        if (req.file && (req.file.size > 25 * 1024 ** 2 ||
            !/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime))$/.test(req.file.mimetype))) {
            return res.status(400).json({ error: 'Choose a photo or video up to 25 MB' });
        }
        const background = safeBackground(req.body.background);
        const appearance = readAppearance(req.body);
        if (!appearance) return res.status(400).json({ error: 'Invalid status style' });
        let type = 'text';
        let mediaUrl = '';
        let publicId = '';
        let mediaResourceType = '', mediaFormat = '';

        if (req.file) {
            const upload = await uploadFile(req.file.path, 'vibely/status', 'auto', req.file.mimetype);
            mediaUrl = upload.url;
            publicId = upload.publicId;
            mediaFormat = upload.format;
            mediaResourceType = upload.resourceType;
            type = upload.resourceType === 'video' || req.file.mimetype.startsWith('video/')
                ? 'video'
                : 'image';
        }

        if (!text && !mediaUrl) {
            return res.status(400).json({ error: 'Status must contain text or media' });
        }

        const status = await Status.create({
            userId: req.userId,
            text,
            type,
            mediaUrl,
            publicId,
            mediaResourceType, mediaFormat, protectedMedia: !!publicId,
            background,
            appearance,
            expiresAt: new Date(Date.now() + STATUS_LIFETIME_MS),
        });

        const populated = await Status.findById(status._id)
            .populate('userId', 'name avatar')
            .populate('viewers.userId', 'name');

        await emitStatusUpdate(req, req.userId);

        populated.mediaUrl = require('../services/cloudinaryService').mediaGrant(populated);
        res.status(201).json({ status: populated });
    } catch (error) {
        res.status(500).json({ error: error.message || 'Server error' });
    } finally {
        cleanupTempFile(req.file?.path);
    }
};

exports.markStatusViewed = async (req, res) => {
    try {
        const status = await Status.findById(req.params.id);
        if (!status || status.expiresAt <= new Date()) {
            return res.status(404).json({ error: 'Status not found' });
        }

        const owner = await Status.db.model('User').findById(status.userId).select('contacts blockedUsers');
        const viewer = await Status.db.model('User').findById(req.userId).select('name contacts blockedUsers');
        const canView = status.userId.toString() === req.userId.toString()
            || (
                !owner?.blockedUsers.includes(req.userId) && !viewer?.blockedUsers.includes(status.userId)
                && owner?.contacts?.some((id) => id.toString() === req.userId.toString())
                && viewer?.contacts?.some((id) => id.toString() === status.userId.toString())
            );

        if (!canView) {
            return res.status(403).json({ error: 'Status is not available' });
        }

        if (status.userId.toString() !== req.userId.toString()) {
            // Two tabs can open the same status concurrently.
            const updated = await Status.findOneAndUpdate({
                _id: status._id, expiresAt: { $gt: new Date() }, 'viewers.userId': { $ne: req.userId },
            }, { $push: { viewers: { userId: req.userId, viewedAt: new Date() } } }, { new: true })
                .select('viewers');
            if (updated) {
                const latest = updated.viewers.at(-1);
                const io = req.app.get('io');
                io?.to('user:' + status.userId).emit('status:viewed', {
                    statusId: String(status._id),
                    viewer: { userId: req.userId, name: viewer.name, viewedAt: latest.viewedAt },
                    viewersCount: updated.viewers.length,
                });
                io?.to('user:' + req.userId).emit('status:updated', { userId: String(status.userId) });
            }
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.deleteStatus = async (req, res) => {
    try {
        const status = await Status.findOne({
            _id: req.params.id,
            userId: req.userId,
        });

        if (!status) {
            return res.status(404).json({ error: 'Status not found' });
        }

        if (status.publicId) {
            await deleteImage(status.publicId, status.mediaResourceType || 'image', status.protectedMedia);
        }

        await Status.findByIdAndDelete(status._id);
        await emitStatusUpdate(req, req.userId);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};
