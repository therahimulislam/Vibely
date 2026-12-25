// client/src/App.jsx
// Main application with routing, auth initialization, and theme management

import { Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { Toaster } from 'react-hot-toast';
import useAuthStore, { hasStoredSession } from './store/useAuthStore';
import usePrivacy from './store/usePrivacy';
import useThemeStore, { applyThemeToDocument } from './store/useThemeStore';
import {useWallpaperSession} from './wallpapers/store';
import useSocket from './hooks/useSocket';
import { applyChatThemePreset, DEFAULT_CHAT_THEME } from './utils/themePresets';
import AppSkeleton from './components/layout/AppSkeleton';

const lazyWithRetry = (importer, retryKey) => lazy(async () => {
    try {
        const module = await importer();
        if (typeof window !== 'undefined') {
            window.sessionStorage.removeItem(retryKey);
        }
        return module;
    } catch (error) {
        const isBrowser = typeof window !== 'undefined';
        const hasRetried = isBrowser && window.sessionStorage.getItem(retryKey) === '1';
        const message = `${error?.message || ''}`.toLowerCase();
        const isChunkError =
            message.includes('failed to fetch dynamically imported module')
            || message.includes('importing a module script failed')
            || message.includes('loading chunk')
            || message.includes('chunkloaderror');

        if (isBrowser && isChunkError && !hasRetried) {
            window.sessionStorage.setItem(retryKey, '1');
            window.location.reload();
            return new Promise(() => { });
        }

        throw error;
    }
});

const SitePage = lazyWithRetry(() => import('./pages/site/SitePage'), 'retry:site');
const Landing = lazyWithRetry(() => import('./pages/Landing'), 'retry:landing');
const Login = lazyWithRetry(() => import('./pages/Login'), 'retry:login');
const Signup = lazyWithRetry(() => import('./pages/Signup'), 'retry:signup');
const VerifyOTP = lazyWithRetry(() => import('./pages/VerifyOTP'), 'retry:verify-otp');
const ForgotPassword = lazyWithRetry(() => import('./pages/ForgotPassword'), 'retry:forgot-password');
const Chat = lazyWithRetry(() => import('./pages/Chat'), 'retry:chat');
const ManageSessions = lazyWithRetry(() => import('./pages/ManageSessions'), 'retry:manage-sessions');
const VideoCall = lazyWithRetry(() => import('./components/call/VideoCall'), 'retry:video-call');
const IncomingCall = lazyWithRetry(() => import('./components/call/IncomingCall'), 'retry:incoming-call');

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const AuthProvider = ({ children }) => (
    GOOGLE_CLIENT_ID
        ? <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{children}</GoogleOAuthProvider>
        : children
);

// Protected route wrapper
const ProtectedRoute = ({ children }) => {
    const { isAuthenticated, isLoading } = useAuthStore();
    const { code } = useParams();
    if (isLoading) return <AppSkeleton />;
    return isAuthenticated ? children : <Navigate to="/login" state={code ? { invite: code } : null} replace />;
};

// Auth route wrapper (redirects if already logged in)
const AuthRoute = ({ children }) => {
    const { isAuthenticated, isLoading } = useAuthStore();
    if (isLoading) return null;
    return isAuthenticated ? <Navigate to="/" replace /> : children;
};

const AUTH_PATHS = new Set(['/login', '/signup', '/verify-otp', '/forgot-password']);
const PUBLIC_PATHS = new Set([
    ...AUTH_PATHS,
    '/about', '/help', '/contact', '/privacy', '/terms',
    '/cookies', '/copyright', '/safety', '/privacy-policy', '/terms-and-conditions',
]);

// Show the chat shell skeleton only when restoring an existing session on app routes.
function RouteLoader() {
    const { pathname } = useLocation();
    if (PUBLIC_PATHS.has(pathname)) return null;
    if (pathname === '/' && !hasStoredSession()) return null;
    return <AppSkeleton />;
}

function Home() {
    const loading = useAuthStore(state => state.isLoading);
    const signedIn = useAuthStore(state => state.isAuthenticated);
    if (loading) return hasStoredSession() ? <AppSkeleton /> : null;
    return signedIn ? <Chat /> : <Landing />;
}

function AppContent() {
    const signedIn = useAuthStore(state => state.isAuthenticated);
    useSocket(); // Initialize socket connection
    const { pathname } = useLocation();
    const accountPage = AUTH_PATHS.has(pathname.toLowerCase().replace(/\/+$/, ''));
    const theme = useThemeStore(state => accountPage ? state.landingTheme : state.theme);
    useLayoutEffect(() => applyThemeToDocument(theme), [theme]);

    return (
        <>
            <Suspense fallback={<RouteLoader />}>
                <Routes>
                    <Route path="/login" element={<AuthRoute><AuthProvider><Login /></AuthProvider></AuthRoute>} />
                    <Route path="/signup" element={<AuthRoute><AuthProvider><Signup /></AuthProvider></AuthRoute>} />
                    <Route path="/verify-otp" element={<VerifyOTP />} />
                    <Route path="/forgot-password" element={<AuthRoute><ForgotPassword /></AuthRoute>} />
                    <Route path="/" element={<Home />} />
                    {['about', 'help', 'contact', 'privacy', 'terms', 'cookies', 'copyright', 'safety'].map(page =>
                        <Route key={page} path={'/' + page} element={<SitePage key={page} page={page} />} />
                    )}
                    <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
                    <Route path="/terms-and-conditions" element={<Navigate to="/terms" replace />} />
                    <Route path="/join/:code" element={<ProtectedRoute><Chat /></ProtectedRoute>} />
                    <Route path="/settings/sessions" element={<ProtectedRoute><ManageSessions /></ProtectedRoute>} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
                {signedIn && <><VideoCall /><IncomingCall /></>}
            </Suspense>
            <Toaster
                position="top-center"
                toastOptions={{
                    duration: 3000,
                    style: {
                        background: theme === 'dark' ? 'rgba(30, 30, 60, 0.9)' : 'rgba(255, 255, 255, 0.92)',
                        color: theme === 'dark' ? '#e2e8f0' : '#131929',
                        backdropFilter: 'blur(10px)',
                        border: theme === 'dark' ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(214, 220, 244, 0.72)',
                        borderRadius: '12px',
                        fontSize: '14px',
                    },
                }}
            />
        </>
    );
}

export default function App() {
    const { initialize, user } = useAuthStore();
    useWallpaperSession(user?._id);
    const theme = useThemeStore((state) => state.theme);
    const toggleTheme = useThemeStore((state) => state.toggleTheme);
    const [chatTheme, setChatTheme] = useState(() => localStorage.getItem('chatThemePreset') || DEFAULT_CHAT_THEME);

    // Initialize auth
    useEffect(() => {
        initialize();
    }, [initialize]);

    // Covers password, Google, verified signup and restored sessions without delaying the inbox.
    useEffect(() => {
        if (user?._id) usePrivacy.getState().prepare(user._id);
    }, [user?._id]);

    useEffect(() => {
        const userTheme = user?.preferences?.chatTheme;
        if (userTheme) {
            setChatTheme(userTheme);
            return;
        }
        setChatTheme(localStorage.getItem('chatThemePreset') || DEFAULT_CHAT_THEME);
    }, [user?.preferences?.chatTheme]);

    useEffect(() => {
        applyChatThemePreset(chatTheme);
        localStorage.setItem('chatThemePreset', chatTheme);
    }, [chatTheme]);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        window.__toggleTheme = toggleTheme;
        window.__isDark = theme === 'dark';
        window.__setChatTheme = (nextTheme) => setChatTheme(nextTheme || DEFAULT_CHAT_THEME);
    }, [theme, toggleTheme]);

    return (
        <Router>
            <AppContent />
        </Router>
    );
}
