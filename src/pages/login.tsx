
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchUserSettings } from '../services/settingsService';
import { supabase } from '../services/supabase';
import '../styles/login.css';

type AuthMode = 'login' | 'signup';

function EyeIcon({ visible }: { visible: boolean }) {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
            strokeLinejoin="round" aria-hidden="true">
            {visible ? (
                <>
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 002.8 2.8" />
                    <path d="M9.9 5.2A10.8 10.8 0 0112 5c5 0 8.5 4.5 9.5 7-.4 1.1-1.2 2.3-2.3 3.3" />
                    <path d="M6.2 6.2C4.2 7.5 2.9 9.5 2.5 12c1 2.5 4.5 7 9.5 7 1.2 0 2.3-.2 3.3-.7" />
                </>
            ) : (
                <>
                    <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
                    <circle cx="12" cy="12" r="3" />
                </>
            )}
        </svg>
    );
}

function BrandFeatures() {
    return (
        <section className="brand-panel">
            <div className="brand-circle circle-one" />
            <div className="brand-circle circle-two" />

            <div className="brand-content">
                <div className="brand-header">
                    <img
                        src="/assets/monetra-logo.png"
                        alt="MONETRA Logo"
                        className="brand-logo"
                    />
                    <h1>MONETRA</h1>
                    <span className="brand-subtitle">FINANCIAL MANAGEMENT</span>
                </div>

                <div className="brand-divider" />

                <div className="brand-main">
                    <span className="brand-kicker">YOUR MONEY. YOUR MOMENTUM.</span>

                    <h2>
                        Make Every
                        <br />
                        Rupee <span>Count.</span>
                    </h2>

                    <p className="brand-description">
                        Take control of your financial journey. Track your money,
                        manage your spending, and build a stronger financial future
                        with confidence.
                    </p>
                </div>

                <div className="feature-list">
                    <div className="feature-item">
                        <div className="feature-icon">
                            <svg viewBox="0 0 24 24" width="27" height="27"
                                fill="none" stroke="currentColor" strokeWidth="1.8"
                                strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="5" width="18" height="14" rx="2" />
                                <path d="M3 10h18M7 15h3" />
                            </svg>
                        </div>
                        <strong>TRACK YOUR MONEY</strong>
                        <span>Monitor income and expenses</span>
                    </div>

                    <div className="feature-item">
                        <div className="feature-icon">
                            <svg viewBox="0 0 24 24" width="27" height="27"
                                fill="none" stroke="currentColor" strokeWidth="1.8"
                                strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 3l9 4v5c0 5-4 8-9 9-5-1-9-4-9-9V7l9-4z" />
                                <path d="M8 12l3 3 5-6" />
                            </svg>
                        </div>
                        <strong>MANAGE WITH CLARITY</strong>
                        <span>Control budgets and spending</span>
                    </div>

                    <div className="feature-item">
                        <div className="feature-icon">
                            <svg viewBox="0 0 24 24" width="27" height="27"
                                fill="none" stroke="currentColor" strokeWidth="1.8"
                                strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 17l6-6 4 3 8-9" />
                                <path d="M15 5h6v6" />
                            </svg>
                        </div>
                        <strong>GROW YOUR FUTURE</strong>
                        <span>Build savings and financial goals</span>
                    </div>
                </div>

                <div className="brand-footer">
                    <span>SMARTER FINANCE. BETTER FUTURE.</span>
                    <span>MONETRA © 2026</span>
                </div>
            </div>
        </section>
    );
}

export default function Login() {
    const navigate = useNavigate();
    const [mode, setMode] = useState<AuthMode>('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    const clearMessages = () => {
        setMessage('');
        setError('');
    };

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        clearMessages();

        if (!email.trim() || !password) {
            setError('Please enter your email address and password.');
            return;
        }

        if (mode === 'signup' && password !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        if (mode === 'signup' && password.length < 6) {
            setError('Password must contain at least 6 characters.');
            return;
        }

        setLoading(true);

        try {
            if (mode === 'login') {
                const { data, error } = await supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password,
                });

                if (error) throw error;

                let targetRoute = '/dashboard';
                if (data.user) {
                    const { preferences } = await fetchUserSettings(data.user.id);
                    if (preferences.default_landing_page) {
                        targetRoute = preferences.default_landing_page;
                    }
                }

                setMessage('Sign in successful! Redirecting...');
                navigate(targetRoute, { replace: true });
            } else {
                const { data, error } = await supabase.auth.signUp({
                    email: email.trim(),
                    password,
                    options: {
                        emailRedirectTo: window.location.origin,
                    },
                });

                if (error) throw error;

                if (data.session) {
                    setMessage('Account created successfully! Redirecting...');
                    navigate('/dashboard', { replace: true });
                } else {
                    setMessage('Account created! Please check your email to confirm your account.');
                }
            }
        } catch (err: unknown) {
            if (
                err instanceof Error &&
                err.message.toLowerCase().includes('email not confirmed')
            ) {
                setError(
                    'Email not confirmed. Check your mail inbox or spam folder to confirm.'
                );
            } else {
                setError(
                    err instanceof Error ? err.message : 'Something went wrong. Please try again.'
                );
            }
        } finally {
            setLoading(false);
        }
    };

    const changeMode = (nextMode: AuthMode) => {
        setMode(nextMode);
        clearMessages();
        setPassword('');
        setConfirmPassword('');
        setShowPassword(false);
        setShowConfirmPassword(false);
    };

    return (
        <main className="auth-container">
            <BrandFeatures />

            <section className="form-panel">
                <div className="login-card">

                    <div className="mobile-brand">
                        <img src="/assets/monetra-logo.png" alt="MONETRA" />
                        <strong>MONETRA</strong>
                    </div>

                    <div className="login-heading">
                        <span className="welcome-label">
                            {mode === 'login' ? 'WELCOME BACK' : 'JOIN MONETRA'}
                        </span>

                        <h2>
                            {mode === 'login'
                                ? 'Sign in to MONETRA'
                                : 'Create your account'}
                        </h2>

                        <p>
                            {mode === 'login'
                                ? 'Enter your credentials to access your account.'
                                : 'Join MONETRA and take control of your finances.'}
                        </p>
                    </div>

                    <form className="auth-form" onSubmit={handleSubmit}>
                        <div className="form-group">
                            <label htmlFor="email">Email Address</label>

                            <div className="input-wrapper">
                                <span className="input-icon">
                                    <svg width="20" height="20" viewBox="0 0 24 24"
                                        fill="none" stroke="currentColor" strokeWidth="1.8"
                                        strokeLinecap="round" strokeLinejoin="round">
                                        <rect x="3" y="5" width="18" height="14" rx="2" />
                                        <path d="M3 7l9 6 9-6" />
                                    </svg>
                                </span>

                                <input
                                    id="email"
                                    type="email"
                                    placeholder="Enter your email address"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    autoComplete="email"
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-group">
                            <label htmlFor="password">Password</label>

                            <div className="input-wrapper">
                                <span className="input-icon">
                                    <svg width="20" height="20" viewBox="0 0 24 24"
                                        fill="none" stroke="currentColor" strokeWidth="1.8"
                                        strokeLinecap="round" strokeLinejoin="round">
                                        <rect x="4" y="10" width="16" height="11" rx="2" />
                                        <path d="M8 10V7a4 4 0 018 0v3" />
                                    </svg>
                                </span>

                                <input
                                    id="password"
                                    type={showPassword ? 'text' : 'password'}
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    autoComplete={
                                        mode === 'login' ? 'current-password' : 'new-password'
                                    }
                                    required
                                />

                                <button
                                    type="button"
                                    className="password-toggle"
                                    onClick={() => setShowPassword(!showPassword)}
                                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                                >
                                    <EyeIcon visible={showPassword} />
                                </button>
                            </div>
                        </div>

                        {mode === 'signup' && (
                            <div className="form-group">
                                <label htmlFor="confirmPassword">Confirm Password</label>

                                <div className="input-wrapper">
                                    <span className="input-icon">
                                        <svg width="20" height="20" viewBox="0 0 24 24"
                                            fill="none" stroke="currentColor" strokeWidth="1.8"
                                            strokeLinecap="round" strokeLinejoin="round">
                                            <rect x="4" y="10" width="16" height="11" rx="2" />
                                            <path d="M8 10V7a4 4 0 018 0v3" />
                                        </svg>
                                    </span>

                                    <input
                                        id="confirmPassword"
                                        type={showConfirmPassword ? 'text' : 'password'}
                                        placeholder="Confirm your password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        autoComplete="new-password"
                                        required
                                    />

                                    <button
                                        type="button"
                                        className="password-toggle"
                                        onClick={() =>
                                            setShowConfirmPassword(!showConfirmPassword)
                                        }
                                        aria-label={
                                            showConfirmPassword
                                                ? 'Hide confirm password'
                                                : 'Show confirm password'
                                        }
                                    >
                                        <EyeIcon visible={showConfirmPassword} />
                                    </button>
                                </div>
                            </div>
                        )}

                        {error && (
                            <div className="auth-alert error-alert" role="alert">
                                {error}
                            </div>
                        )}

                        {message && (
                            <div className="auth-alert success-alert" role="status">
                                {message}
                            </div>
                        )}

                        <button
                            type="submit"
                            className="submit-button"
                            disabled={loading}
                        >
                            {loading
                                ? 'Please wait...'
                                : mode === 'login'
                                    ? 'Sign In →'
                                    : 'Create Account →'}
                        </button>

                        {/* FORGOT PASSWORD - CENTERED BELOW SIGN IN */}
                        {mode === 'login' && (
                            <div className="forgot-password">
                                <Link to="/forgot-password">
                                    Forgot Password?
                                </Link>
                            </div>
                        )}

                    </form>

                    <div className="auth-switch">
                        <span>
                            {mode === 'login'
                                ? "Don't have an account?"
                                : 'Already have an account?'}
                        </span>

                        <button
                            type="button"
                            onClick={() =>
                                changeMode(mode === 'login' ? 'signup' : 'login')
                            }
                        >
                            {mode === 'login' ? 'Sign Up' : 'Sign In'}
                        </button>
                    </div>

                    <div className="secure-divider">
                        <span />
                        <div className="secure-shield">◆</div>
                        <p>SECURE ACCESS</p>
                        <span />
                    </div>

                    <div className="login-footer">
                        <p>Your financial journey starts here.</p>
                        <small>© 2026 MONETRA. All rights reserved.</small>
                    </div>

                </div>
            </section>
        </main>
    );
}
