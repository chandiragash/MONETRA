
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../services/supabase';
import '../styles/forgot-password.css';

function ForgotPassword() {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        setMessage('');
        setError('');

        const trimmedEmail = email.trim().toLowerCase();

        if (!trimmedEmail) {
            setError('Please enter your registered email address.');
            return;
        }

        setLoading(true);

        try {
            const { data, error: resetError } = await supabase.auth.resetPasswordForEmail(
                trimmedEmail,
                {
                    redirectTo: `${window.location.origin}/reset-password`,
                }
            );

            if (resetError) {
                console.error('Password reset error:', resetError);

                // Handle rate limit errors specifically
                if (resetError.message.toLowerCase().includes('rate') ||
                    resetError.message.toLowerCase().includes('limit') ||
                    resetError.status === 429) {
                    setError('Too many reset attempts. Please wait a few minutes before trying again.');
                } else {
                    setError(resetError.message);
                }
            } else {
                console.log('Password reset response:', data);
                setMessage(
                    'If an account exists with this email, a password reset link has been sent. Please check your inbox and spam folder.'
                );
                // Clear the email field after successful submission
                setEmail('');
            }
        } catch (err) {
            console.error('Password reset exception:', err);
            setError('Something went wrong. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="forgot-page">
            <div className="forgot-card">

                <div className="forgot-logo">
                    <img src="/assets/monetra-logo.png" alt="MONETRA Logo" />
                </div>

                <h1 className="forgot-brand">MONETRA</h1>
                <p className="forgot-subtitle">FINANCIAL MANAGEMENT</p>

                <div className="forgot-divider"></div>

                <div className="forgot-icon">🔐</div>

                <h2>Forgot Password?</h2>

                <p className="forgot-description">
                    No worries! Enter your registered email address.
                    We'll send you a secure link to reset your password.
                </p>

                <form onSubmit={handleSubmit}>

                    <label htmlFor="forgot-email">Email Address</label>

                    <input
                        id="forgot-email"
                        type="email"
                        placeholder="Enter your registered email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                        required
                    />

                    {error && (
                        <div className="forgot-error">
                            {error}
                        </div>
                    )}

                    {message && (
                        <div className="forgot-success">
                            {message}
                        </div>
                    )}

                    <button type="submit" disabled={loading}>
                        {loading ? 'Sending...' : 'Send Reset Link →'}
                    </button>

                </form>

                <Link to="/login" className="back-login">
                    ← Back to Sign In
                </Link>

                <div className="forgot-footer">
                    <span>◆</span> SECURE PASSWORD RECOVERY
                </div>

                <p className="forgot-copyright">
                    © 2026 MONETRA. All rights reserved.
                </p>

            </div>
        </div>
    );
}

export default ForgotPassword;
