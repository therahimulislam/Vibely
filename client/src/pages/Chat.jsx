// client/src/pages/Chat.jsx
// Main chat page with sidebar + message area layout

import { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useParams, useLocation, useNavigationType } from 'react-router-dom';
import useAuthStore from '../store/useAuthStore';
import useChatStore from '../store/useChatStore';
import useStatusStore from '../store/useStatusStore';
import Sidebar from '../components/layout/Sidebar';
import MessageArea from '../components/chat/MessageArea';
import UserProfile from '../components/user/UserProfile';
import ChatDetailsDrawer from '../components/user/ChatDetailsDrawer';
import StatusPage from '../components/status/StatusPage';
import StatusComposerModal from '../components/status/StatusComposerModal';
import StatusViewer from '../components/status/StatusViewer';
import { PenLine } from 'lucide-react';
import SecurityCenter from '../components/security/SecurityCenter';
import usePrivacy from '../store/usePrivacy';
import ErrorBoundary from '../components/ErrorBoundary';

export default function Chat() {
    const privacy = usePrivacy(state=>state.view);
    const { fetchChats, activeChat } = useChatStore();
    const { user } = useAuthStore();
    const { myStatuses, statuses, fetchStatuses, isLoading: isLoadingStatuses } = useStatusStore();
    const [composeRequest, setComposeRequest] = useState(0);
    const [profileView, setProfileView] = useState(null);
    const [pendingInvite] = useState(() => sessionStorage.getItem('vibely:invite'));
    const location = useLocation();
    const navigation = useNavigationType();
    const lastLocation = useRef(location.key);
    const readingHistory = useRef(false);
    const [workspaceView, setWorkspaceView] = useState('chats');
    const [showStatusComposer, setShowStatusComposer] = useState(false);
    const [activeStatusUserId, setActiveStatusUserId] = useState(null);
    const [isOwnStatusGroup, setIsOwnStatusGroup] = useState(false);
    const navigate = useNavigate();
    const { code: inviteCode } = useParams();

    const activeStatusGroup = useMemo(() => {
        if (!activeStatusUserId) return null;
        return isOwnStatusGroup
            ? myStatuses
            : (Array.isArray(statuses) ? statuses.find((group) => group?.user?._id === activeStatusUserId) : null) || null;
    }, [activeStatusUserId, isOwnStatusGroup, myStatuses, statuses]);

    useEffect(() => {
        fetchChats();
        fetchStatuses();
    }, [fetchChats, fetchStatuses]);

    // Keep a single browser history entry above the inbox. Switching threads
    // replaces that entry, so Back on a phone always returns to the list.
    useEffect(() => useChatStore.subscribe((next, previous) => {
        if (readingHistory.current || next.activeChat?._id === previous.activeChat?._id) return;
        if (next.activeChat) {
            navigate('/', { state: { conversation: next.activeChat._id }, replace: !!location.state?.conversation });
        } else if (location.state?.conversation) navigate(-1);
    }), [navigate, location.state]);

    useEffect(() => {
        if (lastLocation.current === location.key) return;
        lastLocation.current = location.key;
        if (navigation !== 'POP') return;
        const state = useChatStore.getState();
        const chat = state.chats.find(c => c._id === location.state?.conversation);
        if (chat?._id === state.activeChat?._id) return;
        readingHistory.current = true;
        state.setActiveChat(chat || null);
        readingHistory.current = false;
        setProfileView(null);
    }, [location, navigation]);

    useEffect(() => {
        sessionStorage.removeItem('vibely:invite');
        if (inviteCode) navigate('/', { replace: true });
    }, [inviteCode, navigate]);

    const showSidebar = !activeChat && workspaceView === 'chats';
    useEffect(() => {
        if (activeChat) setWorkspaceView('chats');
    }, [activeChat?._id]);

    const handleBack = () => useChatStore.getState().setActiveChat(null);
    const handleOpenStatusPage = (open = true) => {
        if(open) fetchStatuses();
        setWorkspaceView(open ? 'status' : 'chats');
    };
    useEffect(()=>{
        if(activeStatusUserId && !activeStatusGroup) setActiveStatusUserId(null);
    },[activeStatusUserId,activeStatusGroup]);
    const handleOpenStatusGroup = (group, isOwn = false) => {
        setActiveStatusUserId(group?.user?._id || null);
        setIsOwnStatusGroup(isOwn);
    };
    const handleStatusBack = () => {
        setWorkspaceView('chats');
    };

    return (
        <div className="h-[100dvh] flex overflow-hidden relative">
            <div className={`${showSidebar ? 'flex' : 'hidden'} md:flex inbox-shell w-full flex-shrink-0 min-w-0 min-h-0 z-20`}>
                <ErrorBoundary>
                    <Sidebar
                        initialInvite={inviteCode || pendingInvite}
                        composeRequest={composeRequest}
                        viewingStatus={workspaceView === 'status'}
                        onProfileClick={() => setProfileView({ mode: 'self' })}
                        onOpenStatusPage={handleOpenStatusPage}
                    />
                </ErrorBoundary>
            </div>



            {/* Main Chat Area */}
            <div className={`${!showSidebar ? 'flex' : 'hidden'} md:flex flex-1 flex-col min-w-0 min-h-0 z-10`}>
                {workspaceView === 'status' ? (
                    <ErrorBoundary>
                        <StatusPage
                            user={user}
                            myStatuses={myStatuses}
                            statuses={statuses}
                            isLoading={isLoadingStatuses}
                            onCreate={() => setShowStatusComposer(true)}
                            onOpenGroup={handleOpenStatusGroup}
                            onRefresh={() => fetchStatuses()}
                            onBack={handleStatusBack}
                        />
                    </ErrorBoundary>
                ) : activeChat ? (
                    <ErrorBoundary>
                        <MessageArea key={activeChat._id}
                            onBack={handleBack}
                            onProfileClick={setProfileView}
                        />
                    </ErrorBoundary>
                ) : (
                    <section className="welcome flex-1 flex flex-col items-center justify-center text-center px-8">
                        <img src="/grove.svg" alt="" />
                        <h1>Hi, {user?.name?.split(' ')[0]}.</h1>
                        <p className="muted mb-6">Pick a chat or say hello to someone new.</p>
                        <button className="btn-primary inline-flex gap-2 items-center" onClick={() => setComposeRequest(count => count + 1)}>
                            <PenLine size={18} /> New chat
                        </button>
                    </section>
                )}
            </div>

            {privacy && <SecurityCenter view={privacy}/>}
            {/* User Profile Drawer */}
            {profileView?.mode === 'self' && (
                <UserProfile onClose={() => setProfileView(null)} />
            )}

            {profileView && profileView.mode !== 'self' && (
                <ChatDetailsDrawer
                    mode={profileView.mode}
                    chat={profileView.chat || null}
                    user={profileView.user || null}
                    onClose={() => setProfileView(null)}
                />
            )}

            {showStatusComposer && (
                <StatusComposerModal onClose={() => setShowStatusComposer(false)} />
            )}

            {activeStatusGroup && (
                <StatusViewer
                    group={activeStatusGroup}
                    isOwn={isOwnStatusGroup}
                    onClose={() => setActiveStatusUserId(null)}
                />
            )}
        </div>
    );
}
