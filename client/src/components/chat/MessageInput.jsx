import useClock from '../../hooks/useClock';
import { attachmentLabel, galleryFile, snapshotAttachment } from '../../utils/media';
import { MAX_FILE_BYTES } from '../../utils/vault';
import { encryptChat, primeChat, stageSentContent, unstageSentContent } from '../../utils/privateChat';
import ShareMenu from './ShareMenu';
import { LocationPanel } from './LocationSharing';
import VoiceRecorder from './VoiceRecorder';
import PhotoCamera from './PhotoCamera';
import ActionIcon from '../ui/ActionIcon';
import AttachmentPreview from './AttachmentPreview';
import GifPicker from './GifPicker';
import { mentionAt } from '../../utils/conversation';
import useCallStore from '../../store/useCallStore';
import PendingMessages from './PendingMessages';

import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { X, Plus, Minus, Reply } from 'lucide-react';
import useSocket from '../../hooks/useSocket';
import useChatStore from '../../store/useChatStore';
import useAuthStore from '../../store/useAuthStore';
import usePrivacy from '../../store/usePrivacy';
import api from '../../api/axios';
import toast from 'react-hot-toast';
import { EmojiPanel, SchedulePanel, ScheduledQueue } from './ComposeTools';

export default function MessageInput({
    chatId,
    recipientId,
    disabled = false,
    isGroup = false,
    isGroupAdmin = false,
    groupSettings = {},
    disappearingMessages = {},
}) {
    const formatScheduledDate = useClock('short');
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
    const [reading, setReading] = useState(false);
    const [readError, setReadError] = useState(null);
    const pending = isSending || reading;
    const [showEmoji, setShowEmoji] = useState(false);
    const [showAttach, setShowAttach] = useState(false);
    const [showLocation, setShowLocation] = useState(false);
    const [compression, setCompression] = useState(null);
    const encoder = useRef(null);
    const compressed = useRef(null);
    useEffect(() => () => encoder.current?.abort(), []);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [showPollComposer, setShowPollComposer] = useState(false);
    const [pollQuestion, setPollQuestion] = useState('');
    const [pollOptions, setPollOptions] = useState(['', '']);
    const [isRecording, setIsRecording] = useState(false);
    const [showCamera, setShowCamera] = useState(false);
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
    const [scheduleError,setScheduleError] = useState('');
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
        addMessage,
        replyingTo,
        clearReplyingTo,
    } = useChatStore();
    const adminOnlyMessages = isGroup && groupSettings?.adminOnlyMessages && !isGroupAdmin;
    const mediaBlocked = isGroup && groupSettings?.allowMemberMedia === false && !isGroupAdmin;
    const pollBlocked = isGroup && groupSettings?.allowMemberPolls === false && !isGroupAdmin;
    const composerDisabled = disabled || adminOnlyMessages;
    const canCapture = !composerDisabled && !busy && !pending && !readError && !mediaBlocked && !media;
    const showSend = Boolean(text.trim() || media || pending);
    const startCapture = mode => {
        if (!canCapture) return;
        setShowAttach(false);
        setShowEmoji(false);
        setShowGif(false);
        setMention(null);
        if (mode === 'photo') setShowCamera(true);
        else setIsRecording(true);
    };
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
            if (error.code !== 'ERR_CANCELED') toast.error('Could not keep this draft in the current tab.');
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

    const fitDraft = useCallback(() => {
        const field = inputRef.current;
        if (!field || !field.clientWidth) return;
        field.style.height = 'auto';
        field.style.height = field.scrollHeight + 'px';
    }, []);
    useLayoutEffect(fitDraft, [fitDraft, text, isRecording]);
    // Rotation and attachment previews can change the wrap width without a keystroke.
    useLayoutEffect(() => {
        const field = inputRef.current;
        let width = field.clientWidth;
        const observer = new ResizeObserver(() => {
            if (width === field.clientWidth) return;
            width = field.clientWidth;
            fitDraft();
        });
        observer.observe(field);
        return () => observer.disconnect();
    }, [fitDraft]);

    useEffect(() => () => {
        if (mediaPreview?.startsWith('blob:')) URL.revokeObjectURL(mediaPreview);
    }, [mediaPreview]);

    useEffect(() => {
        if (busy || composerDisabled || mediaBlocked) {
            setIsRecording(false);
            setShowCamera(false);
        }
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

    const pick = asDocument => {
        const input = fileInputRef.current;
        input.dataset.mode = asDocument ? 'document' : 'gallery';
        input.accept = asDocument ? '*' : 'image/*,video/*';
        input.click();
    };

    const selectFile = useCallback(async (source, asDocument = false) => {
        if (!source || composerDisabled || isRecording || pending) return;
        if (mediaBlocked) return toast.error('Only admins can share media right now');
        if (media) return toast.error('Remove the current attachment first');
        if (!source.size || source.size > MAX_FILE_BYTES) return toast.error('Choose a nonempty file up to 25 MB');
        setReading(true);
        setReadError(null);
        setScheduleError('');
        setShowAttach(false);
        setShowGif(false);
        setShowEmoji(false);
        setMention(null);
        try {
            const file = await snapshotAttachment(source);
            if (!fileInputRef.current) return;
            const type = asDocument ? 'document' : isImageFile(file) ? 'image' :
                isVideoFile(file) ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document';
            const preview = type === 'document' ? file.name : URL.createObjectURL(file);
            setMedia(file);
            setMediaType(type);
            setMediaPreview(preview);
        } catch {
            setReadError({ asDocument });
        } finally {
            setReading(false);
        }
    }, [composerDisabled, isRecording, pending, mediaBlocked, media]);

    const readNotice = readError && <span className="attachment-read-error">
        <span>Can’t read this file. Save it on your device and select it again.</span>
        <button type="button" onClick={() => pick(readError.asDocument)} disabled={composerDisabled || mediaBlocked}>Choose again</button>
        <button type="button" className="icon-button" aria-label="Dismiss file error" onClick={() => setReadError(null)}><X size={17}/></button>
    </span>;

    useEffect(() => {
        const thread = inputRef.current?.closest('.thread');
        if (!thread) return;
        const over = event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            if (!composerDisabled && !mediaBlocked && !isRecording && !pending && !media) setDragging(true);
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
    }, [selectFile, composerDisabled, mediaBlocked, isRecording, pending, media]);

    const clearSelectedMedia = () => {
        compressed.current = null;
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

    // Keep the encoded bytes identical on retry for the server's upload fingerprint.
    const buildPayload = async () => {
        let file = media;
        if (mediaType === 'video') {
            if (compressed.current?.source !== media) {
                const controller = new AbortController();
                encoder.current = controller;
                setCompression(0);
                try {
                    const { compressVideo } = await import('../../utils/compressVideo');
                    controller.signal.throwIfAborted();
                    const result = await compressVideo(media, controller.signal, setCompression);
                    compressed.current = { source: media, result };
                } catch {
                    const reason = controller.signal.aborted ? 'Compression canceled.' :
                        'Could not compress this video here. Choose Document to send the original.';
                    throw Object.assign(new Error(reason), { preparationError: reason });
                } finally {
                    encoder.current = null;
                    setCompression(null);
                }
            }
            file = compressed.current.result;
        }
        const intent = JSON.stringify([text.trim(), replyingTo?._id, viewOnceEnabled]);
        if (uploadId.current?.intent !== intent || uploadId.current?.source !== file) {
            const source = file;
            file = galleryFile(source, mediaType);
            const envelope = await encryptChat(chatId, text.trim(), file, undefined, {once:viewOnceEnabled, voice, asDocument:mediaType === 'document'});
            uploadId.current = { intent, source, file, envelope };
        }
        return {...uploadId.current.envelope, replyTo:replyingTo?._id || null};
    };
    const cancelCompression = () => encoder.current?.abort();

    const handleSend = async () => {
        if ((!text.trim() && !media) || pending || readError || composerDisabled || isRecording || (media && mediaBlocked)) return;

        setIsSending(true);
        emitStopTyping(chatId, recipientId);

        try {
            if (media) {
                setUploadProgress(0);
                setUploadError('');
                const payload = await buildPayload();
                const sentFile = uploadId.current?.file || media;
                const stagedBody = !viewOnceEnabled ? {
                    text: text.trim(),
                    file: sentFile ? { mime: sentFile.type, name: sentFile.name, blob: sentFile, voice, asDocument: mediaType === 'document' } : undefined,
                    inline: true,
                    once: false,
                } : null;
                if (stagedBody) {
                    stageSentContent(chatId, payload.clientMessageId, stagedBody);
                }
                let data;
                try {
                    ({ data } = await api.post('/security/letters/' + chatId, payload, {
                        timeout: 120000,
                        onUploadProgress: (progressEvent) => {
                            if (!progressEvent.total) return;
                            const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                            setUploadProgress(progress);
                        },
                    }));
                } catch (postError) {
                    if (stagedBody && postError.response?.status >= 400 && postError.response.status < 500) {
                        unstageSentContent(chatId, payload.clientMessageId);
                    }
                    throw postError;
                }
                if (stagedBody && data.message) {
                    primeChat(data.message, stagedBody, payload);
                }
                addMessage(data.message);
                if (useChatStore.getState().activeChat?._id !== chatId || !inputRef.current) {
                    const drafts = useAuthStore.getState().user?.preferences?.chatDrafts || [];
                    if (drafts.find(d => d.chatId === chatId)?.text === text) await persistDraft('');
                    return;
                }
            } else {
                // The outbox seals the text before delivery.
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
            if (error.preparationError) setUploadError(error.preparationError);
            else if (media && !inputRef.current) toast.error("Attachment was not confirmed. Check the conversation.");
            else if (error.code === 'KEY_REVIEW_REQUIRED') setUploadError(error);
            else if (media) setUploadError(error.response?.data?.error || error.message || 'Upload unconfirmed. Check your connection.');
            else toast.error('Failed to send message');
        } finally {
            setIsSending(false);
        }
    };

    const startSchedule = () => {
        setScheduledFor(getDefaultScheduleTime());
        setScheduleError('');
        setEditingScheduledMessage(null);
        setShowScheduleComposer(true);
        setShowAttach(false);
        setShowEmoji(false);
    };

    const handleScheduleMessage = async () => {
        if ((!text.trim() && !media) || pending || readError || composerDisabled || isRecording || (media && mediaBlocked)) return;

        setIsSending(true);
        emitStopTyping(chatId, recipientId);

        try {
            setScheduleError('');
            const payload = await buildPayload();
            await createScheduledMessage({...payload, chatId, scheduledFor:new Date(scheduledFor).toISOString()});
            if (useChatStore.getState().activeChat?._id !== chatId || !inputRef.current) return;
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
            if (error.code === 'KEY_REVIEW_REQUIRED') {
                setScheduleError(error.message);
                usePrivacy.getState().open({ tab:'verify', chatId, onVerified:()=>setScheduleError('') });
            } else setScheduleError(error.preparationError || error.response?.data?.error || error.message || 'Could not save this message. Try again.');
        } finally {
            setIsSending(false);
        }
    };

    const openScheduledEditor = (message) => {
        if (!message) return;
        setScheduleError('');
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
                scheduledFor: new Date(scheduledFor).toISOString(),
            });
            closeScheduledPanel();
        } catch (error) {
            setScheduleError(error.response?.data?.error || error.message || 'Could not save this message. Try again.');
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
            {showAttach && <button className="share-dismiss" aria-label="Close attachment menu" onClick={()=>setShowAttach(false)}/>}
            {showLocation && <LocationPanel chatId={chatId} close={() => setShowLocation(false)}/>}
            {dragging && <div className="drop-zone">Drop a file to preview</div>}
            {scheduledMessages.length > 0 && <ScheduledQueue rows={scheduledMessages} edit={openScheduledEditor}
                create={startSchedule} remove={deleteScheduledMessage} format={formatScheduledDate}/>}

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

            {(showScheduleComposer || editingScheduledMessage) && <SchedulePanel
                editing={!!editingScheduledMessage} text={editingScheduledMessage ? scheduledEditText : text}
                changeText={editingScheduledMessage ? setScheduledEditText : setText}
                file={editingScheduledMessage ? attachmentLabel(editingScheduledMessage.type, editingScheduledMessage.fileName) :
                    attachmentLabel(mediaType, media?.name)}
                once={editingScheduledMessage ? editingScheduledMessage.viewOnce?.enabled : viewOnceEnabled}
                pick={mediaBlocked ? null : pick} remove={clearSelectedMedia} preview={mediaPreview} type={mediaType}
                compression={compression} cancelCompression={cancelCompression}
                pending={pending} disabled={composerDisabled || isRecording || (!!media && mediaBlocked) || (!editingScheduledMessage && !!readError)} when={scheduledFor}
                changeTime={setScheduledFor} format={formatDateTimeLocal} error={(!editingScheduledMessage && readNotice) || scheduleError}
                send={editingScheduledMessage?handleUpdateScheduledMessage:handleScheduleMessage} close={closeScheduledPanel}/>}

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

            {readNotice && !showScheduleComposer && !editingScheduledMessage &&
                <div role="alert" className="attachment-preview">{readNotice}</div>}
            {media && <AttachmentPreview file={media} src={mediaPreview} type={mediaType} voice={voice}
                schedule={startSchedule} compression={compression} cancelCompression={cancelCompression}
                pending={pending} progress={uploadProgress} error={uploadError} retry={handleSend}
                verify={()=>usePrivacy.getState().open({tab:'verify',chatId,onVerified:()=>setUploadError('')})}
                replace={file => {
                    if (file.size > MAX_FILE_BYTES) return toast.error('Cropped photo exceeds 25 MB');
                    setMedia(file);
                    setMediaPreview(URL.createObjectURL(file));
                    setUploadError('');
                    uploadId.current = null;
                }}
                remove={clearSelectedMedia} viewOnce={viewOnceEnabled} toggleViewOnce={() => setViewOnceEnabled(v => !v)} />}

            {showEmoji && <EmojiPanel close={()=>setShowEmoji(false)} choose={emoji=>{
                const input=inputRef.current;
                const start=input.selectionStart;
                const value=text.slice(0,start)+emoji+text.slice(input.selectionEnd);
                if (value.length>16000) return;
                setText(value);
                setShowEmoji(false);
                requestAnimationFrame(()=>{
                    input.focus();
                    input.setSelectionRange(start+emoji.length,start+emoji.length);
                });
            }}/>}

            {showGif && <GifPicker close={() => setShowGif(false)}
                upload={() => {
                    fileInputRef.current.dataset.mode = 'gallery';
                    fileInputRef.current.accept = 'image/gif';
                    fileInputRef.current.click();
                }}
                choose={url => {
                    if (composerDisabled || mediaBlocked || pending) return;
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
            {showCamera && canCapture && <PhotoCamera close={() => setShowCamera(false)}
                choose={() => { setShowCamera(false); pick(false); }}
                capture={file => { setShowCamera(false); selectFile(file); }}/>}
            {isRecording && <VoiceRecorder onDiscard={() => setIsRecording(false)} onReady={finishVoice} />}
            <div className="composer-bar" hidden={isRecording}>
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple={false}
                    onChange={async e => {
                        const input = e.currentTarget;
                        await selectFile(input.files?.[0], input.dataset.mode === 'document');
                        input.value = '';
                    }}
                    className="hidden"
                />

                <div className="composer-field">
                    <button type="button" aria-label="Emoji" aria-expanded={showEmoji} className="composer-tool"
                        onClick={() => { setShowEmoji(!showEmoji); setShowAttach(false); setShowGif(false); setMention(null); }}
                        disabled={composerDisabled || pending}>
                        <ActionIcon name="smile" size={23}/>
                    </button>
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
                                    : media ? 'Add a caption…' : 'Message'
                        }
                        rows={1}
                        className="composer-text"
                        disabled={composerDisabled || isRecording || pending}
                    />
                    <button type="button" title="Attach file" aria-label="Attach file" aria-expanded={showAttach}
                        className="composer-tool" disabled={composerDisabled || pending}
                        onClick={() => { setShowAttach(!showAttach); setShowEmoji(false); setShowGif(false); setMention(null); }}>
                        <ActionIcon name="clip" size={23}/>
                    </button>
                    {!media && !mediaBlocked && <button type="button" className="composer-tool"
                        aria-label="Open camera" aria-haspopup="dialog" disabled={!canCapture} onClick={() => startCapture('photo')}>
                        <ActionIcon name="camera" size={23}/>
                    </button>}
                </div>
                {showSend ? <button type="button" className="send-button" aria-label="Send message"
                    disabled={composerDisabled || pending || !!readError || isRecording || (media && mediaBlocked)} onClick={handleSend}>
                    {pending ? <span className="composer-spinner" role="status" aria-label={reading ? 'Reading attachment' : 'Sending'}/> :
                        <ActionIcon key="send" name="send" size={23}/>}
                </button> : <button type="button" className="send-button" aria-label="Record a voice message"
                    disabled={!canCapture} onClick={() => startCapture('voice')}>
                    <ActionIcon key="mic" name="mic"/>
                </button>}
                {showAttach && <ShareMenu close={() => setShowAttach(false)}
                    pick={pick} mediaDisabled={!!media || mediaBlocked} schedule={startSchedule}
                    location={() => setShowLocation(true)} gif={() => setShowGif(true)}
                    record={showSend && canCapture ? () => startCapture('voice') : null}
                    poll={isGroup ? () => setShowPollComposer(true) : null} pollBlocked={pollBlocked}/>}
            </div>
        </div>
    );
}
