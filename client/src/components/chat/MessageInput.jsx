import VoiceRecorder from './VoiceRecorder';
import AttachmentPreview from './AttachmentPreview';
import GifPicker from './GifPicker';
import { mentionAt } from '../../utils/conversation';
import useCallStore from '../../store/useCallStore';
import PendingMessages from './PendingMessages';
// client/src/components/chat/MessageInput.jsx
// Message input with emoji picker, image upload, and floating send button

import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { ArrowUp, Smile, Image, X, Paperclip, FileText, BarChart3, Plus, Minus, Mic, Sparkles, Reply, CalendarDays, Clock3, Trash2, Edit3 } from 'lucide-react';
import useSocket from '../../hooks/useSocket';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import api from '../../api/axios';
import toast from 'react-hot-toast';
import { EMOJI_LIST } from '../../utils/constants';

export default function MessageInput({
    chatId,
    recipientId,
    disabled = false,
    isGroup = false,
    isGroupAdmin = false,
    groupSettings = {},
    disappearingMessages = {},
}) {
    const formatDateTimeLocal = (date) => {
        const pad = (value) => `${value}`.padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };
    const getDefaultScheduleTime = () => {
        const nextHour = new Date(Date.now() + 60 * 60 * 1000);
        nextHour.setSeconds(0, 0);
        return formatDateTimeLocal(nextHour);
    };
    const { user, saveChatDraft } = useAuthStore();
    const savedDraftText = (user?.preferences?.chatDrafts || []).find((entry) => `${entry.chatId}` === `${chatId}`)?.text || '';
    const [text, setText] = useState(savedDraftText);
    const [media, setMedia] = useState(null);
    const [mediaPreview, setMediaPreview] = useState(null);
    const [mediaType, setMediaType] = useState('text');
    const [isSending, setIsSending] = useState(false);
    const [showEmoji, setShowEmoji] = useState(false);
    const [showAttach, setShowAttach] = useState(false);
    const [isDocument, setIsDocument] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [showPollComposer, setShowPollComposer] = useState(false);
    const [pollQuestion, setPollQuestion] = useState('');
    const [pollOptions, setPollOptions] = useState(['', '']);
    const [isRecording, setIsRecording] = useState(false);
    const [voice, setVoice] = useState(null);
    const [uploadError, setUploadError] = useState('');
    const [dragging, setDragging] = useState(false);
    const [mention, setMention] = useState(null);
    const [selected, setSelected] = useState(0);
    const uploadId = useRef(null);
    const busy = useCallStore(state => state.isCalling || state.isInCall || state.isReceivingCall);
    const participants = useChatStore(state => state.activeChat?.participants);
    const suggestions = mention && !isRecording ? (participants || []).filter(member =>
        member?.username && member._id !== user._id &&
        [member.username, member.name].some(value => value?.toLowerCase().includes(mention.query))
    ).slice(0, 6) : [];
    const chooseMember = member => {
        const prefix = text.slice(0, mention.start) + '@' + member.username + ' ';
        setText(prefix + text.slice(mention.end).replace(/^ /, ''));
        setMention(null);
        requestAnimationFrame(() => {
            inputRef.current?.focus();
            inputRef.current?.setSelectionRange(prefix.length, prefix.length);
        });
    };
    const [showScheduleComposer, setShowScheduleComposer] = useState(false);
    const [scheduledFor, setScheduledFor] = useState(getDefaultScheduleTime());
    const [editingScheduledMessage, setEditingScheduledMessage] = useState(null);
    const [scheduledEditText, setScheduledEditText] = useState('');
    const [viewOnceEnabled, setViewOnceEnabled] = useState(false);
    const [showGif, setShowGif] = useState(false);
    const inputRef = useRef(null);
    const fileInputRef = useRef(null);
    const typingTimeoutRef = useRef(null);
    const { sendMessage, emitTyping, emitStopTyping } = useSocket();
    const {
        createPoll,
        createScheduledMessage,
        deleteScheduledMessage,
        updateScheduledMessage,
        scheduledMessages,
        isLoadingScheduledMessages,
        addMessage,
        replyingTo,
        clearReplyingTo,
    } = useChatStore();
    const adminOnlyMessages = isGroup && groupSettings?.adminOnlyMessages && !isGroupAdmin;
    const mediaBlocked = isGroup && groupSettings?.allowMemberMedia === false && !isGroupAdmin;
    const pollBlocked = isGroup && groupSettings?.allowMemberPolls === false && !isGroupAdmin;
    const composerDisabled = disabled || adminOnlyMessages;
    const formatDisappearingLabel = (hours) => {
        if (!hours) return 'Off';
        if (hours === 24) return '24h';
        if (hours === 168) return '7d';
        if (hours === 2160) return '90d';
        return `${hours}h`;
    };
    const isImageFile = (selectedFile) =>
        !!selectedFile && (selectedFile.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(selectedFile.name));
    const isVideoFile = (selectedFile) =>
        !!selectedFile && (selectedFile.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(selectedFile.name));
    const persistDraft = useCallback(async (nextText) => {
        if (!chatId || user?._id !== useAuthStore.getState().user?._id) return;
        try {
            await saveChatDraft(chatId, nextText);
        } catch (error) {
            if (error.code !== 'ERR_CANCELED') toast.error('Draft waiting to sync', { id: 'draft-sync' });
        }
    }, [chatId, saveChatDraft, user?._id]);

    const getReplyPreview = (message) => {
        if (!message) return '';
        if (message.isDeleted) return 'Deleted message';
        if (message.viewOnce?.enabled) return message.type === 'video' ? 'View once video' : 'View once photo';
        if (message.type === 'poll') return message.poll?.question || 'Poll';
        if (message.type === 'image') return message.text || 'Photo';
        if (message.type === 'video') return message.text || 'Video';
        if (message.type === 'audio') return 'Voice message';
        if (message.type === 'document') return message.fileName || message.text || 'Document';
        return message.text || 'Message';
    };

    const formatScheduledDate = (value) =>
        new Date(value).toLocaleString([], {
            day: '2-digit',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
        });

    const unsavedDraft = useRef(null);
    useEffect(() => () => {
        if (unsavedDraft.current !== null && useAuthStore.getState().user?._id === user?._id) {
            persistDraft(unsavedDraft.current);
        }
        clearTimeout(typingTimeoutRef.current);
    }, [persistDraft, user?._id]);

    // Leave the mobile keyboard closed until the user taps the composer.
    useEffect(() => {
        if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
    }, [chatId]);

    useEffect(() => {
        // Clear view-once only for non-media types (document) or when media is removed
        if (!media || mediaType === 'document') {
            setViewOnceEnabled(false);
        }
    }, [media, mediaType]);

    useEffect(() => {
        if (!chatId) return undefined;
        unsavedDraft.current = savedDraftText === text ? null : text;
        if (unsavedDraft.current === null) return undefined;

        const flush = () => {
            if (unsavedDraft.current !== text) return;
            unsavedDraft.current = null;
            persistDraft(text);
        };
        if (!text) { flush(); return; }
        const timer = window.setTimeout(flush, 450);
        const onHide = () => { if (document.hidden) flush(); };
        document.addEventListener('visibilitychange', onHide);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onHide);
        };
    }, [chatId, text, savedDraftText, persistDraft]);

    // Auto-resize textarea based on content
    useLayoutEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        const maxHeight = 128; // max-h-32 = 8rem = 128px
        el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    }, [text, chatId]);

    useEffect(() => () => {
        if (mediaPreview?.startsWith('blob:')) URL.revokeObjectURL(mediaPreview);
    }, [mediaPreview]);

    useEffect(() => {
        if (busy || composerDisabled || mediaBlocked) setIsRecording(false);
    }, [busy, composerDisabled, mediaBlocked]);

    useEffect(() => {
        if (replyingTo && window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
    }, [replyingTo]);

    // Handle typing indicator
    const handleTyping = useCallback(() => {
        if (composerDisabled) return;
        emitTyping(chatId, recipientId);

        if (typingTimeoutRef.current) {
            clearTimeout(typingTimeoutRef.current);
        }

        typingTimeoutRef.current = setTimeout(() => {
            emitStopTyping(chatId, recipientId);
        }, 2000);
    }, [chatId, recipientId, composerDisabled]);

    const selectFile = useCallback((file, asDocument = false) => {
        if (!file || composerDisabled || isRecording || isSending) return;
        if (mediaBlocked) return toast.error('Only admins can share media right now');
        if (media) return toast.error('Remove the current attachment first');
        if (!file.size || file.size > 50 * 1024 ** 2) return toast.error('Choose a nonempty file up to 50 MB');
        const type = asDocument ? 'document' : isImageFile(file) ? 'image' :
            isVideoFile(file) ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document';
        setMedia(file);
        setMediaType(type);
        setMediaPreview(type === 'document' ? file.name : URL.createObjectURL(file));
        setShowAttach(false);
        setShowGif(false);
        setShowEmoji(false);
        setMention(null);
    }, [composerDisabled, isRecording, isSending, mediaBlocked, media]);

    useEffect(() => {
        const thread = inputRef.current?.closest('.thread');
        if (!thread) return;
        const over = event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            if (!composerDisabled && !mediaBlocked && !isRecording && !isSending && !media) setDragging(true);
        };
        const leave = event => { if (!thread.contains(event.relatedTarget)) setDragging(false); };
        const drop = event => {
            event.preventDefault();
            setDragging(false);
            const files = event.dataTransfer.files;
            if (files.length > 1) return toast.error('Drop one file at a time');
            selectFile(files[0]);
        };
        thread.addEventListener('dragover', over);
        thread.addEventListener('dragleave', leave);
        thread.addEventListener('drop', drop);
        return () => {
            thread.removeEventListener('dragover', over);
            thread.removeEventListener('dragleave', leave);
            thread.removeEventListener('drop', drop);
        };
    }, [selectFile, composerDisabled, mediaBlocked, isRecording, isSending, media]);

    const clearSelectedMedia = () => {
        setMedia(null);
        setMediaPreview(null);
        setMediaType('text');
        setVoice(null);
        setViewOnceEnabled(false);
        setUploadProgress(0);
        setUploadError('');
        uploadId.current = null;
    };

    const finishVoice = useCallback((file, metadata) => {
        setIsRecording(false);
        setMedia(file);
        setMediaType('audio');
        setVoice(metadata);
        setMediaPreview(URL.createObjectURL(file));
    }, []);

    const handleSend = async () => {
        if ((!text.trim() && !media) || isSending || composerDisabled || isRecording || (media && mediaBlocked)) return;

        setIsSending(true);
        emitStopTyping(chatId, recipientId);

        try {
            if (media) {
                setUploadProgress(0);
                setUploadError('');
                const intent = JSON.stringify([text.trim(), replyingTo?._id, viewOnceEnabled]);
                if (uploadId.current?.intent !== intent) uploadId.current = { intent, id: crypto.randomUUID() };
                const formData = new FormData();
                formData.append('clientMessageId', uploadId.current.id);
                formData.append('chatId', chatId);
                formData.append('text', text.trim());
                formData.append('media', media);
                if (voice) formData.append('voice', JSON.stringify(voice));
                formData.append('type', mediaType === 'document' ? 'document' : mediaType === 'audio' ? 'audio' : 'auto');
                if (viewOnceEnabled) {
                    formData.append('viewOnce', 'true');
                    formData.append('viewOnceDuration', '10');
                }
                if (replyingTo?._id) {
                    formData.append('replyTo', replyingTo._id);
                }

                const { data } = await api.post('/messages/send', formData, {
                    timeout: 120000,
                    onUploadProgress: (progressEvent) => {
                        if (!progressEvent.total) return;
                        const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                        setUploadProgress(progress);
                    },
                });
                addMessage(data.message);
                if (useChatStore.getState().activeChat?._id !== chatId || !inputRef.current) {
                    const drafts = useAuthStore.getState().user?.preferences?.chatDrafts || [];
                    if (drafts.find(d => d.chatId === chatId)?.text === text) await persistDraft('');
                    return;
                }
            } else {
                // Send via socket for instant delivery
                sendMessage({
                    chatId,
                    text: text.trim(),
                    replyTo: replyingTo?._id || null,
                });
            }

            setText('');
            clearSelectedMedia();
            clearReplyingTo();
            requestAnimationFrame(() => inputRef.current?.focus());
            setShowEmoji(false);
            setShowAttach(false);
            setMention(null);
            unsavedDraft.current = null;
            persistDraft('');
        } catch (error) {
            if (media && !inputRef.current) toast.error("Attachment was not confirmed. Check the conversation.");
            else if (media) setUploadError(error.response?.data?.error || 'Upload unconfirmed. Check your connection.');
            else toast.error('Failed to send message');
        } finally {
            setIsSending(false);
        }
    };

    const handleScheduleMessage = async () => {
        if ((!text.trim() && !media) || isSending || composerDisabled || isRecording || (media && mediaBlocked)) return;

        setIsSending(true);
        emitStopTyping(chatId, recipientId);

        try {
            const formData = new FormData();
            formData.append('chatId', chatId);
            formData.append('text', text.trim());
            formData.append('scheduledFor', scheduledFor);
            if (media) {
                formData.append('media', media);
                if (voice) formData.append('voice', JSON.stringify(voice));
                formData.append('type', mediaType === 'document' ? 'document' : mediaType === 'audio' ? 'audio' : 'auto');
                if (viewOnceEnabled) {
                    formData.append('viewOnce', 'true');
                    formData.append('viewOnceDuration', '10');
                }
            }
            if (replyingTo?._id) {
                formData.append('replyTo', replyingTo._id);
            }

            await createScheduledMessage(formData);
            setText('');
            clearSelectedMedia();
            setShowScheduleComposer(false);
            setScheduledFor(getDefaultScheduleTime());
            clearReplyingTo();
            requestAnimationFrame(() => inputRef.current?.focus());
            setShowEmoji(false);
            setShowAttach(false);
            setMention(null);
            unsavedDraft.current = null;
            persistDraft('');
        } catch (error) {
            console.error('Schedule error:', error);
        } finally {
            setIsSending(false);
        }
    };

    const openScheduledEditor = (message) => {
        if (!message) return;
        setEditingScheduledMessage(message);
        setScheduledEditText(message.text || '');
        setScheduledFor(formatDateTimeLocal(new Date(message.scheduledFor)));
        setShowScheduleComposer(false);
    };

    const closeScheduledPanel = () => {
        setShowScheduleComposer(false);
        setEditingScheduledMessage(null);
        setScheduledEditText('');
        setScheduledFor(getDefaultScheduleTime());
    };

    const handleUpdateScheduledMessage = async () => {
        if (!editingScheduledMessage?._id) return;

        setIsSending(true);
        try {
            await updateScheduledMessage(editingScheduledMessage._id, {
                text: scheduledEditText,
                scheduledFor,
            });
            closeScheduledPanel();
        } catch (error) {
            console.error('Update scheduled message error:', error);
        } finally {
            setIsSending(false);
        }
    };

    const handleCreatePoll = async () => {
        if (pollBlocked) {
            toast.error('Only admins can create polls right now');
            return;
        }

        const normalizedOptions = pollOptions.map((option) => option.trim()).filter(Boolean);
        if (!pollQuestion.trim()) {
            toast.error('Add a poll question');
            return;
        }

        if (normalizedOptions.length < 2) {
            toast.error('Add at least two poll options');
            return;
        }

        try {
            await createPoll(chatId, pollQuestion.trim(), normalizedOptions);
            setShowPollComposer(false);
            setPollQuestion('');
            setPollOptions(['', '']);
            setShowAttach(false);
        } catch (error) {
            console.error('Create poll error:', error);
        }
    };

    const handleKeyDown = (e) => {
        if (composerDisabled || e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (suggestions.length) {
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                e.preventDefault();
                const next = (selected + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
                setSelected(next);
                document.getElementById('member-' + next)?.scrollIntoView({ block: 'nearest' });
                return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                return chooseMember(suggestions[selected] || suggestions[0]);
            }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    return (
        <div className="composer" onKeyDown={e => {
            if (e.key === 'Escape') {
                setMention(null); setShowEmoji(false); setShowAttach(false); setShowGif(false);
            }
        }}>
            {dragging && <div className="drop-zone">Drop a file to preview</div>}
            {(isLoadingScheduledMessages || scheduledMessages.length > 0) && (
                <div className="mb-3 glass-card rounded-2xl px-4 py-3 animate-slide-up">
                    <div className="flex items-center justify-between gap-3 mb-3">
                        <div className="flex items-center gap-2 min-w-0">
                            <CalendarDays className="w-4 h-4 text-primary-300" />
                            <div className="min-w-0">
                                <p className="text-sm font-semibold">Scheduled messages</p>
                                <p className="text-xs opacity-50">
                                    {isLoadingScheduledMessages
                                        ? 'Loading your upcoming queue...'
                                        : `${scheduledMessages.length} waiting to be delivered`}
                                </p>
                            </div>
                        </div>
                        {!showScheduleComposer && (
                            <button
                                onClick={() => setShowScheduleComposer(true)}
                                className="badge-pill hover:opacity-100 opacity-80 transition-opacity"
                                disabled={composerDisabled}
                            >
                                <CalendarDays className="w-3.5 h-3.5" />
                                Schedule
                            </button>
                        )}
                    </div>

                    {!isLoadingScheduledMessages && scheduledMessages.length > 0 && (
                        <div className="space-y-2 max-h-40 overflow-y-auto">
                            {scheduledMessages.slice(0, 4).map((message) => (
                                <div
                                    key={message._id}
                                    className="rounded-2xl border border-white/8 bg-white/5 px-3 py-3 flex items-start justify-between gap-3"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 mb-1">
                                            <Clock3 className="w-3.5 h-3.5 text-primary-300" />
                                            <span className="text-xs font-medium text-primary-200">
                                                {formatScheduledDate(message.scheduledFor)}
                                            </span>
                                        </div>
                                        <p className="text-sm opacity-80 truncate">
                                            {getReplyPreview(message)}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => openScheduledEditor(message)}
                                        className="p-2 rounded-xl hover:bg-white/5 text-primary-200 flex-shrink-0"
                                        title="Edit scheduled message"
                                    >
                                        <Edit3 className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => deleteScheduledMessage(message._id)}
                                        className="p-2 rounded-xl hover:bg-red-500/10 text-red-300 flex-shrink-0"
                                        title="Remove scheduled message"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {replyingTo && (
                <div className="mb-3 glass-card rounded-2xl px-4 py-3 animate-slide-up">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                                <Reply className="w-4 h-4 text-primary-300" />
                                <p className="text-xs font-semibold text-primary-300">
                                    Replying to {replyingTo.senderId?.name || 'message'}
                                </p>
                            </div>
                            <p className="text-sm opacity-70 truncate">
                                {getReplyPreview(replyingTo)}
                            </p>
                        </div>
                        <button
                            aria-label="Cancel reply" onClick={clearReplyingTo}
                            className="p-1.5 rounded-lg hover:bg-white/5 flex-shrink-0"
                        >
                            <X className="w-4 h-4 opacity-50" />
                        </button>
                    </div>
                </div>
            )}

            {(showScheduleComposer || editingScheduledMessage) && (
                <div className="mb-3 glass-card p-4 rounded-2xl animate-slide-up border border-primary-400/15">
                    <div className="flex items-center justify-between gap-3 mb-3">
                        <div>
                            <h4 className="text-sm font-semibold">
                                {editingScheduledMessage ? 'Edit scheduled message' : 'Schedule message'}
                            </h4>
                            <p className="text-xs opacity-45">
                                {editingScheduledMessage
                                    ? 'Adjust the caption or delivery time without rebuilding the whole draft.'
                                    : 'Pick a date and time in your time zone.'}
                            </p>
                        </div>
                        <button
                            onClick={closeScheduledPanel}
                            className="p-2 rounded-lg hover:bg-white/5"
                        >
                            <X className="w-4 h-4 opacity-60" />
                        </button>
                    </div>

                    {editingScheduledMessage ? (
                        <div className="mb-3 rounded-2xl border border-white/8 bg-white/5 px-3 py-3">
                            <p className="text-xs uppercase tracking-[0.18em] opacity-40 mb-2">Scheduled draft</p>
                            <textarea
                                value={scheduledEditText}
                                onChange={(event) => setScheduledEditText(event.target.value)}
                                placeholder={editingScheduledMessage.fileUrl ? 'Add an optional caption...' : 'Message text'}
                                className="input-glass py-2.5 text-sm resize-none min-h-[88px]"
                            />
                            {editingScheduledMessage.fileUrl && (
                                <p className="text-xs opacity-45 mt-2">
                                    Attached {editingScheduledMessage.type === 'document' ? 'document' : editingScheduledMessage.type} will be sent with this draft.
                                </p>
                            )}
                        </div>
                    ) : null}

                    <label className="text-xs uppercase tracking-[0.18em] opacity-45 block mb-2">
                        Deliver on
                    </label>
                    <input
                        type="datetime-local"
                        value={scheduledFor}
                        min={formatDateTimeLocal(new Date(Date.now() + 60000))}
                        onChange={(event) => setScheduledFor(event.target.value)}
                        className="input-glass py-2.5 text-sm"
                    />

                    <div className="mt-3 flex items-center justify-between gap-3">
                        <p className="text-xs opacity-50">
                            {editingScheduledMessage
                                ? 'Your queued message will keep its media and update instantly.'
                                : text.trim() || media
                                    ? 'This draft will be removed from the composer after scheduling.'
                                    : 'Add text or media, then choose when to deliver it.'}
                        </p>
                        <button
                            onClick={editingScheduledMessage ? handleUpdateScheduledMessage : handleScheduleMessage}
                            disabled={composerDisabled || isSending || isRecording || (editingScheduledMessage ? (!scheduledEditText.trim() && !editingScheduledMessage.fileUrl) : (!text.trim() && !media))}
                            className="btn-primary px-4 py-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            {editingScheduledMessage ? 'Save changes' : 'Schedule it'}
                        </button>
                    </div>
                </div>
            )}

            {showPollComposer && (
                <div className="mb-3 glass-card p-4 rounded-2xl animate-slide-up">
                    <div className="flex items-center justify-between gap-3 mb-3">
                        <div>
                            <h4 className="text-sm font-semibold">Create poll</h4>
                            <p className="text-xs opacity-45">Group members can vote and change their choice later.</p>
                        </div>
                        <button
                            onClick={() => {
                                setShowPollComposer(false);
                                setPollQuestion('');
                                setPollOptions(['', '']);
                            }}
                            className="p-2 rounded-lg hover:bg-white/5"
                        >
                            <X className="w-4 h-4 opacity-60" />
                        </button>
                    </div>

                    <input
                        value={pollQuestion}
                        onChange={(e) => setPollQuestion(e.target.value)}
                        placeholder="Poll question"
                        className="input-glass py-2 text-sm mb-3"
                    />

                    <div className="space-y-2">
                        {pollOptions.map((option, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <input
                                    value={option}
                                    onChange={(e) => {
                                        const next = [...pollOptions];
                                        next[index] = e.target.value;
                                        setPollOptions(next);
                                    }}
                                    placeholder={`Option ${index + 1}`}
                                    className="input-glass py-2 text-sm"
                                />
                                {pollOptions.length > 2 && (
                                    <button
                                        onClick={() => setPollOptions((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                                        className="p-2 rounded-lg hover:bg-red-500/10 text-red-300"
                                        title="Remove option"
                                    >
                                        <Minus className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3">
                        <button
                            onClick={() => {
                                if (pollOptions.length < 6) {
                                    setPollOptions((current) => [...current, '']);
                                }
                            }}
                            className="btn-glass px-3 py-2 text-sm"
                        >
                            <span className="flex items-center gap-2"><Plus className="w-4 h-4" /> Add option</span>
                        </button>
                        <button
                            onClick={handleCreatePoll}
                            className="btn-primary px-4 py-2 text-sm"
                        >
                            Share poll
                        </button>
                    </div>
                </div>
            )}

            {media && <AttachmentPreview file={media} src={mediaPreview} type={mediaType} voice={voice}
                pending={isSending} progress={uploadProgress} error={uploadError} retry={handleSend}
                remove={clearSelectedMedia} viewOnce={viewOnceEnabled} toggleViewOnce={() => setViewOnceEnabled(v => !v)} />}

            {/* Full emoji picker */}
            {showEmoji && (
                <div className="mb-2 glass-card p-3 animate-slide-up">
                    <div className="flex items-center justify-between mb-2 px-1">
                        <div className="text-[10px] uppercase tracking-widest opacity-35">Emojis</div>
                        <button onClick={() => setShowEmoji(false)} className="opacity-50 hover:opacity-100">
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto no-scrollbar">
                        {EMOJI_LIST.map((emoji) => (
                            <button
                                key={emoji}
                                onClick={() => {
                                    const input = inputRef.current;
                                    const start = input.selectionStart;
                                    const value = text.slice(0, start) + emoji + text.slice(input.selectionEnd);
                                    if (value.length > 16000) return;
                                    setText(value);
                                    requestAnimationFrame(() => {
                                        input.focus();
                                        input.setSelectionRange(start + emoji.length, start + emoji.length);
                                    });
                                }}
                                className="p-1.5 rounded-lg hover:bg-white/10 transition-transform hover:scale-125 text-xl flex items-center justify-center w-9 h-9"
                                title="Add emoji"
                            >
                                {emoji}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {showGif && <GifPicker close={() => setShowGif(false)}
                upload={() => {
                    setIsDocument(false);
                    fileInputRef.current.accept = 'image/gif';
                    fileInputRef.current.click();
                }}
                choose={url => {
                    if (composerDisabled || mediaBlocked || isSending) return;
                    sendMessage({ chatId, text: url, replyTo: replyingTo?._id || null });
                    clearReplyingTo();
                    setShowGif(false);
                }} />}

            <PendingMessages chatId={chatId} />
            {disappearingMessages?.enabled && (
                <p className="muted text-xs mb-2">Messages disappear after {formatDisappearingLabel(disappearingMessages.durationHours)}</p>
            )}
            {suggestions.length > 0 && <div className="mention-menu spring-in" role="listbox" id="group-members" aria-label="Group members">
                {suggestions.map((member, i) => <button key={member._id} role="option" id={'member-' + i}
                    aria-selected={i === selected} onMouseDown={e => e.preventDefault()} onClick={() => chooseMember(member)}>
                    <strong className="truncate">{member.name}</strong><span className="muted truncate">@{member.username}</span>
                </button>)}
            </div>}
            {isRecording && <VoiceRecorder onDiscard={() => setIsRecording(false)} onReady={finishVoice} />}
            <div className="composer-bar" hidden={isRecording}>
                <div className="flex items-end gap-0.5 sm:gap-1">
                {/* Emoji toggle */}
                <button
                    aria-label="Emoji" onClick={() => { setShowEmoji(!showEmoji); setShowAttach(false); setShowGif(false); setMention(null); }}
                    className={`icon-button !w-10 !h-10 sm:!w-[42px] sm:!h-[42px] flex-shrink-0 ${showEmoji ? 'bg-primary-500/20 text-primary-400' : ''}`}
                    disabled={composerDisabled || isSending}
                >
                    <Smile className="w-4 h-4 opacity-70" />
                </button>

                {/* Attach Menu */}
                <div className="relative">
                    {showAttach && (
                        <div className="absolute bottom-full mb-2 left-0 right-auto glass-card p-2 min-w-[190px] max-w-[min(16rem,calc(100vw-2rem))] pop-menu flex flex-col gap-1 z-20 animate-slide-up">
                            <button disabled={!!media || mediaBlocked} onClick={() => { setShowGif(v => !v); setShowEmoji(false); setShowAttach(false); }}>
                                <Sparkles size={16} /> GIF
                            </button>
                            <button disabled={isRecording} onClick={() => {
                                setEditingScheduledMessage(null);
                                setShowScheduleComposer(current => !current);
                                if (!showScheduleComposer) setScheduledFor(getDefaultScheduleTime());
                                setShowAttach(false);
                            }}>
                                <CalendarDays size={16} /> Schedule
                            </button>
                            <button
                                onClick={() => {
                                    if (mediaBlocked) {
                                        toast.error('Only admins can share media right now');
                                        return;
                                    }
                                    setIsDocument(false);
                                    if (fileInputRef.current) fileInputRef.current.accept = "image/*,video/*";
                                    fileInputRef.current?.click();
                                }}
                                className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/10 text-sm transition-colors text-left"
                            >
                                <Image className="w-4 h-4 text-purple-400" />
                                <span>Gallery</span>
                            </button>
                            <button
                                onClick={() => {
                                    if (mediaBlocked) {
                                        toast.error('Only admins can share media right now');
                                        return;
                                    }
                                    setIsDocument(true);
                                    if (fileInputRef.current) fileInputRef.current.accept = "*";
                                    fileInputRef.current?.click();
                                }}
                                className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/10 text-sm transition-colors text-left"
                            >
                                <FileText className="w-4 h-4 text-blue-400" />
                                <span>Document</span>
                            </button>
                            {isGroup && (
                                <button
                                    onClick={() => {
                                        if (pollBlocked) {
                                            toast.error('Only admins can create polls right now');
                                            return;
                                        }
                                        setShowPollComposer(true);
                                        setShowAttach(false);
                                    }}
                                    className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/10 text-sm transition-colors text-left"
                                >
                                    <BarChart3 className="w-4 h-4 text-emerald-400" />
                                    <span>Poll</span>
                                </button>
                            )}
                        </div>
                    )}
                    <button
                        onClick={() => { setShowAttach(!showAttach); setShowEmoji(false); setShowGif(false); setMention(null); }}
                        className={`icon-button !w-10 !h-10 sm:!w-[42px] sm:!h-[42px] flex-shrink-0 ${showAttach ? 'bg-primary-500/20 text-primary-400' : ''}`}
                        title="Attach file"
                        disabled={composerDisabled || isSending}
                    >
                        <Paperclip className="w-4 h-4 opacity-70" />
                    </button>
                </div>
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple={false}
                    onChange={e => { selectFile(e.target.files?.[0], isDocument); e.target.value = ''; }}
                    className="hidden"
                />

                {/* Text input */}
                <div className="flex-1 min-w-0">
                    <textarea
                        aria-label="Message"
                        maxLength={16000}
                        ref={inputRef}
                        value={text}
                        aria-controls={suggestions.length ? 'group-members' : undefined}
                        aria-activedescendant={suggestions.length ? 'member-' + selected : undefined}
                        onPaste={e => {
                            if (e.clipboardData.files.length) {
                                e.preventDefault();
                                selectFile(e.clipboardData.files[0]);
                            }
                        }}
                        onChange={e => {
                            setText(e.target.value);
                            setSelected(0);
                            if (isGroup) setMention(mentionAt(e.target.value, e.target.selectionStart));
                            handleTyping();
                        }}
                        onKeyDown={handleKeyDown}
                        onClick={() => { setMention(null); setShowAttach(false); setShowEmoji(false); }}
                        placeholder={
                            disabled
                                ? 'Accept this request to reply'
                                : adminOnlyMessages
                                    ? 'Only admins can send messages right now'
                                    : media ? 'Add a caption…' : 'Write a message...'
                        }
                        rows={1}
                        className="input-glass py-2.5 sm:py-3 text-sm resize-none max-h-32 min-h-[44px] sm:min-h-[48px] overflow-y-auto"
                        style={{ height: 'auto' }}
                        disabled={composerDisabled || isRecording || isSending}
                    />
                </div>

                {!media && <button className="icon-button flex-shrink-0" aria-label="Record a voice message"
                    disabled={composerDisabled || mediaBlocked || isSending || busy}
                    onClick={() => {
                        setShowAttach(false); setShowEmoji(false); setShowGif(false);
                        setMention(null); setIsRecording(true);
                    }}>
                    <Mic size={19} />
                </button>}
                <button
                    aria-label="Send message"
                    onClick={handleSend}
                    disabled={composerDisabled || isSending || isRecording || (media && mediaBlocked) || (!text.trim() && !media)}
                    className="send-button flex-shrink-0"
                >
                    {isSending ? (
                        <span className="w-4.5 h-4.5 border-2 border-white/30 border-t-white rounded-full animate-spin block" style={{width:'18px',height:'18px'}} />
                    ) : (
                        <ArrowUp size={21} />
                    )}
                </button>
            </div>
            </div>
        </div>
    );
}
