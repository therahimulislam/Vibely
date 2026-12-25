import GoogleSignup from '../components/layout/GoogleSignup';
import AuthLayout from '../components/layout/AuthLayout';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { showWelcome } from '../components/ui/WelcomeToast';
import useAuthStore from '../store/useAuthStore';
import useThemeStore from '../store/useThemeStore';


export default function Login() {
    const location = useLocation();
    const navigate = useNavigate();
    const { login, googleLogin, clearError } = useAuthStore();
    const theme = useThemeStore(state => state.landingTheme);

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [googleCredential, setGoogleCredential] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [localOnly] = useState(() => sessionStorage.getItem('vibely:signout-unconfirmed') === '1');
    const [formError, setFormError] = useState(useAuthStore.getState().error || '');

    useEffect(() => {
        sessionStorage.removeItem('vibely:signout-unconfirmed');
        const code = location.state?.invite;
        if (code && /^[a-z0-9_-]{1,96}$/i.test(code)) sessionStorage.setItem('vibely:invite', code);
        if (location.state?.email) {
            setEmail(location.state.email);
        }
    }, [location.state?.email, location.state?.invite]);

    const clearFormError = () => {
        if (formError) {
            setFormError('');
        }
        clearError();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setIsLoading(true);
        setFormError('');
        clearError();

        try {
            await login(email, password);
            showWelcome();
            navigate('/');
        } catch (err) {
            if (err.needsVerification) {
                navigate('/verify-otp', { state: { email } });
                return;
            }

            const message = err.message === 'Invalid credentials'
                ? "Email or password doesn't match"
                : err.message;

            setFormError(message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleGoogleSuccess = async (response) => {
        setFormError('');

        try {
            const result = await googleLogin(response.credential);
            if (result.needsTerms) {
                setGoogleCredential(response.credential);
                return;
            }
            showWelcome();
            navigate('/');
        } catch (err) {
            setFormError(err.message);
            toast.error(err.message);
        }
    };

    if (googleCredential) {
        return <GoogleSignup credential={googleCredential} cancel={() => setGoogleCredential(null)} />;
    }

    return (
        <AuthLayout>
            <h1>Welcome back</h1>
            {localOnly ? <p role="status" className="text-sm mt-2 mb-8">
                Signed out on this browser. The server couldn’t confirm sign-out. Check Active devices when you reconnect.
            </p> : <p className="muted text-sm mt-2 mb-8">Sign in to continue your conversations.</p>}
            <form onSubmit={handleSubmit} className="space-y-4">
                <label htmlFor="login-email">Email address</label>
                <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" />
                    <input
                        id="login-email" autoComplete="email"
                        type="email"
                        value={email}
                        onChange={(e) => {
                            clearFormError();
                            setEmail(e.target.value);
                        }}
                        placeholder="you@example.com"
                        required
                        className="input-glass pl-11"
                    />
                </div>

                <label htmlFor="login-password">Password</label>
                <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" />
                    <input
                        id="login-password" autoComplete="current-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                            clearFormError();
                            setPassword(e.target.value);
                        }}
                        placeholder="Enter your password"
                        required
                        className={`input-glass pl-11 pr-11 ${formError ? 'border-red-400/60 focus:border-red-400' : ''}`}
                    />
                    <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 opacity-40 hover:opacity-70 transition-opacity"
                    >
                        {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                </div>

                {formError && (
                    <div className="glass-card rounded-2xl px-4 py-3 border border-red-400/25 bg-red-500/10 text-red-200 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                        <p className="text-sm">{formError}</p>
                    </div>
                )}

                <div className="flex justify-end -mt-1">
                    <Link
                        to="/forgot-password"
                        state={{ email }}
                        className="text-sm text-primary-400 hover:text-primary-300 transition-colors"
                    >
                        Forgot password?
                    </Link>
                </div>

                <button
                    id="login-submit"
                    type="submit"
                    disabled={isLoading}
                    className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {isLoading ? (
                        <span className="flex items-center justify-center gap-2">
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Signing in...
                        </span>
                    ) : (
                        'Sign In'
                    )}
                </button>
            </form>

            {import.meta.env.VITE_GOOGLE_CLIENT_ID && (
                <div className="flex justify-center border-t mt-6 pt-6">
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => {
                            setFormError('Google sign-in could not be completed');
                            toast.error('Google login failed');
                        }}
                        theme={theme === 'dark' ? 'filled_black' : 'outline'}
                        shape="pill"
                        size="large"
                        text="continue_with"
                    />
                </div>
            )}

            <p className="text-center mt-6 text-sm muted">
                Don&apos;t have an account?{' '}
                <Link to="/signup" className="text-primary-400 hover:text-primary-300 font-medium transition-colors">
                    Create one
                </Link>
            </p>
            <nav aria-label="Help and legal" className="login-public-links">
                <Link to="/help">Help center</Link>
                <Link to="/privacy">Privacy Policy</Link>
                <Link to="/terms">Terms</Link>
            </nav>
        </AuthLayout>
    );
}
