
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../services/supabase';
import '../styles/reset-password.css';

function ResetPassword() {
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const [checking, setChecking] = useState(true);
    const [validSession, setValidSession] = useState(false);
    const [loading, setLoading] = useState(false);

    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;

        // Listen for auth state changes — Supabase JS client automatically
        // detects the hash fragment (#access_token=...&type=recovery) and
        // triggers a PASSWORD_RECOVERY event when it successfully exchanges
        // the token for a session.
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
            if (!active) return;

            console.log('Auth state change:', event, !!session);

            if (event === 'PASSWORD_RECOVERY' && session) {
                setValidSession(true);
                setChecking(false);
            } else if (event === 'SIGNED_IN' && session) {
                // Some Supabase versions fire SIGNED_IN instead of PASSWORD_RECOVERY
                // when the recovery token is exchanged. Check the URL hash to confirm
                // this is actually a password recovery flow.
                const hash = window.location.hash;
                if (hash.includes('type=recovery') || hash.includes('type=magiclink')) {
                    setValidSession(true);
                    setChecking(false);
                }
            } else if (event === 'SIGNED_OUT') {
                setValidSession(false);
            }
        });

        // Also try to pick up the session in case the auth event already fired
        // before our listener was registered (race condition on fast page loads).
        const checkSession = async () => {
            // Give the Supabase client a moment to process the hash fragment
            await new Promise((resolve) => setTimeout(resolve, 500));

            if (!active) return;

            const { data, error: sessionError } = await supabase.auth.getSession();
            console.log('Session check:', !!data?.session, sessionError?.message);

            if (!active) return;

            if (!sessionError && data.session) {
                setValidSession(true);
            }
            setChecking(false);
        };

        checkSession();

        return () => {
            active = false;
            subscription.unsubscribe();
        };
    }, []);

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        setError('');
        setMessage('');

        if (password.length < 8) {
            setError('Password must contain at least 8 characters.');
            return;
        }

        if (password !== confirmPassword) {
            setError('Passwords do not match. Please try again.');
            return;
        }

        if (!validSession) {
            setError('Your reset link is invalid or expired. Please request a new one.');
            return;
        }

        setLoading(true);

        try {
            const { error: updateError } = await supabase.auth.updateUser({
                password: password,
            });

            if (updateError) {
                console.error('Password update error:', updateError);
                if (updateError.message.toLowerCase().includes('same')) {
                    setError('New password must be different from your current password.');
                } else {
                    setError(updateError.message);
                }
            } else {
                setMessage(
                    'Your password has been successfully updated. You can now sign in with your new password.'
                );

                setPassword('');
                setConfirmPassword('');
                setValidSession(false);

                await supabase.auth.signOut();
            }
        } catch (err) {
            console.error('Password update exception:', err);
            setError('Unable to update your password. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    if (checking) {
        return (
            <div className="reset-page">
                <div className="reset-card">
                    <h2>Verifying Reset Link...</h2>
                    <p>Please wait while we verify your secure link.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="reset-page">
            <div className="reset-card">

                <div className="reset-logo">
                    <img src="/assets/monetra-logo.png" alt="MONETRA Logo" />
                </div>

                <h1 className="reset-brand">MONETRA</h1>
                <p className="reset-subtitle">FINANCIAL MANAGEMENT</p>

                <div className="reset-divider"></div>

                <div className="reset-icon">🔒</div>

                <h2>Create New Password</h2>

                <p className="reset-description">
                    Choose a strong new password to secure your MONETRA account.
                </p>

                {message ? (
                    <div className="reset-success">
                        {message}
                        <Link to="/login">
                            Go to Sign In →
                        </Link>
                    </div>
                ) : validSession ? (
                    <form onSubmit={handleSubmit}>

                        <label htmlFor="new-password">New Password</label>

                        <div className="reset-input-wrapper">
                            <input
                                id="new-password"
                                type={showPassword ? 'text' : 'password'}
                                placeholder="Enter your new password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                autoComplete="new-password"
                                minLength={8}
                                required
                            />

                            <button
                                type="button"
                                className="reset-eye"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                                {showPassword ? '🙈' : '👁'}
                            </button>
                        </div>

                        <label htmlFor="confirm-password">Confirm New Password</label>

                        <div className="reset-input-wrapper">
                            <input
                                id="confirm-password"
                                type={showConfirmPassword ? 'text' : 'password'}
                                placeholder="Confirm your new password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                autoComplete="new-password"
                                minLength={8}
                                required
                            />

                            <button
                                type="button"
                                className="reset-eye"
                                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                aria-label={
                                    showConfirmPassword ? 'Hide password' : 'Show password'
                                }
                            >
                                {showConfirmPassword ? '🙈' : '👁'}
                            </button>
                        </div>

                        <p className="reset-hint">
                            Use at least 8 characters for your password.
                        </p>

                        {error && (
                            <div className="reset-error">
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            className="reset-submit"
                            disabled={loading}
                        >
                            {loading ? 'Updating...' : 'Update Password →'}
                        </button>

                    </form>
                ) : (
                    <div className="reset-invalid">
                        <p>
                            Your password reset link is invalid or has expired.
                            Please request a new reset link.
                        </p>

                        <Link to="/forgot-password">
                            Request New Reset Link
                        </Link>
                    </div>
                )}

                {!message && (
                    <Link to="/login" className="reset-back">
                        ← Back to Sign In
                    </Link>
                )}

                <div className="reset-footer">
                    <span>◆</span> SECURE PASSWORD RECOVERY
                </div>

                <p className="reset-copyright">
                    © 2026 MONETRA. All rights reserved.
                </p>

            </div>
        </div>
    );
}

export default ResetPassword;
