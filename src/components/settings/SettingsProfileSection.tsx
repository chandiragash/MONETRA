import { useEffect, useState, type FormEvent } from 'react';
import { Camera, Trash2, UserCheck } from 'lucide-react';
import {
    getAvatarSignedUrl,
    uploadProfileAvatar,
} from '../../services/settingsService';
import { supabase } from '../../services/supabase';
import { formatShortDate } from '../../utils/financialCalculations';

interface SettingsProfileSectionProps {
    userId: string;
    initialName: string;
    initialEmail: string;
    initialPhone: string;
    initialAvatarPath: string | null;
    createdAt: string;
    onFeedback: (msg: string, isError?: boolean) => void;
    onProfileUpdated: (name: string, email: string) => void;
}

export default function SettingsProfileSection({
    userId,
    initialName,
    initialEmail,
    initialPhone,
    initialAvatarPath,
    createdAt,
    onFeedback,
    onProfileUpdated,
}: SettingsProfileSectionProps) {
    const [editing, setEditing] = useState(false);
    const [fullName, setFullName] = useState(initialName);
    const [phone, setPhone] = useState(initialPhone);
    const [email, setEmail] = useState(initialEmail);
    const [avatarPath, setAvatarPath] = useState<string | null>(initialAvatarPath);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let active = true;
        async function loadAvatar() {
            if (!avatarPath) {
                setAvatarUrl(null);
                return;
            }
            const signed = await getAvatarSignedUrl(avatarPath);
            if (active) setAvatarUrl(signed);
        }
        void loadAvatar();
        return () => {
            active = false;
        };
    }, [avatarPath]);

    const handleAvatarUpload = async (file: File | null) => {
        if (!file) return;
        setSaving(true);
        const { path, error } = await uploadProfileAvatar(userId, file);
        if (error || !path) {
            setSaving(false);
            onFeedback(error || 'Failed to upload avatar.', true);
            return;
        }
        const { error: updErr } = await supabase.auth.updateUser({
            data: { avatar_path: path },
        });
        setSaving(false);
        if (updErr) {
            onFeedback(updErr.message, true);
            return;
        }
        setAvatarPath(path);
        onFeedback('Profile photo updated.');
    };

    const handleRemoveAvatar = async () => {
        setSaving(true);
        const { error } = await supabase.auth.updateUser({
            data: { avatar_path: null },
        });
        setSaving(false);
        if (error) {
            onFeedback(error.message, true);
            return;
        }
        setAvatarPath(null);
        setAvatarUrl(null);
        onFeedback('Profile photo removed.');
    };

    const handleSaveProfile = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        if (!fullName.trim()) {
            onFeedback('Full name is required.', true);
            return;
        }

        setSaving(true);
        const trimmedEmail = email.trim();
        const emailChanged =
            trimmedEmail && trimmedEmail.toLowerCase() !== initialEmail.toLowerCase();

        const { error } = await supabase.auth.updateUser({
            ...(emailChanged ? { email: trimmedEmail } : {}),
            data: {
                full_name: fullName.trim(),
                phone: phone.trim(),
            },
        });
        setSaving(false);

        if (error) {
            onFeedback(error.message, true);
            return;
        }

        setEditing(false);
        onProfileUpdated(fullName.trim(), initialEmail);
        onFeedback(
            emailChanged
                ? 'Profile updated. Please check your new email inbox to confirm the email change.'
                : 'Profile updated successfully.'
        );
    };

    return (
        <section className="dash-card st-section-card">
            <div className="dash-card-head">
                <div>
                    <h3>Profile Settings</h3>
                    <small>Manage your personal details and profile photo</small>
                </div>
                {!editing && (
                    <button
                        type="button"
                        className="dash-btn-outline sp-sm-btn"
                        onClick={() => setEditing(true)}
                    >
                        Edit Profile
                    </button>
                )}
            </div>

            <div className="st-avatar-row">
                <div className="st-avatar-preview">
                    {avatarUrl ? (
                        <img src={avatarUrl} alt={fullName} />
                    ) : (
                        <span>{(fullName || 'U').charAt(0).toUpperCase()}</span>
                    )}
                </div>

                <div className="st-avatar-actions">
                    <strong>{fullName || 'MONETRA User'}</strong>
                    <small>
                        Member since {createdAt ? formatShortDate(createdAt) : 'Active'}
                    </small>
                    <div className="st-btn-row">
                        <label className="dash-btn-outline sp-sm-btn st-upload-btn">
                            <Camera size={14} />
                            <span>{avatarPath ? 'Change Photo' : 'Upload Photo'}</span>
                            <input
                                type="file"
                                accept=".jpg,.jpeg,.png,.webp"
                                onChange={(e) =>
                                    void handleAvatarUpload(e.target.files?.[0] ?? null)
                                }
                                disabled={saving}
                            />
                        </label>
                        {avatarPath && (
                            <button
                                type="button"
                                className="dash-btn-outline sp-sm-btn"
                                onClick={handleRemoveAvatar}
                                disabled={saving}
                            >
                                <Trash2 size={14} />
                                <span>Remove</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <form onSubmit={handleSaveProfile} className="sp-form">
                <div className="sp-form-grid">
                    <label>
                        Full Name
                        <input
                            type="text"
                            value={fullName}
                            disabled={!editing}
                            onChange={(e) => setFullName(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Phone Number
                        <input
                            type="tel"
                            placeholder="Optional"
                            value={phone}
                            disabled={!editing}
                            onChange={(e) => setPhone(e.target.value)}
                        />
                    </label>

                    <label>
                        Email Address
                        <input
                            type="email"
                            value={email}
                            disabled={!editing}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Account Created
                        <input
                            type="text"
                            value={createdAt ? formatShortDate(createdAt) : '—'}
                            disabled
                        />
                    </label>
                </div>

                {editing && (
                    <div className="sp-form-actions" style={{ gap: '8px' }}>
                        <button
                            type="button"
                            className="dash-btn-outline"
                            onClick={() => {
                                setFullName(initialName);
                                setPhone(initialPhone);
                                setEmail(initialEmail);
                                setEditing(false);
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="dash-btn-primary"
                            disabled={saving}
                        >
                            <UserCheck size={14} />
                            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
                        </button>
                    </div>
                )}
            </form>
        </section>
    );
}
