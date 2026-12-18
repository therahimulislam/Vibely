// client/src/components/layout/Sidebar.jsx
// Left sidebar with header, search, chat list, and status shortcuts

import { useState, useEffect } from 'react';
import Modal from '../ui/Modal';
import { Search, Plus, Settings, MoreHorizontal, CircleDashed, Folder, EyeOff, Eye, Library, Archive, PenLine, LogOut, MessageCircle, X, Users, Check, UserRoundPlus, UserRoundMinus, Sparkles, Bookmark, Trash2, BellRing, Link2 } from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import useStatusStore from '../../store/useStatusStore';
import useReminderStore from '../../store/useReminderStore';
import ChatList from '../chat/ChatList';
import Brand from './Brand';
import useOutbox from '../../store/useOutbox';
import ThemeToggle from './ThemeToggle';
import api from '../../api/axios';
import toast from 'react-hot-toast';
import AvatarFallback from '../ui/AvatarFallback';
import { getDisplayName } from '../../utils/userDisplay';

export default function Sidebar({
    onProfileClick,
    onOpenStatusPage,
    composeRequest,
    initialInvite,
    viewingStatus,
}) {
    const { user, logout, addContact, removeContact, saveChatFolders } = useAuthStore();
    const {
        chats,
        searchQuery,
        setSearchQuery,
        createChat,
        openSavedMessages,
        setActiveChat,
        fetchChats,
        fetchBookmarkCollections,
        bookmarkCollections,
        isLoadingBookmarkCollections,
        getInviteInfo,
        joinGroupViaInvite,
        error,
    } = useChatStore();
    const { fetchStatuses } = useStatusStore();
    const { reminders, isLoadingReminders, fetchReminders, deleteReminder } = useReminderStore();
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const [showNewChat, setShowNewChat] = useState(false);
    const [showNewGroup, setShowNewGroup] = useState(false);
    const [showJoinGroup, setShowJoinGroup] = useState(!!initialInvite);
    const [showFolderManager, setShowFolderManager] = useState(false);
    const [showCollections, setShowCollections] = useState(false);
    const [showReminders, setShowReminders] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [groupAvatarFile, setGroupAvatarFile] = useState(null);
    const [groupAvatarPreview, setGroupAvatarPreview] = useState('');
    const [selectedUsers, setSelectedUsers] = useState([]);
    const [searchUsers, setSearchUsers] = useState([]);
    const [userSearchQuery, setUserSearchQuery] = useState('');
    const [inviteCodeInput, setInviteCodeInput] = useState(initialInvite || '');
    const [invitePreview, setInvitePreview] = useState(null);
    const [isLoadingInvitePreview, setIsLoadingInvitePreview] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [chatFilter, setChatFilter] = useState('all');
    const [activeFolderId, setActiveFolderId] = useState('');
    const [newFolderName, setNewFolderName] = useState('');
    const [newFolderColor, setNewFolderColor] = useState('#086954');
    const [folderDraftName, setFolderDraftName] = useState('');
    const [folderDraftColor, setFolderDraftColor] = useState('#086954');
    const safeChats = Array.isArray(chats) ? chats : [];
    const safeSearchUsers = Array.isArray(searchUsers) ? searchUsers : [];
    const safeBookmarkCollections = Array.isArray(bookmarkCollections) ? bookmarkCollections : [];
    const safeReminders = Array.isArray(reminders) ? reminders : [];
    const chatFolders = Array.isArray(user?.preferences?.chatFolders) ? user.preferences.chatFolders : [];
    const connected = useOutbox(state => state.connected);
    const [menu, setMenu] = useState(false);
    const unread = safeChats.filter(c => c.unreadCount?.[user?._id] && !c.archivedBy?.includes(user._id)).length;
    const openNew = () => {
        closeCreationPanels();
        setShowNewChat(true);
    };
    useEffect(() => {
        if (composeRequest) openNew();
    }, [composeRequest]);
    const togglePresence = async () => {
        try {
            const { data } = await api.put('/users/privacy/presence', { hidePresence: !user.hidePresence });
            useAuthStore.getState().updateUser(data);
            toast.success(data.hidePresence ? 'Online status hidden' : 'Online status shared with accepted chats');
        } catch {
            toast.error('Could not change online status');
        }
    };
    const folderColorOptions = ['#086954', '#12b981', '#f97316', '#06b6d4', '#ec4899', '#eab308'];
    const activeFolder = chatFolders.find((folder) => folder.folderId === activeFolderId) || null;
    const extractInviteCode = (value = '') =>
        `${value}`.trim().replace(/\/+$/, '').split('/').filter(Boolean).pop() || '';
    const closeCreationPanels = () => {
        if (groupAvatarPreview) {
            URL.revokeObjectURL(groupAvatarPreview);
        }
        setShowNewChat(false);
        setShowNewGroup(false);
        setShowJoinGroup(false);
        setGroupName('');
        setGroupAvatarFile(null);
        setGroupAvatarPreview('');
        setSelectedUsers([]);
        setUserSearchQuery('');
        setInviteCodeInput('');
        setInvitePreview(null);
    };

    const formatFolderChatLabel = (chat) => {
        if (chat.isSavedMessages) return 'Saved Messages';
        if (chat.isGroup) return chat.groupName || 'Group Chat';
        const participant = (chat.participants || []).filter(Boolean).find((entry) => entry._id !== user?._id);
        return getDisplayName(participant, user) || 'Direct Chat';
    };
    const getBookmarkedMessagePreview = (message) => {
        if (!message) return 'Saved message';
        if (message.isDeleted) return 'Deleted message';
        if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
        if (message.type === 'poll') return message.poll?.question || 'Poll';
        if (message.type === 'image') return message.text || 'Photo';
        if (message.type === 'video') return message.text || 'Video';
        if (message.type === 'audio') return 'Voice message';
        if (message.type === 'document') return message.fileName || message.text || 'Document';
        return message.text || 'Message';
    };

    // Display store errors
    useEffect(() => {
        if (error) {
            toast.error(error);
        }
    }, [error]);

    useEffect(() => {
        fetchReminders().catch(() => { });
    }, [fetchReminders]);

    useEffect(() => {
        if (!chatFolders.length) {
            setActiveFolderId('');
            return;
        }

        if (!activeFolderId || !chatFolders.some((folder) => folder.folderId === activeFolderId)) {
            setActiveFolderId(chatFolders[0].folderId);
        }
    }, [chatFolders, activeFolderId]);

    useEffect(() => {
        if (!activeFolder) {
            setFolderDraftName('');
            setFolderDraftColor('#086954');
            return;
        }

        setFolderDraftName(activeFolder.name);
        setFolderDraftColor(activeFolder.color || '#086954');
    }, [activeFolder?.folderId, activeFolder?.name, activeFolder?.color]);

    // Search users for new chat (Use recents from chats if empty)
    useEffect(() => {
        if (!userSearchQuery.trim()) {
            const recentUsersMap = new Map();
            safeChats.forEach(chat => {
                if (!chat.isGroup && !chat.isSavedMessages) {
                    chat.participants?.forEach(p => {
                        if (p && typeof p === 'object' && p._id && String(p._id) !== String(user?._id)) {
                            recentUsersMap.set(p._id, p);
                        }
                    });
                }
            });
            setSearchUsers(Array.from(recentUsersMap.values()));
            setIsSearching(false);
            return;
        }

        const controller = new AbortController();
        const timer = setTimeout(async () => {
            setIsSearching(true);
            try {
                const { data } = await api.get(`/users?search=${encodeURIComponent(userSearchQuery)}`, { signal: controller.signal });
                setSearchUsers(data.users || []);
            } catch (error) {
                if (!controller.signal.aborted) toast.error('Could not search people');
            } finally {
                if (!controller.signal.aborted) setIsSearching(false);
            }
        }, 300);

        return () => { clearTimeout(timer); controller.abort(); };
    }, [userSearchQuery, safeChats, user?._id]);

    useEffect(() => {
        if (!showJoinGroup) {
            setInvitePreview(null);
            setIsLoadingInvitePreview(false);
            return undefined;
        }

        const inviteCode = extractInviteCode(inviteCodeInput);
        setInvitePreview(null);
        if (!/^[a-z0-9_-]{1,96}$/i.test(inviteCode)) {
            setIsLoadingInvitePreview(false);
            return;
        }
        let current = true;
        setIsLoadingInvitePreview(true);
        const timer = setTimeout(async () => {
            try {
                const invite = await getInviteInfo(inviteCode, { silent: true });
                if (current) setInvitePreview(invite);
            } catch {
                if (current) setInvitePreview(null);
            } finally {
                if (current) setIsLoadingInvitePreview(false);
            }
        }, 280);
        return () => { current = false; clearTimeout(timer); };
    }, [showJoinGroup, inviteCodeInput, getInviteInfo]);

    useEffect(() => () => {
        if (groupAvatarPreview) {
            URL.revokeObjectURL(groupAvatarPreview);
        }
    }, [groupAvatarPreview]);

    const handleStartChat = async (userId) => {
        try {
            await createChat(userId);
            closeCreationPanels();
            toast.success('Chat started!');
        } catch {
            toast.error('Failed to start chat');
        }
    };

    const handleCreateGroup = async () => {
        if (!groupName.trim()) {
            toast.error('Group name is required');
            return;
        }
        if (selectedUsers.length < 2) {
            toast.error('Select at least 2 members');
            return;
        }

        try {
            const payload = new FormData();
            payload.append('name', groupName);
            selectedUsers.forEach((member) => payload.append('participants[]', member._id));
            if (groupAvatarFile) {
                payload.append('groupAvatar', groupAvatarFile);
            }

            await api.post('/chats/group', payload, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            closeCreationPanels();
            fetchChats(); // Refresh list
            toast.success('Group created!');
        } catch (error) {
            console.error(error);
            toast.error('Failed to create group');
        }
    };
    const handleGroupAvatarPicked = (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (groupAvatarPreview) {
            URL.revokeObjectURL(groupAvatarPreview);
        }

        setGroupAvatarFile(file);
        setGroupAvatarPreview(URL.createObjectURL(file));
    };
    const handleJoinGroup = async () => {
        const inviteCode = extractInviteCode(inviteCodeInput);
        if (!inviteCode) {
            toast.error('Paste a valid invite code or link');
            return;
        }

        try {
            await joinGroupViaInvite(inviteCode);
            closeCreationPanels();
        } catch (error) {
            console.error('Join group error:', error);
        }
    };

    const toggleUserSelection = (user) => {
        if (selectedUsers.find(u => u._id === user._id)) {
            setSelectedUsers(prev => prev.filter(u => u._id !== user._id));
        } else {
            setSelectedUsers(prev => [...prev, user]);
        }
    };

    const handleToggleContact = async (targetUser) => {
        try {
            if (targetUser.isContact) {
                await removeContact(targetUser._id);
                setSearchUsers((prev) => prev.map((entry) => entry._id === targetUser._id ? {
                    ...entry,
                    isContact: false,
                    preferredName: '',
                    displayName: entry.name,
                } : entry));
                toast.success('Contact removed');
            } else {
                const preferredName = window.prompt('Save contact as', getDisplayName(targetUser, user) || targetUser.name || '');
                if (preferredName === null) {
                    return;
                }
                await addContact(targetUser._id, preferredName);
                const nextDisplayName = preferredName.trim() || targetUser.name;
                setSearchUsers((prev) => prev.map((entry) => entry._id === targetUser._id ? {
                    ...entry,
                    isContact: true,
                    preferredName: nextDisplayName,
                    displayName: nextDisplayName,
                } : entry));
                toast.success('Contact saved');
            }
            fetchStatuses();
        } catch (error) {
            toast.error(error.message);
        }
    };

    const handleOpenCollections = async () => {
        setShowCollections(true);
        fetchBookmarkCollections().catch(() => { });
    };

    const handleOpenReminders = async () => {
        setShowReminders(true);
        fetchReminders().catch(() => { });
    };

    const handleOpenBookmarkedChat = async (message) => {
        const chatId = message?.chatId?._id || message?.chatId;
        const targetChat = (chats || []).find((entry) => `${entry._id}` === `${chatId}`);
        const fallbackChat = safeChats.find((entry) => `${entry._id}` === `${chatId}`);
        if (!targetChat && !fallbackChat) {
            toast.error('Open this chat from your inbox first');
            return;
        }

        await setActiveChat(targetChat || fallbackChat);
        setShowCollections(false);
    };

    const handleOpenReminderChat = async (reminder) => {
        const chatId = reminder?.messageId?.chatId?._id || reminder?.messageId?.chatId;
        const targetChat = (chats || []).find((entry) => `${entry._id}` === `${chatId}`);
        const fallbackChat = safeChats.find((entry) => `${entry._id}` === `${chatId}`);
        if (!targetChat && !fallbackChat) {
            toast.error('Open this chat from your inbox first');
            return;
        }

        await setActiveChat(targetChat || fallbackChat);
        setShowReminders(false);
    };

    const getReminderPreview = (message) => {
        if (!message) return 'Reminder';
        if (message.isDeleted) return 'Deleted message';
        if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
        if (message.type === 'poll') return message.poll?.question || 'Poll reminder';
        if (message.type === 'image') return message.text || 'Photo';
        if (message.type === 'video') return message.text || 'Video';
        if (message.type === 'audio') return 'Voice message';
        if (message.type === 'document') return message.fileName || message.text || 'Document';
        return message.text || 'Message reminder';
    };

    const persistFolders = async (nextFolders, successMessage) => {
        try {
            const savedFolders = await saveChatFolders(nextFolders);
            if (successMessage) {
                toast.success(successMessage);
            }

            if (savedFolders.length > 0 && !savedFolders.some((folder) => folder.folderId === activeFolderId)) {
                setActiveFolderId(savedFolders[0].folderId);
            }

            if (savedFolders.length === 0) {
                setActiveFolderId('');
                if (chatFilter.startsWith('folder:')) {
                    setChatFilter('all');
                }
            }
        } catch (error) {
            toast.error(error.message);
        }
    };

    const handleCreateFolder = async () => {
        const normalizedNewFolderName = newFolderName.trim();
        if (!normalizedNewFolderName) {
            toast.error('Folder name is required');
            return;
        }

        const folderId = globalThis.crypto?.randomUUID?.() || `folder-${Date.now()}`;
        const nextFolders = [
            ...chatFolders,
            {
                folderId,
                name: normalizedNewFolderName,
                color: newFolderColor,
                chatIds: [],
            },
        ];

        await persistFolders(nextFolders, 'Folder created');
        setActiveFolderId(folderId);
        setNewFolderName('');
        setNewFolderColor('#086954');
    };

    const handleSaveFolderMeta = async () => {
        if (!activeFolder) return;

        const normalizedName = folderDraftName.trim();
        if (!normalizedName) {
            toast.error('Folder name is required');
            return;
        }

        const nextFolders = chatFolders.map((folder) =>
            folder.folderId === activeFolder.folderId
                ? { ...folder, name: normalizedName, color: folderDraftColor }
                : folder
        );

        await persistFolders(nextFolders, 'Folder updated');
    };

    const handleDeleteFolder = async (folderId) => {
        const nextFolders = chatFolders.filter((folder) => folder.folderId !== folderId);
        await persistFolders(nextFolders, 'Folder deleted');
    };

    const handleToggleChatInFolder = async (folderId, chatId) => {
        const nextFolders = chatFolders.map((folder) => {
            if (folder.folderId !== folderId) return folder;
            const hasChat = (folder.chatIds || []).some((id) => `${id}` === `${chatId}`);
            return {
                ...folder,
                chatIds: hasChat
                    ? (folder.chatIds || []).filter((id) => `${id}` !== `${chatId}`)
                    : [...(folder.chatIds || []), chatId],
            };
        });

        await persistFolders(nextFolders, 'Folder membership updated');
    };

    return (
        <>
        <aside className="inbox relative w-full h-full min-w-0 flex flex-col overflow-hidden"
            onKeyDown={e => { if (e.key === 'Escape') { setMenu(false); closeCreationPanels(); setShowFolderManager(false); } }}>
            <header className="inbox-top flex items-center gap-1">
                <Brand />
                <button className="icon-button ml-auto" title={viewingStatus ? 'Back to chats' : 'Status updates'}
                    aria-pressed={viewingStatus} onClick={() => onOpenStatusPage(!viewingStatus)}>
                    {viewingStatus ? <MessageCircle size={20} /> : <CircleDashed size={21} />}
                </button>
                <button className="icon-button" aria-label="Inbox menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                    <MoreHorizontal size={22} />
                </button>
                <button className="new-chat" aria-label="New chat" title="New chat" onClick={openNew}><PenLine size={18} /></button>
                {menu && <>
                    <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
                    <div className="pop-menu glass-card absolute right-4 top-16 p-1 z-30 w-64">
                        {[
                            [Bookmark, 'Saved messages', openSavedMessages],
                            [Library, 'Collections', handleOpenCollections],
                            [BellRing, 'Reminders', handleOpenReminders],
                            [Archive, 'Archived chats', () => setChatFilter('archived')],
                            [Folder, 'Manage folders', () => setShowFolderManager(true)],
                            [user?.hidePresence ? Eye : EyeOff, user?.hidePresence ? 'Show online status' : 'Hide online status', togglePresence],
                            [LogOut, 'Sign out', () => setShowLogoutConfirm(true)],
                        ].map(([Icon, label, action]) => (
                            <button key={label} onClick={() => { setMenu(false); action(); }}>
                                <Icon size={17} /> {label}
                            </button>
                        ))}
                    </div>
                </>}
            </header>
            <div className="inbox-tools">
                <label className="inbox-search flex items-center gap-3">
                    <Search size={18} />
                    <input type="search" onKeyDown={e => {
                        if (e.nativeEvent.isComposing) return;
                        const first = e.currentTarget.closest('.inbox')?.querySelector('.chat-row');
                        if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
                        if (e.key === 'Enter' && searchQuery.trim()) first?.click();
                    }} className="min-w-0 flex-1" aria-label="Search chats and people" value={searchQuery}
                        placeholder="Search chats and people" onChange={e => setSearchQuery(e.target.value)} />
                </label>
                <nav className="filters flex items-center gap-1 overflow-x-auto no-scrollbar" aria-label="Filter chats">
                    {[
                        ['all', 'All'], ['unread', 'Unread' + (unread ? ' ' + unread : '')],
                        ['groups', 'Groups'], ['pinned', 'Pinned'],
                        ...(chatFilter === 'archived' ? [['archived', 'Archived']] : []),
                        ...chatFolders.map(f => ['folder:' + f.folderId, f.name]),
                    ].map(([value, label]) => (
                        <button key={value} aria-pressed={value === chatFilter}
                            onClick={() => { setChatFilter(value); onOpenStatusPage(false); }}>{label}</button>
                    ))}
                </nav>
            </div>
            <div className="min-h-0 overflow-y-auto flex-1">
                {showFolderManager && (
                    <div className="glass-card rounded-[24px] p-4 animate-slide-up">
                        <div className="flex items-center justify-between gap-3 mb-3">
                            <div>
                                <p className="text-sm font-semibold">Chat folders</p>
                                <p className="text-xs opacity-45">Create focused inboxes for work, family, priority chats, or anything else.</p>
                            </div>
                                <button aria-label="Close folders"
                                    onClick={() => setShowFolderManager((current) => !current)}
                                    className="p-2 rounded-xl hover:bg-white/5"
                                >
                                    <X className="w-4 h-4 opacity-55" />
                                </button>
                        </div>

                        <div className="rounded-2xl border border-white/8 bg-white/5 p-3 mb-3">
                            <label className="text-xs opacity-50 block mb-1">New folder</label>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    type="text"
                                    value={newFolderName}
                                    onChange={(event) => setNewFolderName(event.target.value)}
                                    placeholder="Priority, Work, Family..."
                                    className="input-glass py-2 text-sm"
                                />
                                <div className="flex items-center gap-2">
                                    {folderColorOptions.map((color) => (
                                        <button
                                            key={color}
                                            type="button"
                                            onClick={() => setNewFolderColor(color)}
                                            className={`w-8 h-8 rounded-full border-2 transition-transform ${newFolderColor === color ? 'scale-110 border-white/70' : 'border-transparent'}`}
                                            style={{ backgroundColor: color }}
                                        />
                                    ))}
                                    <button
                                        onClick={handleCreateFolder}
                                        className="btn-primary px-3 py-2 text-sm whitespace-nowrap"
                                    >
                                        <span className="flex items-center gap-2"><Plus className="w-4 h-4" /> Create</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {chatFolders.length > 0 && (
                            <div className="space-y-3">
                                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                                    {chatFolders.map((folder) => (
                                        <button
                                            key={folder.folderId}
                                            onClick={() => setActiveFolderId(folder.folderId)}
                                            className={`badge-pill whitespace-nowrap transition-all ${activeFolderId === folder.folderId ? 'text-white shadow-[0_10px_22px_rgba(111,107,255,0.24)]' : ''}`}
                                            style={activeFolderId === folder.folderId
                                                ? { background: 'var(--gradient-primary)' }
                                                : { borderColor: `${folder.color}33`, color: folder.color }}
                                        >
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: folder.color }} />
                                            {folder.name}
                                        </button>
                                    ))}
                                </div>

                                {activeFolder && (
                                    <div className="rounded-2xl border border-white/8 bg-white/5 p-3 space-y-3">
                                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                                            <input
                                                type="text"
                                                value={folderDraftName}
                                                onChange={(event) => setFolderDraftName(event.target.value)}
                                                placeholder="Folder name"
                                                className="input-glass py-2 text-sm"
                                            />
                                            <button
                                                onClick={handleSaveFolderMeta}
                                                className="btn-glass px-3 py-2 text-sm whitespace-nowrap"
                                            >
                                                Save folder
                                            </button>
                                        </div>
                                        <div className="flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                {folderColorOptions.map((color) => (
                                                    <button
                                                        key={color}
                                                        type="button"
                                                        onClick={() => setFolderDraftColor(color)}
                                                        className={`w-7 h-7 rounded-full border-2 transition-transform ${folderDraftColor === color ? 'scale-110 border-white/70' : 'border-transparent'}`}
                                                        style={{ backgroundColor: color }}
                                                    />
                                                ))}
                                            </div>
                                            <button
                                                onClick={() => handleDeleteFolder(activeFolder.folderId)}
                                                className="p-2 rounded-xl hover:bg-red-500/10 text-red-300"
                                                title="Delete folder"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>

                                        <div>
                                            <p className="text-xs opacity-45 mb-2">Assign chats</p>
                                            <div className="max-h-48 overflow-y-auto space-y-2">
                                                {safeChats.map((chat) => {
                                                    const isAssigned = (activeFolder.chatIds || []).some((id) => `${id}` === `${chat._id}`);
                                                    return (
                                                        <button
                                                            key={chat._id}
                                                            type="button"
                                                            onClick={() => handleToggleChatInFolder(activeFolder.folderId, chat._id)}
                                                            className={`w-full rounded-2xl border px-3 py-3 text-left transition-colors ${isAssigned ? 'border-primary-400/30 bg-primary-500/10' : 'border-white/8 bg-white/5 hover:bg-white/8'}`}
                                                        >
                                                            <div className="flex items-center justify-between gap-3">
                                                                <div className="min-w-0">
                                                                    <p className="text-sm font-medium truncate">{formatFolderChatLabel(chat)}</p>
                                                                    <p className="text-xs opacity-45 truncate">
                                                                        {chat.isSavedMessages ? 'Personal cloud' : chat.isGroup ? `${(chat.participants || []).filter(Boolean).length} members` : 'Direct chat'}
                                                                    </p>
                                                                </div>
                                                                {isAssigned && <Check className="w-4 h-4 text-primary-300 flex-shrink-0" />}
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                                {safeChats.length === 0 && (
                                                    <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-4 text-sm opacity-55">
                                                        Chats will appear here once you have conversations to organize.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <ChatList filterMode={chatFilter} showSavedMessages={false} onSelect={() => onOpenStatusPage(false)} />
            </div>
            <footer className="inbox-footer flex items-center gap-1">
                <button onClick={onProfileClick} className="flex items-center gap-3 text-left min-w-0 flex-1">
                    <div className="rounded-full overflow-hidden w-10 h-10 shrink-0">
                        {user?.avatar ? <img src={user.avatar} alt="" className="object-cover w-full h-full" /> : <AvatarFallback name={user?.name} />}
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{user?.name}</p>
                        <p className="text-xs muted truncate">{!connected ? 'Reconnecting…' : user?.hidePresence ? 'Online status hidden' : '@' + user?.username}</p>
                    </div>
                </button>
                <ThemeToggle />
                <button className="icon-button" title="Profile and settings" onClick={onProfileClick}><Settings size={19} /></button>
            </footer>

            {/* New Chat / Group Panel */}
            {(showNewChat || showNewGroup || showJoinGroup) && (
                <div className="creation-panel absolute inset-0 overflow-y-auto z-30 animate-slide-up">
                    <div className="glass-card p-4">
                        <div className="flex items-center justify-between mb-2">
                            <h3 className="text-sm font-semibold flex items-center gap-2">
                                {showNewGroup ? <Users className="w-4 h-4 text-primary-400" /> : showJoinGroup ? <Link2 className="w-4 h-4 text-primary-400" /> : <MessageCircle className="w-4 h-4 text-primary-400" />}
                                {showNewGroup ? 'New Group' : showJoinGroup ? 'Join Group' : 'New Chat'}
                            </h3>
                            <div className="flex gap-2">
                                {!showNewGroup && !showJoinGroup && (
                                    <button
                                        onClick={() => { setShowNewGroup(true); setShowNewChat(false); setShowJoinGroup(false); }}
                                        className="text-xs text-primary-400 hover:text-primary-300 transition-colors"
                                    >
                                        Create Group
                                    </button>
                                )}
                                {!showJoinGroup && (
                                    <button
                                        onClick={() => { setShowJoinGroup(true); setShowNewChat(false); setShowNewGroup(false); }}
                                        className="text-xs text-primary-400 hover:text-primary-300 transition-colors"
                                    >
                                        Join Group
                                    </button>
                                )}
                                {!showNewChat && !showNewGroup && (
                                    <button
                                        onClick={() => { setShowNewChat(true); setShowNewGroup(false); setShowJoinGroup(false); }}
                                        className="text-xs text-primary-400 hover:text-primary-300 transition-colors"
                                    >
                                        New Chat
                                    </button>
                                )}
                                <button aria-label="Close new chat" onClick={closeCreationPanels}>
                                    <X className="w-4 h-4 opacity-40 hover:opacity-80" />
                                </button>
                            </div>
                        </div>

                        {showJoinGroup ? (
                            <div className="space-y-3">
                                <p className="text-xs opacity-50">
                                    Paste a Vibely invite link or just the invite code to preview the group before joining.
                                </p>
                                <input
                                    type="text"
                                    value={inviteCodeInput}
                                    onChange={(e) => setInviteCodeInput(e.target.value)}
                                    placeholder="Paste invite link or code..."
                                    className="input-glass py-2 text-sm w-full"
                                    autoFocus
                                />
                                {isLoadingInvitePreview && (
                                    <p className="text-[11px] opacity-40">Checking invite…</p>
                                )}
                                {!!inviteCodeInput && !isLoadingInvitePreview && !invitePreview &&
                                    <p role="status" className="muted text-sm">This invitation is unavailable. Check the link.</p>}
                                {invitePreview && (
                                    <div className="rounded-2xl border border-white/8 bg-white/5 p-4">
                                        <div className="flex items-center gap-3 mb-3">
                                            <div className="w-12 h-12 rounded-full overflow-hidden ring-1 ring-white/10 flex-shrink-0">
                                                {invitePreview.groupAvatar ? (
                                                    <img src={invitePreview.groupAvatar} alt={invitePreview.groupName} className="w-full h-full object-cover" />
                                                ) : (
                                                    <AvatarFallback name={invitePreview.groupName} className="text-sm" variant="group" icon={<Users className="w-5 h-5" />} />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold truncate">{invitePreview.groupName}</p>
                                                <p className="text-xs opacity-45 truncate">
                                                    {invitePreview.memberCount} members
                                                    {invitePreview.groupAdmin?.name ? ` • Owner: ${invitePreview.groupAdmin.name}` : ''}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex gap-2 flex-wrap">
                                            {invitePreview.joinApprovalEnabled && (
                                                <span className="badge-pill">Approval required</span>
                                            )}
                                            {invitePreview.alreadyJoined && (
                                                <span className="badge-pill !bg-primary-500/15 !text-primary-200">Already joined</span>
                                            )}
                                            {invitePreview.pendingRequest && (
                                                <span className="badge-pill !bg-amber-500/10 !text-amber-200">Request pending</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <button
                                    disabled={!invitePreview || isLoadingInvitePreview}
                                    onClick={handleJoinGroup}
                                    className="w-full btn-primary px-4 py-2.5 text-sm"
                                >
                                    {invitePreview?.alreadyJoined ? 'Open Group' : invitePreview?.pendingRequest ? 'Check Request' : 'Join Group'}
                                </button>
                            </div>
                        ) : (
                            <>
                        {showNewGroup && (
                            <div className="mb-3">
                                <label className="text-xs opacity-50 block mb-2">Group Icon</label>
                                <div className="flex items-center gap-3 mb-3">
                                    <div className="w-14 h-14 rounded-full overflow-hidden ring-1 ring-white/10 flex-shrink-0">
                                        {groupAvatarPreview ? (
                                            <img src={groupAvatarPreview} alt="Group icon preview" className="w-full h-full object-cover" />
                                        ) : (
                                            <AvatarFallback name={groupName || 'Group'} className="text-base" variant="group" icon={<Users className="w-5 h-5" />} />
                                        )}
                                    </div>
                                    <label className="btn-glass px-3 py-2 text-sm cursor-pointer">
                                        <span className="flex items-center gap-2"><Plus className="w-4 h-4" /> {groupAvatarFile ? 'Change Icon' : 'Add Icon'}</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            onChange={handleGroupAvatarPicked}
                                            className="hidden"
                                        />
                                    </label>
                                </div>
                                <label className="text-xs opacity-50 block mb-1">Group Name</label>
                                <input
                                    type="text"
                                    value={groupName}
                                    onChange={(e) => setGroupName(e.target.value)}
                                    placeholder="Enter group name..."
                                    className="input-glass py-2 text-sm w-full mb-2"
                                />
                                <div className="flex gap-2 mb-2 overflow-x-auto pb-1">
                                    {selectedUsers.map(u => (
                                        <div key={u._id} className="flex items-center gap-1 bg-primary-500/20 px-2 py-1 rounded-full text-xs whitespace-nowrap">
                                            <span>{u.name}</span>
                                            <button onClick={() => toggleUserSelection(u)}><X className="w-3 h-3 hover:text-red-400" /></button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <input
                            type="text"
                            value={userSearchQuery}
                            onChange={(e) => setUserSearchQuery(e.target.value)}
                            placeholder="Search by name or username..."
                            className="input-glass py-2 text-sm mb-2"
                            autoFocus
                        />

                        {isSearching && (
                            <p className="text-[11px] opacity-40 mb-2">Searching users...</p>
                        )}

                        <div className="max-h-56 overflow-y-auto space-y-1">
                            {safeSearchUsers.map((u) => {
                                const isSelected = selectedUsers.find(sel => sel._id === u._id);
                                const displayName = getDisplayName(u, user);
                                return (
                                    <div
                                        key={u._id}
                                        className={`w-full flex items-center gap-2 sm:gap-3 p-2 rounded-xl transition-colors text-left ${isSelected ? 'bg-primary-500/20' : 'hover:bg-white/5'}`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => showNewGroup ? toggleUserSelection(u) : handleStartChat(u._id)}
                                            className="flex items-center gap-3 text-left flex-1 min-w-0"
                                        >
                                            <div className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0 relative">
                                                {u.avatar ? (
                                                    <img src={u.avatar} alt={u.name} className="w-full h-full object-cover" />
                                                ) : (
                                                    <AvatarFallback name={u.name} className="text-sm" />
                                                )}
                                                {isSelected && (
                                                    <div className="absolute inset-0 bg-primary-500/60 flex items-center justify-center">
                                                        <Check className="w-5 h-5 text-white" />
                                                    </div>
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium truncate">{displayName}</p>
                                                {displayName !== u.name && (
                                                    <p className="text-[11px] opacity-35 truncate">{u.name}</p>
                                                )}
                                                <p className="text-xs opacity-40 truncate">@{u.username}</p>
                                            </div>
                                        </button>
                                        {!showNewGroup && (
                                            <button
                                                type="button"
                                                onClick={() => handleToggleContact(u)}
                                                className="p-2 rounded-lg hover:bg-white/10 flex-shrink-0"
                                                title={u.isContact ? 'Remove contact' : 'Add contact'}
                                            >
                                                {u.isContact ? <UserRoundMinus className="w-4 h-4 text-red-300" /> : <UserRoundPlus className="w-4 h-4 text-primary-300" />}
                                            </button>
                                        )}
                                    </div>
                                )
                            })}
                        </div>

                        {showNewGroup && (
                            <button
                                onClick={handleCreateGroup}
                                className="w-full mt-3 py-2 bg-primary-500 hover:bg-primary-600 rounded-lg text-white text-sm font-medium transition-colors"
                            >
                                Create Group ({selectedUsers.length})
                            </button>
                        )}
                            </>
                        )}
                    </div>
                </div>
            )}

            {showCollections && (
                <div className="fixed inset-0 z-40 flex items-center justify-center p-4" onClick={() => setShowCollections(false)}>
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
                    <div
                        className="relative w-full max-w-3xl glass-panel rounded-[32px] border border-white/10 p-4 sm:p-5 max-h-[85dvh] overflow-hidden animate-slide-up"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-center justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-base font-semibold">Bookmark Collections</h3>
                                <p className="text-xs opacity-45 mt-1">Browse saved references, idea boards, and important messages across your chats.</p>
                            </div>
                            <button onClick={() => setShowCollections(false)} className="p-2 rounded-xl hover:bg-white/5">
                                <X className="w-4 h-4 opacity-60" />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4 max-h-[70dvh]">
                            <div className="space-y-2 overflow-y-auto pr-1">
                                {safeBookmarkCollections.map((collection) => (
                                    <div key={collection._id} className="rounded-2xl border border-white/8 bg-white/5 px-3 py-3">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: collection.color || '#086954' }} />
                                            <p className="text-sm font-semibold truncate">{collection.name}</p>
                                        </div>
                                        <p className="text-xs opacity-45 mt-1">
                                            {(collection.items || []).length} item{(collection.items || []).length === 1 ? '' : 's'}
                                        </p>
                                    </div>
                                ))}
                                {!isLoadingBookmarkCollections && safeBookmarkCollections.length === 0 && (
                                    <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-5 text-sm opacity-55">
                                        Save a message into a collection to see it here.
                                    </div>
                                )}
                            </div>

                            <div className="overflow-y-auto space-y-4 pr-1">
                                {isLoadingBookmarkCollections ? (
                                    <div className="flex items-center justify-center py-12">
                                        <div className="w-6 h-6 border-2 border-primary-400/30 border-t-primary-400 rounded-full animate-spin" />
                                    </div>
                                ) : (
                                    safeBookmarkCollections.map((collection) => (
                                        <section key={collection._id} className="glass-card rounded-3xl p-4 sm:p-5">
                                            <div className="flex items-center gap-2 mb-3">
                                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: collection.color || '#086954' }} />
                                                <h4 className="font-semibold text-sm">{collection.name}</h4>
                                            </div>
                                            <div className="space-y-2">
                                                {(collection.items || []).map((item) => (
                                                    <button
                                                        key={`${collection._id}-${item.messageId?._id || item.messageId}`}
                                                        onClick={() => handleOpenBookmarkedChat(item.messageId)}
                                                        className="w-full rounded-2xl border border-white/8 bg-white/5 px-3 py-3 text-left hover:bg-white/8 transition-colors"
                                                    >
                                                        <div className="flex items-center justify-between gap-3 mb-1">
                                                            <p className="text-sm font-semibold truncate">
                                                                {item.messageId?.senderId?.name || 'Saved message'}
                                                            </p>
                                                            <span className="text-[11px] opacity-40 whitespace-nowrap">
                                                                {new Date(item.addedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs opacity-55 truncate">
                                                            {getBookmarkedMessagePreview(item.messageId)}
                                                        </p>
                                                    </button>
                                                ))}
                                                {(collection.items || []).length === 0 && (
                                                    <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-4 text-sm opacity-55">
                                                        This collection is empty right now.
                                                    </div>
                                                )}
                                            </div>
                                        </section>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showReminders && (
                <div className="fixed inset-0 z-40 flex items-center justify-center p-4" onClick={() => setShowReminders(false)}>
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
                    <div
                        className="relative w-full max-w-2xl glass-panel rounded-[32px] border border-white/10 p-4 sm:p-5 max-h-[85dvh] overflow-hidden animate-slide-up"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-center justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-base font-semibold">Reminders</h3>
                                <p className="text-xs opacity-45 mt-1">Timed nudges for messages you want to revisit later.</p>
                            </div>
                            <button onClick={() => setShowReminders(false)} className="p-2 rounded-xl hover:bg-white/5">
                                <X className="w-4 h-4 opacity-60" />
                            </button>
                        </div>

                        <div className="max-h-[70dvh] overflow-y-auto space-y-3 pr-1">
                            {isLoadingReminders ? (
                                <div className="flex items-center justify-center py-12">
                                    <div className="w-6 h-6 border-2 border-primary-400/30 border-t-primary-400 rounded-full animate-spin" />
                                </div>
                            ) : safeReminders.length > 0 ? (
                                safeReminders.map((reminder) => (
                                    <div key={reminder._id} className="rounded-2xl border border-white/8 bg-white/5 px-4 py-4">
                                        <div className="flex items-start justify-between gap-3">
                                            <button
                                                onClick={() => handleOpenReminderChat(reminder)}
                                                className="min-w-0 flex-1 text-left"
                                            >
                                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                                    <p className="text-sm font-semibold truncate">
                                                        {reminder.messageId?.senderId?.name || 'Message reminder'}
                                                    </p>
                                                    <span className={`badge-pill ${reminder.status === 'triggered' ? '!bg-primary-500/15 !text-primary-200' : ''}`}>
                                                        {reminder.status === 'triggered' ? 'Due now' : 'Scheduled'}
                                                    </span>
                                                </div>
                                                <p className="text-xs opacity-55 truncate mb-2">
                                                    {getReminderPreview(reminder.messageId)}
                                                </p>
                                                <p className="text-[11px] opacity-40">
                                                    {new Date(reminder.status === 'triggered' ? (reminder.triggeredAt || reminder.remindAt) : reminder.remindAt).toLocaleString([], {
                                                        month: 'short',
                                                        day: 'numeric',
                                                        hour: 'numeric',
                                                        minute: '2-digit',
                                                    })}
                                                </p>
                                            </button>
                                            <button
                                                onClick={() => deleteReminder(reminder._id)}
                                                className="p-2 rounded-xl hover:bg-red-500/10 text-red-300 flex-shrink-0"
                                                title="Remove reminder"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-8 text-center text-sm opacity-55">
                                    Add a reminder from any message bubble to see it here.
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </aside>

            <Modal isOpen={showLogoutConfirm} onClose={() => setShowLogoutConfirm(false)} title="Sign out of Vibely?">
                <p className="text-sm muted mb-5">This signs you out in all tabs of this browser and clears queued messages.</p>
                <div className="flex justify-end gap-2">
                    <button className="btn-glass" onClick={() => setShowLogoutConfirm(false)}>Cancel</button>
                    <button className="btn-primary" onClick={logout}>Sign out</button>
                </div>
            </Modal>
        </>
    );
}
