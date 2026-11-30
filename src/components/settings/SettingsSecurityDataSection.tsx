import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Download, KeyRound, LogOut, ShieldAlert } from 'lucide-react';
import {
    buildUnifiedTransactions,
    fetchReportsRawData,
} from '../../services/reportsService';
import { supabase } from '../../services/supabase';
import { exportUnifiedToCsv } from '../../utils/reportsAnalytics';

interface SecuritySectionProps {
    userEmail: string;
    onFeedback: (msg: string, isError?: boolean) => void;
}

export function SettingsSecuritySection({
    userEmail,
    onFeedback,
}: SecuritySectionProps) {
    const navigate = useNavigate();

    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [updating, setUpdating] = useState(false);

    const passwordStrength =
        newPassword.length >= 12
            ? 'Strong'
            : newPassword.length >= 8
              ? 'Moderate'
              : newPassword.length > 0
                ? 'Weak (min 8 chars)'
                : '';

    const handleUpdatePassword = async (e: FormEvent) => {
        e.preventDefault();
        if (updating) return;

        if (newPassword.length < 8) {
            onFeedback('New password must be at least 8 characters long.', true);
            return;
        }
        if (newPassword !== confirmPassword) {
            onFeedback('Passwords do not match.', true);
            return;
        }

        setUpdating(true);
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        setUpdating(false);

        if (error) {
            onFeedback(error.message, true);
            return;
        }

        setNewPassword('');
        setConfirmPassword('');
        onFeedback('Password updated securely.');
    };

    const handleSignOutCurrent = async () => {
        await supabase.auth.signOut({ scope: 'local' });
        navigate('/login', { replace: true });
    };

    const handleSignOutAll = async () => {
        await supabase.auth.signOut({ scope: 'global' });
        navigate('/login', { replace: true });
    };

    return (
        <div className="sp-analytics-stack">
            <section className="dash-card st-section-card">
                <div className="dash-card-head">
                    <span className="dash-icon-title">
                        <KeyRound size={16} />
                        <h3>Change Password</h3>
                    </span>
                </div>

                <form onSubmit={handleUpdatePassword} className="sp-form">
                    <div className="sp-form-grid">
                        <label>
                            New Password
                            <input
                                type="password"
                                placeholder="Minimum 8 characters"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                minLength={8}
                                required
                            />
                            {passwordStrength && (
                                <small className="st-strength">
                                    Strength: <b>{passwordStrength}</b>
                                </small>
                            )}
                        </label>

                        <label>
                            Confirm New Password
                            <input
                                type="password"
                                placeholder="Re-enter new password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                minLength={8}
                                required
                            />
                        </label>
                    </div>

                    <div className="sp-form-actions">
                        <button
                            type="submit"
                            className="dash-btn-primary"
                            disabled={updating}
                        >
                            {updating ? 'Updating...' : 'Update Password'}
                        </button>
                    </div>
                </form>
            </section>

            <section className="dash-card st-section-card">
                <div className="dash-card-head">
                    <h3>Account Security &amp; Sessions</h3>
                </div>
                <div className="dash-stat-list" style={{ marginBottom: '14px' }}>
                    <div>
                        <span>Authenticated Email</span>
                        <strong>{userEmail || '—'}</strong>
                    </div>
                    <div>
                        <span>Session Storage</span>
                        <strong>Active Browser Session</strong>
                    </div>
                </div>
                <div className="st-btn-row">
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={handleSignOutCurrent}
                    >
                        <LogOut size={14} />
                        <span>Sign Out Current Device</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={handleSignOutAll}
                    >
                        <LogOut size={14} />
                        <span>Sign Out All Devices</span>
                    </button>
                </div>
            </section>

            <section className="dash-card st-section-card">
                <div className="dash-card-head">
                    <h3>Privacy &amp; Data Handling</h3>
                </div>
                <p className="st-desc">
                    All MONETRA financial records are isolated to your authenticated user ID
                    with Supabase Row Level Security (RLS). Other users cannot read or modify
                    your balances, transactions, or preferences.
                </p>
            </section>
        </div>
    );
}

interface DataManagementProps {
    userId: string;
    userEmail: string;
    userName: string;
    onFeedback: (msg: string, isError?: boolean) => void;
}

export function SettingsDataSection({
    userId,
    userEmail,
    userName,
    onFeedback,
}: DataManagementProps) {
    const navigate = useNavigate();
    const [exporting, setExporting] = useState(false);

    // Account deletion request state
    const [showDeleteBox, setShowDeleteBox] = useState(false);
    const [reauthPassword, setReauthPassword] = useState('');
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [deleteReason, setDeleteReason] = useState('');
    const [submittingDelete, setSubmittingDelete] = useState(false);

    const handleExportJson = async () => {
        setExporting(true);
        const { data, error } = await fetchReportsRawData(userId);
        setExporting(false);
        if (error) {
            onFeedback(error, true);
            return;
        }
        const payload = {
            exported_at: new Date().toISOString(),
            profile: { user_id: userId, name: userName, email: userEmail },
            ...data,
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
            type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `monetra-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        onFeedback('Full financial backup exported as JSON.');
    };

    const handleExportCsv = async () => {
        setExporting(true);
        const { data, error } = await fetchReportsRawData(userId);
        setExporting(false);
        if (error) {
            onFeedback(error, true);
            return;
        }
        const unified = buildUnifiedTransactions(data);
        if (unified.length === 0) {
            onFeedback('No transactions available to export.', true);
            return;
        }
        exportUnifiedToCsv(unified, 'monetra-full-history');
        onFeedback('Transaction history exported as CSV.');
    };

    const handleExportProfile = () => {
        const blob = new Blob(
            [
                JSON.stringify(
                    { user_id: userId, full_name: userName, email: userEmail },
                    null,
                    2
                ),
            ],
            { type: 'application/json' }
        );
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `monetra-profile-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        onFeedback('Profile information exported.');
    };

    const handleDeletionRequest = async (e: FormEvent) => {
        e.preventDefault();
        if (submittingDelete) return;

        if (deleteConfirmText.trim() !== 'DELETE') {
            onFeedback('Please type DELETE to confirm your account deletion request.', true);
            return;
        }
        if (!reauthPassword) {
            onFeedback('Please enter your current password to verify identity.', true);
            return;
        }

        setSubmittingDelete(true);
        const { error: authErr } = await supabase.auth.signInWithPassword({
            email: userEmail,
            password: reauthPassword,
        });

        if (authErr) {
            setSubmittingDelete(false);
            onFeedback('Password verification failed. Please check your password.', true);
            return;
        }

        const { error: reqErr } = await supabase.from('account_deletion_requests').insert({
            user_id: userId,
            reason: deleteReason.trim() || null,
            status: 'pending',
        });
        setSubmittingDelete(false);

        if (reqErr) {
            onFeedback(reqErr.message, true);
            return;
        }

        setShowDeleteBox(false);
        setReauthPassword('');
        setDeleteConfirmText('');
        setDeleteReason('');
        onFeedback(
            'Account deletion request recorded securely. Your existing data remains intact until processed by backend administration.'
        );
    };

    return (
        <div className="sp-analytics-stack">
            <section className="dash-card st-section-card">
                <div className="dash-card-head">
                    <h3>Export Personal &amp; Financial Data</h3>
                </div>
                <p className="st-desc" style={{ marginBottom: '14px' }}>
                    Download your authenticated MONETRA financial records and profile
                    information at any time.
                </p>
                <div className="st-btn-row">
                    <button
                        type="button"
                        className="dash-btn-primary"
                        onClick={handleExportJson}
                        disabled={exporting}
                    >
                        <Download size={14} />
                        <span>Export Financial Data (JSON)</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={handleExportCsv}
                        disabled={exporting}
                    >
                        <Download size={14} />
                        <span>Download Transaction History (CSV)</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={handleExportProfile}
                    >
                        <Download size={14} />
                        <span>Export Profile Info</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={() => navigate('/reports')}
                    >
                        <span>Open PDF Reports</span>
                    </button>
                </div>
            </section>

            <section className="dash-card st-section-card st-danger-card">
                <div className="dash-card-head">
                    <span className="dash-icon-title" style={{ color: '#DC5252' }}>
                        <ShieldAlert size={16} />
                        <h3>Account Deletion Request</h3>
                    </span>
                </div>
                <p className="st-desc" style={{ marginBottom: '12px' }}>
                    Submitting an account deletion request flags your account for permanent
                    removal. Export your financial backup first. Historical data is never
                    silently deleted from the frontend.
                </p>

                {!showDeleteBox ? (
                    <button
                        type="button"
                        className="dash-btn-outline st-danger-btn"
                        onClick={() => setShowDeleteBox(true)}
                    >
                        <AlertTriangle size={14} />
                        <span>Request Account Deletion</span>
                    </button>
                ) : (
                    <form onSubmit={handleDeletionRequest} className="sp-form">
                        <div className="sp-form-grid">
                            <label>
                                Current Password (Reauthentication) *
                                <input
                                    type="password"
                                    value={reauthPassword}
                                    onChange={(e) => setReauthPassword(e.target.value)}
                                    required
                                />
                            </label>
                            <label>
                                Type DELETE to Confirm *
                                <input
                                    type="text"
                                    placeholder="DELETE"
                                    value={deleteConfirmText}
                                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                                    required
                                />
                            </label>
                        </div>
                        <label>
                            Reason (Optional)
                            <input
                                type="text"
                                placeholder="Optional feedback..."
                                value={deleteReason}
                                onChange={(e) => setDeleteReason(e.target.value)}
                            />
                        </label>
                        <div className="st-btn-row">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setShowDeleteBox(false)}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="dash-btn-primary"
                                style={{ background: '#DC5252' }}
                                disabled={submittingDelete}
                            >
                                {submittingDelete
                                    ? 'Submitting...'
                                    : 'Submit Deletion Request'}
                            </button>
                        </div>
                    </form>
                )}
            </section>
        </div>
    );
}
