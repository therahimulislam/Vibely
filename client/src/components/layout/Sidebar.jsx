// client/src/components/layout/Sidebar.jsx
// Left sidebar with header, search, chat list, and status shortcuts

import { useState, useEffect } from 'react';
import { Phone, ArrowLeft, ChevronRight, Camera } from 'lucide-react';
import CallHistory from '../call/CallHistory';
import SignOutDialog from '../user/SignOutDialog';
import usePrivacy from '../../store/usePrivacy';
import { ShieldCheck, Search, Plus, Settings, MoreHorizontal, CircleDashed, Folder, EyeOff, Eye, Library, Archive, PenLine, LogOut, MessageCircle, X, Users, Check, Bookmark, Trash2, BellRing, Link2 } from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import useChatStore from '../../store/useChatStore';
import People from './People';
import { RequestPreview } from '../chat/ChatRequest';
import AvatarCropModal from '../user/AvatarCropModal';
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
    const { user, saveChatFolders } = useAuthStore();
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
    const freshStatus = useStatusStore(s=>s.statuses.some(group=>group.hasUnviewed));
    const { reminders, isLoadingReminders, fetchReminders, deleteReminder } = useReminderStore();
    const [historyOpen,setHistoryOpen] = useState(false);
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
    const [requestTo,setRequestTo] = useState(null);
    const [creating,setCreating] = useState(false);
    const [avatarCrop,setAvatarCrop] = useState(null);
    const [userSearchQuery, setUserSearchQuery] = useState('');
    const [inviteCodeInput, setInviteCodeInput] = useState(initialInvite || '');
    const [invitePreview, setInvitePreview] = useState(null);
    const [isLoadingInvitePreview, setIsLoadingInvitePreview] = useState(false);
    const [chatFilter, setChatFilter] = useState('all');
    const [activeFolderId, setActiveFolderId] = useState('');
    const [newFolderName, setNewFolderName] = useState('');
    const [newFolderColor, setNewFolderColor] = useState('#086954');
    const [folderDraftName, setFolderDraftName] = useState('');
    const [folderDraftColor, setFolderDraftColor] = useState('#086954');
    const safeChats = Array.isArray(chats) ? chats : [];
    const safeBookmarkCollections = Array.isArray(bookmarkCollections) ? bookmarkCollections : [];
    const safeReminders = Array.isArray(reminders) ? reminders : [];
    const chatFolders = Array.isArray(user?.preferences?.chatFolders) ? user.preferences.chatFolders : [];
    const connected = useOutbox(state => state.connected);
    const [menu, setMenu] = useState(false);
    const requests = safeChats.filter(c=>c.requestStatus==='pending' && !c.archivedBy?.includes(user._id));
    const incoming = requests.filter(c=>(c.requestedBy?._id||c.requestedBy)!==user._id).length;
    useEffect(()=>{
        if(chatFilter==='requests' && !requests.length)setChatFilter('all');
    },[chatFilter,requests.length]);
    const unread = safeChats.filter(c => c.unreadCount?.[user?._id] && !c.archivedBy?.includes(user._id)).length;
    const openNew = () => {
        closeCreationPanels();
        setShowNewChat(true);
        setUserSearchQuery(searchQuery);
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
        setAvatarCrop(null);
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

    const finishCreation = () => {
        setSearchQuery('');
        onOpenStatusPage(false);
        setChatFilter('all');
        closeCreationPanels();
    };
    const handleStartChat = async (person) => {
        if(creating)return;
        const chat=safeChats.find(c=>!c.isGroup && !c.isSavedMessages && c.participants.some(p=>p?._id===person._id));
        if(chat){
            setActiveChat(chat);
            finishCreation();
            return;
        }
        setRequestTo(person);
    };
    const sendRequest = async () => {
        if(creating)return;
        setCreating(true);
        try {
            await createChat(requestTo._id);
            finishCreation();
        } catch(e) {
            toast.error(e.response?.data?.error || 'Failed to start chat');
        } finally {setCreating(false);setRequestTo(null);}
    };

    const handleCreateGroup = async () => {
        if (creating) return;
        if (!groupName.trim()) {
            toast.error('Group name is required');
            return;
        }
        if (selectedUsers.length < 2) {
            toast.error('Select at least 2 members');
            return;
        }

        setCreating(true);
        try {
            const payload = new FormData();
            payload.append('name', groupName.trim());
            selectedUsers.forEach((member) => payload.append('participants[]', member._id));
            if (groupAvatarFile) {
                payload.append('groupAvatar', groupAvatarFile);
            }

            const {data}=await api.post('/chats/group', payload, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setActiveChat(data.chat);
            finishCreation();
            fetchChats();
            toast.success('Group created!');
        } catch (error) {
            toast.error(error.response?.data?.error || 'Failed to create group');
        } finally {setCreating(false);}
    };
    const handleGroupAvatarPicked = (event) => {
        const file=event.target.files?.[0];
        event.target.value='';
        if(!file)return;
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>10*1024**2) {
            return toast.error('Choose a JPG, PNG or WebP up to 10 MB');
        }
        setAvatarCrop(file);
    };
    const handleJoinGroup = async () => {
        const inviteCode = extractInviteCode(inviteCodeInput);
        if (!inviteCode) {
            toast.error('Paste a valid invite code or link');
            return;
        }

        setCreating(true);
        try {
            await joinGroupViaInvite(inviteCode);
            finishCreation();
        } catch (error) {
            console.error('Join group error:', error);
        } finally {setCreating(false);}
    };

    const toggleUserSelection = (user) => {
        if (selectedUsers.find(u => u._id === user._id)) {
            setSelectedUsers(prev => prev.filter(u => u._id !== user._id));
        } else {
            setSelectedUsers(prev => [...prev, user]);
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
            onKeyDown={e => { if (e.key === 'Escape' && !e.target.closest('dialog') && !creating) { if(avatarCrop){setAvatarCrop(null);return;} setMenu(false); closeCreationPanels(); setShowFolderManager(false); } }}>
            <header className="inbox-top flex items-center gap-1">
                <Brand />
                <button className="icon-button ml-auto" title="Call history" aria-label="Call history" onClick={()=>setHistoryOpen(true)}><Phone size={18}/></button>
                <button className="icon-button" title={viewingStatus ? 'Back to chats' : 'Status updates'}
                    data-unread-status={freshStatus} aria-pressed={viewingStatus} onClick={() => onOpenStatusPage(!viewingStatus)}>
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
                            [ShieldCheck, 'Privacy & recovery', () => usePrivacy.getState().open({tab:'privacy'})],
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
                        const first = e.currentTarget.closest('.inbox')?.querySelector('.chat-row, .people .v-person');
                        if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
                        if (e.key === 'Enter' && searchQuery.trim()) first?.click();
                    }} className="min-w-0 flex-1" aria-label="Search chats and people" value={searchQuery}
                        maxLength={80} placeholder="Search chats and people" onChange={e => setSearchQuery(e.target.value)} />
                </label>
                <nav className="filters flex items-center gap-1 overflow-x-auto no-scrollbar" aria-label="Filter chats">
                    {[
                        ['all', 'All'],
                        ...(requests.length ? [['requests',incoming?'Requests '+incoming:'Requests']] : []),
                        ['unread', 'Unread' + (unread ? ' ' + unread : '')],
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

                <ChatList filterMode={chatFilter} showSavedMessages={false} onSelect={() => {setSearchQuery('');onOpenStatusPage(false);}} />
                {searchQuery.trim() && !showNewChat && !showNewGroup &&
                    <People inbox query={searchQuery} busy={creating} choose={handleStartChat}/>}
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

            {(showNewChat || showNewGroup || showJoinGroup) && (
                <section className="creation-panel spring-in" aria-label="Start a conversation">
                    <header className="people-head">
                        {!showNewChat && <button className="icon-button" aria-label="Back to new chat" disabled={creating} onClick={openNew}><ArrowLeft size={18}/></button>}
                        <h2>{showNewGroup?'New group':showJoinGroup?'Join group':'New chat'}</h2>
                        <button className="icon-button" aria-label="Close new chat" disabled={creating} onClick={closeCreationPanels}><X size={19}/></button>
                    </header>
                    {showJoinGroup ? <div className="people-form">
                        <p>Paste an invitation to preview the group before joining.</p>
                        <label>Invite link or code<input autoFocus value={inviteCodeInput} onChange={e=>setInviteCodeInput(e.target.value)}
                            placeholder="Paste invite link or code..." disabled={creating}/></label>
                        {isLoadingInvitePreview && <p role="status">Checking invite…</p>}
                        {!!inviteCodeInput && !isLoadingInvitePreview && !invitePreview && <p role="status">This invitation is unavailable. Check the link.</p>}
                        {invitePreview && <div className="invite-preview">
                            <span className="v-avatar">{invitePreview.groupAvatar?<img src={invitePreview.groupAvatar} alt=""/>:
                                <AvatarFallback name={invitePreview.groupName} variant="group"/>}</span>
                            <b>{invitePreview.groupName}</b>
                            <small>{invitePreview.memberCount} members {invitePreview.groupAdmin?.name && ' · Hosted by '+invitePreview.groupAdmin.name}</small>
                            <small>{invitePreview.alreadyJoined?'Already joined':invitePreview.pendingRequest?'Request pending':invitePreview.joinApprovalEnabled?'Approval required':''}</small>
                        </div>}
                        <button className="v-primary" disabled={!invitePreview || isLoadingInvitePreview || creating} onClick={handleJoinGroup}>
                            {invitePreview?.alreadyJoined?'Open Group':invitePreview?.pendingRequest?'Check Request':'Join Group'}<ChevronRight size={17}/>
                        </button>
                    </div>:<>
                        {showNewChat && <div className="people-actions">
                            <button onClick={()=>{setShowNewChat(false);setShowNewGroup(true);}}><Users size={21}/>Create Group</button>
                            <button onClick={()=>{setShowNewChat(false);setShowJoinGroup(true);}}><Link2 size={21}/>Join Group</button>
                        </div>}
                        {showNewGroup && <div className="people-form">
                            <div className="group-title">
                                <label className="group-icon">
                                    <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" aria-label="Group photo" onChange={handleGroupAvatarPicked}/>
                                    {groupAvatarPreview?<img src={groupAvatarPreview} alt="Group icon preview"/>:<Camera size={22}/>}
                                </label>
                                <label>Group name<input autoFocus maxLength={80} placeholder="Enter group name..." value={groupName} onChange={e=>setGroupName(e.target.value)}/></label>
                            </div>
                            {avatarCrop && <AvatarCropModal title="Group photo" file={avatarCrop} onCancel={()=>setAvatarCrop(null)} onConfirm={file=>{
                                setGroupAvatarFile(file); setGroupAvatarPreview(URL.createObjectURL(file)); setAvatarCrop(null);
                            }}/>}
                            {selectedUsers.length?<div className="people-chips">
                                {selectedUsers.map(person=><button key={person._id} aria-label={'Remove '+person.name} onClick={()=>toggleUserSelection(person)}>
                                    <span>{getDisplayName(person,user)}</span><X size={14}/></button>)}
                            </div>:<p>Choose at least two people to get started.</p>}
                        </div>}
                        <div className="v-search"><Search size={17}/>
                            <input autoFocus={showNewChat} type="search" aria-label="Find people" maxLength={80} value={userSearchQuery}
                                onChange={e=>setUserSearchQuery(e.target.value)} placeholder="Search by name or username..."
                                onKeyDown={e=>{
                                    if(e.nativeEvent.isComposing)return;
                                    const first=e.currentTarget.closest('section').querySelector('.v-person');
                                    if(e.key==='Enter' && userSearchQuery.trim())first?.click();
                                    if(e.key==='ArrowDown' && first){e.preventDefault();first.focus();}
                                }}/>
                        </div>
                        <People query={userSearchQuery} selected={showNewGroup?selectedUsers:undefined} busy={creating}
                            choose={showNewGroup?toggleUserSelection:handleStartChat}/>
                        {showNewGroup && <footer><button className="v-primary" disabled={creating || !groupName.trim() || selectedUsers.length<2}
                            onClick={handleCreateGroup}><Users size={17}/>{creating?'Creating…':'Create group ('+selectedUsers.length+')'}</button></footer>}
                    </>}
                </section>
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

            {requestTo && <RequestPreview person={requestTo} send={sendRequest} busy={creating} close={()=>setRequestTo(null)}/>}
            {historyOpen && <CallHistory onClose={()=>setHistoryOpen(false)}/>}
            <SignOutDialog open={showLogoutConfirm} onClose={() => setShowLogoutConfirm(false)} />
        </>
    );
}
