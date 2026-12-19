// server/src/controllers/chatController.js
// Chat controller - chat creation and retrieval

const Chat = require('../models/Chat');
const { MAX_MEMBERS } = require('../services/encryptedContent');
const groupFull = res => res.status(409).json({error:'Groups support up to 11,000 members.'});
function reserveSeat(chat) {
    if (chat.participants.length >= MAX_MEMBERS) return false;
    // Include the capacity and membership checks in the atomic save.
    chat.$where = {['participants.' + (MAX_MEMBERS-1)]:{$exists:false}, __v:chat.__v};
    return true;
}
const User = require('../models/User');
const Message = require('../models/Message');
const CallHistory = require('../models/CallHistory');
const fs = require('fs');
const { uploadAvatar } = require('../services/cloudinaryService');
const { sanitizeMessageForViewer } = require('../utils/messageVisibility');
const {
    normalizeGroupSettings,
    normalizeDisappearingMessages,
    ensureGroupAdmin,
    isGroupAdmin,
    getGroupOwnerId,
    getGroupAdminIds,
    syncGroupRoleState,
    getActiveInviteLinks,
} = require('../utils/chatRules');
const { randomUUID } = require('crypto');

const USER_PUBLIC_FIELDS = 'name username avatar';
const MESSAGE_SENDER_FIELDS = 'name username avatar';
const LINK_PATTERN = /(https?:\/\/[^\s]+|www\.[^\s]+)/i;
const sameId = (left, right) => String(left || '') === String(right || '');
const { isBlocked } = require('../services/privacy');
const { visible } = require('../services/messageDelivery');
const notifyInbox = (req, ids) => {
    const io = req.app.get('io');
    for (const id of ids) io?.to('user:' + id).emit('chatsChanged');
};
const chatPopulateQuery = [
    { path: 'participants', select: USER_PUBLIC_FIELDS },
    { path: 'groupOwner', select: 'name username avatar' },
    { path: 'groupAdmin', select: 'name username avatar' },
    { path: 'groupAdmins', select: 'name username avatar' },
    { path: 'requestedBy', select: 'name username avatar' },
    { path: 'inviteLinks.createdBy', select: 'name username avatar' },
    { path: 'pendingJoinRequests.userId', select: 'name username avatar' },
    // Reply targets are checked and populated in history, never expose raw IDs in inbox previews.
    { path: 'lastMessage', select: '-replyTo' },
];

const populateChatQuery = (query) => chatPopulateQuery.reduce(
    (builder, populateConfig) => builder.populate(populateConfig),
    query
);
const sanitizeChatForViewer = (chat, userId) => {
    const plain = typeof chat?.toObject === 'function' ? chat.toObject({ depopulate: false }) : chat;
    if (!plain) return plain;
    const adminIds = getGroupAdminIds(plain);
    const viewerIsAdmin = !!plain.isGroup && isGroupAdmin(plain, userId);
    const now = Date.now();
    const lastMessage = plain.lastMessage?.deletedFor?.some(id => sameId(id, userId)) ||
        (plain.lastMessage?.expiresAt && new Date(plain.lastMessage.expiresAt).getTime() <= now)
        ? null
        : plain.lastMessage
            ? sanitizeMessageForViewer(plain.lastMessage, userId)
            : null;

    return {
        ...plain,
        directKey: undefined,
        senderPreviews: undefined,
        unreadCount: { [userId]: plain.unreadCount?.get?.(String(userId)) ?? plain.unreadCount?.[userId] ?? 0 },
        groupOwner: plain.groupOwner || plain.groupAdmin || null,
        groupAdmin: plain.groupOwner || plain.groupAdmin || null,
        groupAdmins: adminIds.map((adminId) => (
            (plain.groupAdmins || []).find((entry) => sameId(entry?._id || entry, adminId))
            || (sameId(plain.groupOwner?._id || plain.groupOwner, adminId) ? (plain.groupOwner || plain.groupAdmin) : adminId)
        )),
        lastMessage,
        inviteLinks: viewerIsAdmin ? getActiveInviteLinks(plain) : [],
        pendingJoinRequests: viewerIsAdmin ? (plain.pendingJoinRequests || []) : [],
    };
};

const populateAndSanitizeChatById = async (chatId, userId) =>
    sanitizeChatForViewer(await populateChatQuery(Chat.findById(chatId)), userId);

const buildInviteUrl = (code) => {
    const baseUrl = process.env.CLIENT_URL?.split(',')[0]?.trim() || '';
    if (!baseUrl) return code;
    return `${baseUrl.replace(/\/$/, '')}/join/${code}`;
};

const cleanupTempFile = (filePath) => {
    if (filePath) {
        fs.unlink(filePath, () => { });
    }
};

const findChatByInviteCode = async (code) => findChatByInviteCode.baseQuery(code)
    .populate('groupOwner', 'name username avatar')
    .populate('groupAdmin', 'name username avatar')
    .populate('groupAdmins', 'name username avatar')
    .populate('participants', USER_PUBLIC_FIELDS)
    .populate('pendingJoinRequests.userId', 'name username avatar');

findChatByInviteCode.baseQuery = (code) => Chat.findOne({
    isGroup: true,
    inviteLinks: {
        $elemMatch: {
            code,
            revokedAt: null,
        },
    },
});

const ensureChatParticipant = async (chatId, userId) => {
    const chat = await Chat.findOne({
        _id: chatId,
        participants: userId,
    });

    if (!chat) {
        throw Object.assign(new Error('Access denied'), { statusCode: 403 });
    }

    return chat;
};

// GET /api/chats - Get all chats for current user
exports.getChats = async (req, res) => {
    try {
        const chats = await populateChatQuery(
            Chat.find({
                participants: req.userId,
                deletedBy: { $ne: req.userId },
                requestStatus: { $ne: 'rejected' },
            }).select('+senderPreviews').sort({ updatedAt: -1 })
        );
        const uid = String(req.userId);
        const previews = chats.map(chat => chat.senderPreviews?.get(uid)).filter(Boolean);
        const privateRows = previews.length ? await Message.find({
            _id: { $in: previews }, senderId: req.userId, ...visible(req.userId),
        }).select('-replyTo').lean() : [];
        const byChat = new Map(privateRows.map(row => [String(row.chatId), row]));
        const inbox = chats.map(chat => {
            const result = sanitizeChatForViewer(chat, req.userId);
            const row = byChat.get(chat.id);
            if (row && (!chat.lastMessage || row.createdAt > chat.lastMessage.createdAt ||
                (+row.createdAt === +chat.lastMessage.createdAt && String(row._id) > String(chat.lastMessage._id)))) {
                result.lastMessage = sanitizeMessageForViewer(row, req.userId);
                if (row.createdAt > result.updatedAt) result.updatedAt = row.createdAt;
            }
            return result;
        });
        if (privateRows.length) inbox.sort((a,b) => b.updatedAt - a.updatedAt);
        res.json({ chats: inbox });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// POST /api/chats/saved - Create or return Saved Messages chat
exports.getSavedMessagesChat = async (req, res) => {
    try {
        let chat = await populateChatQuery(
            Chat.findOne({
                isSavedMessages: true,
                participants: { $size: 1, $all: [req.userId] },
            })
        );

        if (!chat) {
            chat = await Chat.create({
                participants: [req.userId],
                requestStatus: 'accepted',
                isSavedMessages: true,
            });

            chat = await populateChatQuery(Chat.findById(chat._id));
        }

        res.json({ chat: sanitizeChatForViewer(chat, req.userId) });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// GET /api/chats/:id/assets - Get shared assets for a chat
exports.getChatAssets = async (req, res) => {
    try {
        const { id: chatId } = req.params;
        const tab = `${req.query.tab || 'media'}`.toLowerCase();
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 24, 1), 60);

        await ensureChatParticipant(chatId, req.userId);

        const baseConditions = {
            chatId,
            isDeleted: { $ne: true },
            deletedFor: { $ne: req.userId },
            'viewOnce.enabled': { $ne: true },
            $or: [
                { expiresAt: null },
                { expiresAt: { $gt: new Date() } },
            ],
        };

        const tabConditions = {
            media: { type: { $in: ['image', 'video'] } },
            docs: { type: 'document' },
            voice: { type: 'audio' },
            links: { text: LINK_PATTERN },
        };

        const conditions = {
            ...baseConditions,
            ...(tabConditions[tab] || tabConditions.media),
        };

        const [mediaCount, documentCount, voiceCount, linkCount, messages] = await Promise.all([
            Message.countDocuments({ ...baseConditions, type: { $in: ['image', 'video'] } }),
            Message.countDocuments({ ...baseConditions, type: 'document' }),
            Message.countDocuments({ ...baseConditions, type: 'audio' }),
            Message.countDocuments({ ...baseConditions, text: LINK_PATTERN }),
            Message.find(conditions)
                .sort({ createdAt: -1 })
                .limit(limit)
                .populate('senderId', MESSAGE_SENDER_FIELDS)
                .select('chatId senderId text type fileUrl fileName fileSize createdAt expiresAt publicId protectedMedia mediaFormat mediaResourceType'),
        ]);

        const items = messages.map((message) => {
            const plain = sanitizeMessageForViewer(message, req.userId);
            const matchedLink = plain.text?.match(LINK_PATTERN)?.[0] || '';
            return {
                ...plain,
                primaryUrl: matchedLink
                    ? (/^https?:\/\//i.test(matchedLink) ? matchedLink : `https://${matchedLink}`)
                    : '',
            };
        });

        res.json({
            items,
            counts: {
                media: mediaCount,
                docs: documentCount,
                voice: voiceCount,
                links: linkCount,
            },
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

// POST /api/chats/create - Create or get existing 1-on-1 chat
exports.createChat = async (req, res) => {
    try {
        const { participantId } = req.body;

        if (typeof participantId !== 'string' || !/^[a-f0-9]{24}$/.test(participantId) ||
            participantId === String(req.userId)) {
            return res.status(400).json({error:'Choose another person'});
        }
        if (!await User.exists({_id:participantId, isVerified:true})) {
            return res.status(403).json({error:'Direct messaging is unavailable'});
        }
        const participants = [String(req.userId), participantId].sort();
        const directKey = participants.join(':');
        // Existing conversations predate directKey. The unique index serializes simultaneous requests.
        let chat = await Chat.findOne({isGroup:false,participants:{$all:participants,$size:2}});
        if (chat?.requestStatus !== 'accepted' && await isBlocked(req.userId, participantId)) {
            return res.status(403).json({error:'Direct messaging is unavailable'});
        }
        let isNew = false;
        if (!chat) {
            try {
                chat = await Chat.create({participants,directKey,requestStatus:'pending',requestedBy:req.userId});
                isNew = true;
            } catch (error) {
                if (error.code !== 11000) throw error;
                chat = await Chat.findOne({directKey});
            }
        }
        if (chat.requestStatus === 'rejected') {
            if (sameId(chat.requestedBy,req.userId)) {
                return res.status(403).json({error:'This person declined your chat request.'});
            }
            chat = await Chat.findOneAndUpdate({_id:chat._id,requestStatus:'rejected'}, {
                $set:{requestStatus:'pending',requestedBy:req.userId,deletedBy:[]},
            },{new:true});
            if (!chat) return res.status(409).json({error:'Request changed. Refresh your inbox.'});
            isNew = true;
        } else if (chat.deletedBy?.some(id=>sameId(id,req.userId))) {
            await Chat.updateOne({_id:chat._id},{$pull:{deletedBy:req.userId}});
            notifyInbox(req,[req.userId]);
        }
        if (isNew) notifyInbox(req,participants);
        const result = await populateAndSanitizeChatById(chat._id,req.userId);
        res.status(isNew ? 201 : 200).json({chat:result,isNew});
    } catch (error) {
        res.status(500).json({error:'Could not open this conversation'});
    }
};

exports.createGroupChat = async (req, res) => {
    try {
        const { name } = req.body;
        const participants = Array.isArray(req.body.participants)
            ? req.body.participants
            : Array.isArray(req.body['participants[]'])
                ? req.body['participants[]']
                : [req.body.participants || req.body['participants[]']].filter(Boolean);

        if (!name || !participants || participants.length < 2) {
            return res.status(400).json({ error: 'Group must have a name and at least 2 other members' });
        }

        const uniqueParticipantIds = [...new Set(
            participants
                .filter(Boolean)
                .map((id) => id.toString())
                .filter((id) => id !== req.userId.toString())
        )];

        if (uniqueParticipantIds.length < 2) {
            return res.status(400).json({ error: 'Group must have at least 2 unique other members' });
        }

        if (uniqueParticipantIds.length >= MAX_MEMBERS) return groupFull(res);
        const existingUsers = await User.countDocuments({ _id: { $in: uniqueParticipantIds } });
        if (existingUsers !== uniqueParticipantIds.length) {
            return res.status(400).json({ error: 'One or more selected users do not exist' });
        }

        const allParticipants = [...uniqueParticipantIds, req.userId];

        let groupAvatar = '';
        if (req.file) {
            const upload = await uploadAvatar(req.file.path);
            groupAvatar = upload.url;
        }

        const chat = await Chat.create({
            isGroup: true,
            groupName: name,
            groupAvatar,
            groupOwner: req.userId,
            groupAdmin: req.userId,
            groupAdmins: [req.userId],
            participants: allParticipants,
            requestStatus: 'accepted',
            // Group avatar can be handled via update later or default
        });

        const populatedChat = await populateChatQuery(Chat.findById(chat._id));

        const io = req.app.get('io');
        allParticipants.forEach(id => io?.to('user:' + id).emit('chatsChanged'));
        res.status(201).json({ chat: sanitizeChatForViewer(populatedChat, req.userId) });
    } catch (error) {
        console.error('Create group error:', error);
        res.status(500).json({ error: 'Server error' });
    } finally {
        cleanupTempFile(req.file?.path);
    }
};

// PATCH /api/chats/:id/pin - Toggle pin chat
exports.togglePinChat = async (req, res) => {
    try {
        const chat = await Chat.findById(req.params.id);
        if (!chat) {
            return res.status(404).json({ error: 'Chat not found' });
        }

        if (!chat.participants.some((id) => id.toString() === req.userId.toString())) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const isPinned = chat.pinnedBy.includes(req.userId);
        if (isPinned) {
            chat.pinnedBy = chat.pinnedBy.filter((id) => id.toString() !== req.userId.toString());
        } else {
            chat.pinnedBy.push(req.userId);
        }

        await chat.save();
        res.json({ pinned: !isPinned });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// PATCH /api/chats/:id/archive - Toggle archive for current user
exports.toggleArchiveChat = async (req, res) => {
    try {
        const chat = await Chat.findById(req.params.id);
        if (!chat) {
            return res.status(404).json({ error: 'Chat not found' });
        }

        if (!chat.participants.some((id) => id.toString() === req.userId.toString())) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const isArchived = chat.archivedBy?.some((id) => id.toString() === req.userId.toString());
        if (isArchived) {
            chat.archivedBy = chat.archivedBy.filter((id) => id.toString() !== req.userId.toString());
        } else {
            chat.archivedBy.push(req.userId);
        }

        await chat.save();
        res.json({ archived: !isArchived });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};
// DELETE /api/chats/:id/history - Keep the owner's separate Calls list intact.
exports.clearChat = async (req,res,next) => {
    try {
        const chat = await Chat.findOne({_id:req.params.id,participants:req.userId});
        if (!chat) return res.status(404).json({error:'Chat not found'});
        const through = new Date();
        // The same per-viewer visibility check covers search, pinned items, assets and replies.
        await Message.updateMany({
            chatId:chat._id, createdAt:{$lte:through}, deletedFor:{$ne:req.userId},
        },{$addToSet:{deletedFor:req.userId}}, {timestamps:false});
        await Message.updateMany({
            chatId:chat._id, senderId:req.userId, createdAt:{$lte:through}, liveUntil:{$gt:through},
        },{$unset:{locationPoint:1}}, {timestamps:false});
        await CallHistory.updateMany({
            owner:req.userId, chatId:chat._id, startedAt:{$lte:through}, hiddenInChat:{$ne:true},
        },{$set:{hiddenInChat:true}});
        await Chat.updateOne({_id:chat._id,lastMessage:chat.lastMessage},
            {$set:{['unreadCount.'+req.userId]:0}}, {timestamps:false});
        req.app.get('io')?.to('user:'+req.userId).emit('historyCleared',{chatId:String(chat._id)});
        res.json({chatId:chat._id});
    } catch(error) {next(error);}
};

exports.deleteChat = async (req, res) => {
    try {
        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Chat not found' });
        }

        await Chat.findByIdAndUpdate(
            req.params.id,
            { $addToSet: { deletedBy: req.userId } },
            { new: true }
        );

        notifyInbox(req,[req.userId]);
        res.json({ message: 'Chat deleted' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

// PUT /api/chats/group/add - Add user to group
exports.addToGroup = async (req, res) => {
    try {
        const { chatId, userId, username } = req.body;
        let idToAdd = userId;

        const existingChat = await Chat.findById(chatId);
        if (!existingChat) {
            return res.status(404).json({ error: 'Chat not found' });
        }

        if (!existingChat.isGroup) {
            return res.status(400).json({ error: 'Can only add members to group chats' });
        }

        if (!existingChat.participants.some((id) => id.toString() === req.userId.toString())) {
            return res.status(403).json({ error: 'Access denied' });
        }

        syncGroupRoleState(existingChat);
        ensureGroupAdmin(existingChat, req.userId);

        if (!idToAdd && username) {
            const user = await User.findOne({ username: username.toLowerCase() });
            if (!user) {
                return res.status(404).json({ error: 'User not found' });
            }
            idToAdd = user._id;
        }

        if (!idToAdd) {
            return res.status(400).json({ error: 'User ID or username is required' });
        }

        if (existingChat.participants.some((id) => id.toString() === idToAdd.toString())) {
            return res.status(400).json({ error: 'User is already in the group' });
        }

        if (!reserveSeat(existingChat)) return groupFull(res);
        existingChat.participants.push(idToAdd);
        if (existingChat.unreadCount?.set) {
            existingChat.unreadCount.set(idToAdd.toString(), 0);
        }
        syncGroupRoleState(existingChat);
        await existingChat.save();

        res.json({ chat: await populateAndSanitizeChatById(existingChat._id, req.userId) });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.removeFromGroup = async (req, res) => {
    try {
        const { id: chatId, userId } = req.params;
        if (!userId) {
            return res.status(400).json({ error: 'User is required' });
        }

        const chat = await Chat.findOne({
            _id: chatId,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        if (userId.toString() === req.userId.toString()) {
            return res.status(400).json({ error: 'Group admins cannot remove themselves here' });
        }

        if (!chat.participants.some((participantId) => participantId.toString() === userId.toString())) {
            return res.status(404).json({ error: 'User is not in this group' });
        }

        if (sameId(getGroupOwnerId(chat), userId)) {
            return res.status(400).json({ error: 'The group creator cannot be removed' });
        }

        chat.participants = chat.participants.filter((participantId) => participantId.toString() !== userId.toString());
        chat.groupAdmins = getGroupAdminIds(chat).filter((adminId) => !sameId(adminId, userId));
        chat.pinnedBy = (chat.pinnedBy || []).filter((participantId) => participantId.toString() !== userId.toString());
        chat.archivedBy = (chat.archivedBy || []).filter((participantId) => participantId.toString() !== userId.toString());
        chat.deletedBy = (chat.deletedBy || []).filter((participantId) => participantId.toString() !== userId.toString());
        chat.pendingJoinRequests = (chat.pendingJoinRequests || []).filter((entry) => entry.userId.toString() !== userId.toString());

        if (chat.unreadCount?.delete) {
            chat.unreadCount.delete(userId.toString());
        }

        syncGroupRoleState(chat);
        await chat.save();
        const io = req.app.get('io');
        await require('../services/planning').removeMember(chat, userId, io);
        if (io) {
            await require('../sockets/callHandler').removeMember(io, String(chat._id), String(userId));
            io.to(`user:${userId}`).emit('chatsChanged');
        }

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.updateGroupProfile = async (req, res) => {
    try {
        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        if (typeof req.body.groupName === 'string') {
            const nextGroupName = req.body.groupName.trim().slice(0, 60);
            if (!nextGroupName) {
                return res.status(400).json({ error: 'Group name cannot be empty' });
            }
            chat.groupName = nextGroupName;
        }

        if (req.file) {
            const upload = await uploadAvatar(req.file.path);
            chat.groupAvatar = upload.url;
        }

        await chat.save();

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    } finally {
        cleanupTempFile(req.file?.path);
    }
};

exports.updateGroupSettings = async (req, res) => {
    try {
        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        chat.groupSettings = normalizeGroupSettings({
            ...(chat.groupSettings?.toObject?.() || {}),
            ...(req.body.groupSettings || {}),
        });
        chat.disappearingMessages = normalizeDisappearingMessages({
            ...(chat.disappearingMessages?.toObject?.() || {}),
            ...(req.body.disappearingMessages || {}),
        });

        await chat.save();

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.createInviteLink = async (req, res) => {
    try {
        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        const code = randomUUID().replace(/-/g, '').slice(0, 12);
        chat.inviteLinks.push({
            code,
            createdBy: req.userId,
            createdAt: new Date(),
            revokedAt: null,
        });
        await chat.save();

        res.status(201).json({
            inviteLink: {
                code,
                url: buildInviteUrl(code),
            },
            chat: await populateAndSanitizeChatById(chat._id, req.userId),
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.revokeInviteLink = async (req, res) => {
    try {
        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        const inviteLink = chat.inviteLinks.find((entry) => entry.code === req.params.code && !entry.revokedAt);
        if (!inviteLink) {
            return res.status(404).json({ error: 'Invite link not found' });
        }

        inviteLink.revokedAt = new Date();
        await chat.save();

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.getInviteInfo = async (req, res) => {
    try {
        const chat = await findChatByInviteCode(req.params.code);

        if (!chat) {
            return res.status(404).json({ error: 'Invite link is invalid or expired' });
        }

        const alreadyJoined = (chat.participants || []).some((participant) => participant._id.toString() === req.userId.toString());
        const pendingRequest = (chat.pendingJoinRequests || []).some((entry) => {
            const requestUserId = entry.userId?._id || entry.userId;
            return requestUserId?.toString() === req.userId.toString();
        });

        res.json({
            invite: {
                code: req.params.code,
                groupName: chat.groupName || 'Group Chat',
                groupAvatar: chat.groupAvatar || '',
                memberCount: (chat.participants || []).length,
                groupAdmin: chat.groupOwner || chat.groupAdmin,
                joinApprovalEnabled: !!chat.groupSettings?.joinApprovalEnabled,
                alreadyJoined,
                pendingRequest,
            },
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.joinGroupViaInvite = async (req, res) => {
    try {
        const chat = await findChatByInviteCode.baseQuery(req.params.code);
        if (!chat) {
            return res.status(404).json({ error: 'Invite link is invalid or expired' });
        }

        if (chat.participants.some((participantId) => participantId.toString() === req.userId.toString())) {
            return res.json({
                joined: true,
                pending: false,
                chat: await populateAndSanitizeChatById(chat._id, req.userId),
            });
        }

        if (chat.groupSettings?.joinApprovalEnabled) {
            const existingRequest = (chat.pendingJoinRequests || []).some((entry) => entry.userId.toString() === req.userId.toString());
            if (!existingRequest) {
                chat.pendingJoinRequests.push({
                    userId: req.userId,
                    requestedAt: new Date(),
                    viaCode: req.params.code,
                });
                await chat.save();
            }

            return res.json({
                joined: false,
                pending: true,
                chat: await populateAndSanitizeChatById(chat._id, req.userId),
            });
        }

        if (!reserveSeat(chat)) return groupFull(res);
        chat.participants.push(req.userId);
        await chat.save();

        res.json({
            joined: true,
            pending: false,
            chat: await populateAndSanitizeChatById(chat._id, req.userId),
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

exports.reviewJoinRequest = async (req, res) => {
    try {
        const { action, userId } = req.body;
        if (!['accept', 'reject'].includes(action) || !userId) {
            return res.status(400).json({ error: 'Action and user are required' });
        }

        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        const hasRequest = (chat.pendingJoinRequests || []).some((entry) => entry.userId.toString() === userId.toString());
        if (!hasRequest) {
            return res.status(404).json({ error: 'Join request not found' });
        }

        chat.pendingJoinRequests = chat.pendingJoinRequests.filter((entry) => entry.userId.toString() !== userId.toString());
        if (action === 'accept' && !chat.participants.some((participantId) => participantId.toString() === userId.toString())) {
            if (!reserveSeat(chat)) return groupFull(res);
            chat.participants.push(userId);
        }
        await chat.save();

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.updateGroupMemberRole = async (req, res) => {
    try {
        const { role } = req.body;
        const targetUserId = req.params.userId;

        if (!['admin', 'member'].includes(role)) {
            return res.status(400).json({ error: 'Role must be admin or member' });
        }

        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: true,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Group not found' });
        }

        syncGroupRoleState(chat);
        ensureGroupAdmin(chat, req.userId);

        if (!chat.participants.some((participantId) => sameId(participantId, targetUserId))) {
            return res.status(404).json({ error: 'User is not in this group' });
        }

        if (sameId(getGroupOwnerId(chat), targetUserId)) {
            return res.status(400).json({ error: 'The group creator role cannot be changed' });
        }

        const adminIds = new Set(getGroupAdminIds(chat).map((adminId) => `${adminId}`));
        if (role === 'admin') {
            adminIds.add(`${targetUserId}`);
        } else {
            adminIds.delete(`${targetUserId}`);
        }

        chat.groupAdmins = Array.from(adminIds);
        syncGroupRoleState(chat);
        await chat.save();

        res.json({ chat: await populateAndSanitizeChatById(chat._id, req.userId) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message || 'Server error' });
    }
};

exports.respondToChatRequest = async (req, res) => {
    try {
        const { action } = req.body;
        if (!['accept', 'reject'].includes(action)) {
            return res.status(400).json({ error: 'Invalid action' });
        }

        const chat = await Chat.findOne({
            _id: req.params.id,
            participants: req.userId,
            isGroup: false,
        });

        if (!chat) {
            return res.status(404).json({ error: 'Chat not found' });
        }

        if (chat.requestStatus !== 'pending') {
            return res.status(400).json({ error: 'Request is no longer pending' });
        }

        if (chat.requestedBy?.toString() === req.userId.toString()) {
            return res.status(403).json({ error: 'Cannot respond to your own request' });
        }

        if (!chat.requestedBy || await isBlocked(...chat.participants)) {
            return res.status(403).json({error:'Direct messaging is unavailable'});
        }
        const accepted = action === 'accept';
        const changed = await Chat.findOneAndUpdate({
            _id:chat.id, requestStatus:'pending', requestedBy:chat.requestedBy, participants:req.userId,
        }, {$set:accepted ? {
            requestStatus:'accepted', acceptedBy:req.userId, acceptedAt:new Date(), deletedBy:[],
        } : {requestStatus:'rejected'}}, {new:true});
        if (!changed) return res.status(409).json({error:'This request was already answered'});
        notifyInbox(req,chat.participants);
        const io = req.app.get('io');
        if (accepted && io) {
            io.to('user:'+chat.requestedBy).emit('requestAccepted',{
                chatId:chat.id, name:req.user.name, username:req.user.username,
            });
            for (const id of chat.participants) await require('../sockets').publishPresence(io,String(id),true);
        }
        res.json({chat:await populateAndSanitizeChatById(chat.id,req.userId)});
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};
