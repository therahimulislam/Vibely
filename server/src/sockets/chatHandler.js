// Real-time chat event handlers

const Message = require('../models/Message');
const Chat = require('../models/Chat');
const { sanitizeMessageForViewer } = require('../utils/messageVisibility');
const { assertDirectAccess } = require('../services/privacy');
const { canEditMessage } = require('../utils/messageReadState');

module.exports = (io, socket, onlineUsers) => {
    const senderFields = 'name avatar username';
    const populateMessage = (messageId) => Message.findById(messageId)
        .populate('senderId', senderFields)
        .populate('reactions.userId', 'name')
        .populate({
            path: 'replyTo',
            select: 'text type fileUrl fileName publicId protectedMedia mediaFormat mediaResourceType createdAt isDeleted poll forwardedFrom viewOnce senderId expiresAt deletedFor',
            populate: {
                path: 'senderId',
                select: senderFields,
            },
        });
    const getChatForUser = async chatId => {
        if (typeof chatId !== 'string' && !chatId?.toHexString) return null;
        try {
            const chat = await Chat.findOne({ _id: chatId, participants: socket.userId });
            if (chat) await assertDirectAccess(chat);
            return chat;
        } catch { return null; }
    };

    const getSocketIdsForUser = (userId) => {
        const socketIds = onlineUsers.get(userId);
        return socketIds ? [...socketIds] : [];
    };

    const notifyChatParticipants = async (chatId, eventName, data, socketUserId) => {
        const chat = await getChatForUser(chatId);
        if (!chat) return;

        chat.participants.forEach((participantId) => {
            const recipientId = participantId.toString();
            if (recipientId === socketUserId) return;

            getSocketIdsForUser(recipientId).forEach((socketId) => {
                io.to(socketId).emit(eventName, typeof data === 'function' ? data(recipientId) : data);
            });
        });
    };

    const { sendText, confirmDelivery, visible } = require('../services/messageDelivery');
    socket.on('sendMessage', async (data, acknowledge) => {
        try {
            const message = await sendText(io, socket.userId, data);
            if (typeof acknowledge === 'function') acknowledge({ message });
        } catch (error) {
            const failure = { error: error.statusCode ? error.message : 'Could not send message', code: error.statusCode || 500 };
            if (typeof acknowledge === 'function') acknowledge(failure);
            else socket.emit('messageError', failure);
        }
    });
    socket.on('delivered', ({ chatId, messageIds }) => {
        confirmDelivery(io, socket.userId, chatId, messageIds).catch(() => console.error('Delivery receipt failed'));
    });

    socket.on('typing', ({ chatId }) => {
        getChatForUser(chatId).then((chat) => {
            if (!chat) return;
            if (!chat.isGroup && chat.requestStatus === 'pending' && chat.requestedBy?.toString() !== socket.userId) {
                return;
            }
            notifyChatParticipants(chatId, 'userTyping', {
                chatId,
                userId: socket.userId,
            }, socket.userId);
        });
    });

    socket.on('stopTyping', ({ chatId }) => {
        getChatForUser(chatId).then((chat) => {
            if (!chat) return;
            notifyChatParticipants(chatId, 'userStopTyping', {
                chatId,
                userId: socket.userId,
            }, socket.userId);
        });
    });

    socket.on('messageReaction', async ({ messageId, emoji }) => {
        try {
            const message = await Message.findOne({ _id: messageId, ...visible(socket.userId) });
            if (!message) return;

            const chat = await getChatForUser(message.chatId);
            if (!chat) return;

            const existingIndex = message.reactions.findIndex(
                (reaction) => reaction.userId.toString() === socket.userId && reaction.emoji === emoji
            );

            if (existingIndex > -1) {
                message.reactions.splice(existingIndex, 1);
            } else {
                message.reactions = message.reactions.filter(
                    (reaction) => reaction.userId.toString() !== socket.userId
                );
                message.reactions.push({ userId: socket.userId, emoji });
            }

            await message.save();

            const populated = await populateMessage(messageId);

            io.to(`user:${socket.userId}`).emit('messageUpdated', { message: sanitizeMessageForViewer(populated, socket.userId) });
            await notifyChatParticipants(message.chatId, 'messageUpdated', (viewerId) => ({
                message: sanitizeMessageForViewer(populated, viewerId),
            }), socket.userId);
        } catch (error) {
            console.error('Reaction error:', error);
        }
    });

    socket.on('deleteMessage', async ({ messageId, chatId, type }) => {
        try {
            const message = await Message.findById(messageId);
            if (!message) return;

            const activeChatId = String(message.chatId);
            if (chatId && chatId !== activeChatId) return;
            const chat = await getChatForUser(activeChatId);
            if (!chat) return;

            if (type === 'everyone') {
                if (message.senderId.toString() !== socket.userId) return;

                message.isDeleted = true;
                message.text = '';
                message.fileUrl = '';
                message.fileName = '';
                message.fileSize = 0;
                message.publicId = '';
                message.mediaResourceType = '';
                message.viewOnce = { enabled: false, durationSeconds: 10, views: [] };
                message.isPinned = false;
                message.pinnedAt = null;
                message.pinnedBy = null;
                await message.save();

                if (chat.isGroup) await require('../services/planning').unlinkSource(chat._id, message._id);
                io.to(`user:${socket.userId}`).emit('messageDeleted', { messageId, chatId: activeChatId, type: 'everyone' });
                await notifyChatParticipants(activeChatId, 'messageDeleted', { messageId, chatId: activeChatId, type: 'everyone' }, socket.userId);
                return;
            }

            if (!message.deletedFor.includes(socket.userId)) {
                message.deletedFor.push(socket.userId);
                await message.save();
            }

            if (chat.isGroup) await require('../services/planning').unlinkSource(chat._id, message._id, socket.userId);
            io.to(`user:${socket.userId}`).emit('messageDeleted', { messageId, chatId: activeChatId, type: 'me' });
        } catch (error) {
            console.error('Delete error:', error);
        }
    });

    socket.on('editMessage', async ({ messageId, text }) => {
        try {
            const message = await Message.findOne({ _id: messageId, ...visible(socket.userId) });
            if (!message || message.senderId.toString() !== socket.userId) return;
            if (message.expiresAt && new Date(message.expiresAt).getTime() <= Date.now()) {
                socket.emit('messageError', { error: 'Message not found' });
                return;
            }

            const chat = await getChatForUser(message.chatId);
            if (!chat) return;

            if (!canEditMessage(message)) {
                socket.emit('messageError', { error: 'Can only edit messages within 15 minutes' });
                return;
            }

            const nextText = typeof text === 'string' ? text.trim() : '';
            if (!nextText) {
                socket.emit('messageError', { error: 'Edited message cannot be empty' });
                return;
            }

            message.text = nextText;
            message.isEdited = true;
            message.editedAt = new Date();
            await message.save();

            const populated = await populateMessage(messageId);

            io.to(`user:${socket.userId}`).emit('messageUpdated', { message: sanitizeMessageForViewer(populated, socket.userId) });
            await notifyChatParticipants(message.chatId, 'messageUpdated', (viewerId) => ({
                message: sanitizeMessageForViewer(populated, viewerId),
            }), socket.userId);
        } catch (error) {
            console.error('Edit error:', error);
        }
    });
};
