import { TermsAgreement } from '../components/ui/Terms';
import GoogleSignup from '../components/layout/GoogleSignup';
import AuthLayout from '../components/layout/AuthLayout';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { User, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import toast from 'react-hot-toast';
import { showWelcome } from '../components/ui/WelcomeToast';
import useAuthStore from '../store/useAuthStore';
import useThemeStore from '../store/useThemeStore';

export default function Signup() {
    const [termsAccepted, setTermsAccepted] = useState(false);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [googleCredential, setGoogleCredential] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const navigate = useNavigate();
    const { signup, googleLogin, clearError } = useAuthStore();
    const theme = useThemeStore((state) => state.theme);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!termsAccepted || isLoading) return;
        setIsLoading(true);
        clearError();
        try {
            await signup(name, email, password, termsAccepted);
            toast.success('Account created! Check your email for OTP.');
            navigate('/verify-otp', { state: { email } });
        } catch (err) {
            toast.error(err.message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleGoogleSuccess = async (response) => {
        try {
            if (!termsAccepted) {
                setGoogleCredential(response.credential);
                return;
            }
            await googleLogin(response.credential, termsAccepted);
            showWelcome();
            navigate('/');
        } catch (err) {
            toast.error(err.message);
        }
    };

    if (googleCredential) {
        return <GoogleSignup credential={googleCredential} cancel={() => setGoogleCredential(null)} />;
    }

    return (
        <AuthLayout>
            <h1>Create your account</h1>
            <p className="muted text-sm mt-2 mb-6">We’ll create a username for you. You can change it in your profile.</p>
            <form onSubmit={handleSubmit} className="space-y-4">
                {/* Name */}
                <label htmlFor="signup-name">Full name</label>
                <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" />
                    <input
                        id="signup-name" autoComplete="name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full name"
                        required
                        minLength={2}
                        maxLength={50}
                        className="input-glass pl-11"
                    />
                </div>

                {/* Email */}
                <label htmlFor="signup-email">Email address</label>
                <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" />
                    <input
                        id="signup-email" autoComplete="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        required
                        className="input-glass pl-11"
                    />
                </div>

                {/* Password */}
                <label htmlFor="signup-password">Password</label>
                <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" />
                    <input
                        id="signup-password" autoComplete="new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (min 6 characters)"
                        required
                        minLength={6}
                        className="input-glass pl-11 pr-11"
                    />
                    <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 opacity-40 hover:opacity-70 transition-opacity"
                    >
                        {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                </div>

                <TermsAgreement checked={termsAccepted} onChange={setTermsAccepted} />
                <button
                    id="signup-submit"
                    type="submit"
                    disabled={isLoading || !termsAccepted}
                    className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {isLoading ? (
                        <span className="flex items-center justify-center gap-2">
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Creating account...
                        </span>
                    ) : (
                        'Create Account'
                    )}
                </button>
            </form>

            {/* Divider */}
            {import.meta.env.VITE_GOOGLE_CLIENT_ID && (
                <div className="flex justify-center border-t mt-6 pt-6">
                    <GoogleLogin
                    onSuccess={handleGoogleSuccess}
                    onError={() => toast.error('Google signup failed')}
                    theme={theme === 'dark' ? 'filled_black' : 'outline'}
                    shape="pill"
                    size="large"
                    text="signup_with"
                />
                </div>
            )}

            <p className="text-center mt-6 text-sm muted">
                Already have an account?{' '}
                <Link to="/login" className="text-primary-400 hover:text-primary-300 font-medium transition-colors">
                    Sign in
                </Link>
            </p>
        </AuthLayout>
    );
}
