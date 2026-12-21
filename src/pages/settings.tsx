import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    Bell,
    CheckCircle2,
    Database,
    Globe,
    Info,
    Palette,
    RefreshCw,
    Shield,
    Sliders,
    User,
    Wallet,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import SettingsProfileSection from '../components/settings/SettingsProfileSection';
import {
    SettingsDataSection,
    SettingsSecuritySection,
} from '../components/settings/SettingsSecurityDataSection';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import {
    ACCENT_COLORS,
    applyAppearancePreferences,
    CURRENCY_OPTIONS,
    DEFAULT_USER_PREFERENCES,
    fetchUserSettings,
    saveNotificationPreferences,
    saveUserPreferences,
    type CurrencyCode,
    type DateFormatOption,
    type LayoutDensity,
    type NotificationPreferenceRow,
    type ReminderTiming,
    type ThemeMode,
    type TimeFormatOption,
    type UserPreferences,
} from '../services/settingsService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    type AccountRecord,
    type DashboardDataset,
} from '../utils/financialCalculations';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/settings.css';

type SettingsSectionId =
    | 'general'
    | 'profile'
    | 'appearance'
    | 'currency'
    | 'financial'
    | 'notifications'
    | 'security'
    | 'data'
    | 'about';

const SETTINGS_MENU: {
    id: SettingsSectionId;
    label: string;
    description: string;
}[] = [
    { id: 'general', label: 'General Settings', description: 'Language, start page & defaults' },
    { id: 'profile', label: 'Profile Settings', description: 'Photo, name, phone & email' },
    { id: 'appearance', label: 'Appearance', description: 'Theme, accent color & density' },
    {
        id: 'currency',
        label: 'Currency & Regional',
        description: 'Currency display, date & timezone',
    },
    {
        id: 'financial',
        label: 'Financial Preferences',
        description: 'Default account, budget & reports',
    },
    { id: 'notifications', label: 'Notifications', description: 'Reminders & alert timing' },
    { id: 'security', label: 'Security & Privacy', description: 'Password, sessions & privacy' },
    { id: 'data', label: 'Data Management', description: 'Exports & account deletion' },
    { id: 'about', label: 'About MONETRA', description: 'Version & app information' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

function renderMenuIcon(id: SettingsSectionId) {
    const props = { size: 16, strokeWidth: 1.9, 'aria-hidden': true as const };
    switch (id) {
        case 'general':
            return <Sliders {...props} />;
        case 'profile':
            return <User {...props} />;
        case 'appearance':
            return <Palette {...props} />;
        case 'currency':
            return <Globe {...props} />;
        case 'financial':
            return <Wallet {...props} />;
        case 'notifications':
            return <Bell {...props} />;
        case 'security':
            return <Shield {...props} />;
        case 'data':
            return <Database {...props} />;
        case 'about':
            return <Info {...props} />;
    }
}

export default function Settings() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [userPhone, setUserPhone] = useState('');
    const [avatarPath, setAvatarPath] = useState<string | null>(null);
    const [createdAt, setCreatedAt] = useState('');
    const [monthlyBudget, setMonthlyBudget] = useState('0');

    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

    const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
    const [notifications, setNotifications] = useState<NotificationPreferenceRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);
    const [saving, setSaving] = useState(false);

    const showFeedback = (text: string, isError = false) => {
        setFeedback({ text, isError });
        window.setTimeout(() => {
            setFeedback((prev) => (prev?.text === text ? null : prev));
        }, 3600);
    };

    const fetchAndApply = useCallback(async (isActive: () => boolean) => {
        try {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (!isActive()) return;

            if (userError || !userData.user) {
                setError('Unable to verify your session. Please sign in again.');
                setLoading(false);
                return;
            }

            const user = userData.user;
            const email = user.email ?? '';
            const meta = user.user_metadata ?? {};
            const metaName =
                (meta.full_name as string | undefined) ||
                (meta.name as string | undefined) ||
                '';

            setUserId(user.id);
            setUserEmail(email);
            setUserName(metaName.trim() || (email ? email.split('@')[0] : 'User'));
            setUserPhone((meta.phone as string | undefined) ?? '');
            setAvatarPath((meta.avatar_path as string | null | undefined) ?? null);
            setCreatedAt(user.created_at ?? '');
            setMonthlyBudget(String(meta.monthly_expense_limit ?? 0));

            const [stRes, dashRes] = await Promise.all([
                fetchUserSettings(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (stRes.error) {
                setError(stRes.error);
            } else {
                setPrefs(stRes.preferences);
                setNotifications(stRes.notifications);
                setTablesMissing(stRes.tablesMissing);
                setSidebarCollapsed(stRes.preferences.sidebar_collapsed_default);
            }
            setDashDataset(dashRes.dataset);
            setAccounts(dashRes.dataset.accounts);
        } catch {
            if (isActive()) {
                setError('Failed to load settings. Please try again.');
            }
        } finally {
            if (isActive()) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        let active = true;
        async function init() {
            await fetchAndApply(() => active);
        }
        void init();
        return () => {
            active = false;
        };
    }, [fetchAndApply]);

    const handleLogout = async () => {
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
    };

    const handleToggleSidebar = () => {
        if (window.innerWidth <= 960) {
            setMobileDrawerOpen((prev) => !prev);
        } else {
            setSidebarCollapsed((prev) => !prev);
        }
    };

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'settings') return;
        if (nav === 'calendar') navigate('/calendar');
        else if (nav === 'spendly') navigate('/spendly');
        else if (nav === 'lendly') navigate('/lendly');
        else if (nav === 'inflow') navigate('/inflow');
        else if (nav === 'saveora') navigate('/saveora');
        else if (nav === 'custody') navigate('/custody');
        else if (nav === 'convert') navigate('/convert');
        else if (nav === 'finsight') navigate('/finsight');
        else if (nav === 'reports') navigate('/reports');
        else navigate('/dashboard');
    };

    const dashSummary = useMemo(() => computeFinancialSummary(dashDataset), [dashDataset]);

    const persistPreferences = async (next: UserPreferences, msg: string) => {
        setSaving(true);
        const { error: saveErr } = await saveUserPreferences(userId, next);
        setSaving(false);
        if (saveErr) {
            showFeedback(saveErr, true);
            return;
        }
        setPrefs(next);
        showFeedback(msg);
    };

    const handleResetGroup = async (
        group: 'general' | 'appearance' | 'currency' | 'financial'
    ) => {
        if (!window.confirm('Reset this settings group to default values?')) return;

        let next = { ...prefs };
        if (group === 'general') {
            next = {
                ...next,
                language: DEFAULT_USER_PREFERENCES.language,
                default_landing_page: DEFAULT_USER_PREFERENCES.default_landing_page,
                default_date_range: DEFAULT_USER_PREFERENCES.default_date_range,
                default_transaction_view: DEFAULT_USER_PREFERENCES.default_transaction_view,
            };
        } else if (group === 'appearance') {
            next = {
                ...next,
                theme: DEFAULT_USER_PREFERENCES.theme,
                accent_color: DEFAULT_USER_PREFERENCES.accent_color,
                layout_density: DEFAULT_USER_PREFERENCES.layout_density,
                sidebar_collapsed_default:
                    DEFAULT_USER_PREFERENCES.sidebar_collapsed_default,
                reduced_animations: DEFAULT_USER_PREFERENCES.reduced_animations,
            };
        } else if (group === 'currency') {
            next = {
                ...next,
                currency: DEFAULT_USER_PREFERENCES.currency,
                currency_symbol: DEFAULT_USER_PREFERENCES.currency_symbol,
                number_format: DEFAULT_USER_PREFERENCES.number_format,
                date_format: DEFAULT_USER_PREFERENCES.date_format,
                time_format: DEFAULT_USER_PREFERENCES.time_format,
                timezone: DEFAULT_USER_PREFERENCES.timezone,
                first_day_of_week: DEFAULT_USER_PREFERENCES.first_day_of_week,
            };
        } else {
            next = {
                ...next,
                default_account_id: null,
                default_payment_method: DEFAULT_USER_PREFERENCES.default_payment_method,
                budget_reset_day: DEFAULT_USER_PREFERENCES.budget_reset_day,
                savings_reminder_enabled:
                    DEFAULT_USER_PREFERENCES.savings_reminder_enabled,
                expense_confirmation_required:
                    DEFAULT_USER_PREFERENCES.expense_confirmation_required,
                show_financial_summary: DEFAULT_USER_PREFERENCES.show_financial_summary,
            };
        }

        await persistPreferences(next, 'Preferences reset to defaults.');
    };

    const handleSaveFinancialPrefs = async () => {
        const limitNum = Number(monthlyBudget || 0);
        if (!Number.isFinite(limitNum) || limitNum < 0) {
            showFeedback('Monthly budget limit must be zero or positive.', true);
            return;
        }
        await supabase.auth.updateUser({
            data: { monthly_expense_limit: limitNum },
        });
        await persistPreferences(prefs, 'Financial preferences saved.');
    };

    const handleSaveNotifications = async () => {
        setSaving(true);
        const { error: nErr } = await saveNotificationPreferences(userId, notifications);
        setSaving(false);
        if (nErr) {
            showFeedback(nErr, true);
            return;
        }
        showFeedback('Notification preferences saved.');
    };

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="settings"
                collapsed={sidebarCollapsed}
                mobileOpen={mobileDrawerOpen}
                userName={userName}
                userEmail={userEmail}
                onSelectNav={handleSelectNav}
                onCloseMobile={() => setMobileDrawerOpen(false)}
                onLogout={handleLogout}
            />

            <div className="dash-main">
                <DashboardHeader
                    userName={userName}
                    userEmail={userEmail}
                    collapsed={sidebarCollapsed}
                    pendingLending={dashSummary.totalPendingLending}
                    upcomingPayments={dashSummary.upcomingPayments}
                    onToggleSidebar={handleToggleSidebar}
                    onLogout={handleLogout}
                    onOpenSettings={() => setActiveSection('general')}
                />

                <main className="dash-content st-content">
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">Settings</h2>
                            <p className="sp-page-sub">
                                Manage your profile, appearance, regional formatting, security,
                                and data.
                            </p>
                        </div>
                    </section>

                    {feedback && (
                        <div
                            className={`st-feedback ${feedback.isError ? 'error' : 'success'}`}
                            role="status"
                        >
                            {feedback.isError ? (
                                <AlertCircle size={16} />
                            ) : (
                                <CheckCircle2 size={16} />
                            )}
                            <span>{feedback.text}</span>
                        </div>
                    )}

                    {error && (
                        <div className="dash-error-banner" role="alert">
                            <div className="dash-error-text">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => void fetchAndApply(() => true)}
                            >
                                <RefreshCw size={14} />
                                <span>Retry</span>
                            </button>
                        </div>
                    )}

                    {tablesMissing && (
                        <div className="cal-setup-banner">
                            <AlertCircle size={16} />
                            <span>
                                Settings database tables are not yet created in Supabase. Run{' '}
                                <code>supabase/migrations/20261130_create_settings_tables.sql</code>{' '}
                                in Supabase SQL Editor for cloud preference sync.
                            </span>
                        </div>
                    )}

                    <div
                        className={`st-layout ${mobileDetailOpen ? 'mobile-detail' : ''}`}
                    >
                        {/* LEFT SETTINGS NAVIGATION */}
                        <nav className="dash-card st-nav-card" aria-label="Settings Sections">
                            {SETTINGS_MENU.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={`st-nav-item ${
                                        activeSection === item.id ? 'active' : ''
                                    }`}
                                    onClick={() => {
                                        setActiveSection(item.id);
                                        setMobileDetailOpen(true);
                                    }}
                                >
                                    <span className="st-nav-icon">
                                        {renderMenuIcon(item.id)}
                                    </span>
                                    <div className="st-nav-text">
                                        <strong>{item.label}</strong>
                                        <small>{item.description}</small>
                                    </div>
                                </button>
                            ))}
                        </nav>

                        {/* RIGHT SETTINGS CONTENT */}
                        <div className="st-detail-pane">
                            <button
                                type="button"
                                className="dash-btn-outline st-mobile-back"
                                onClick={() => setMobileDetailOpen(false)}
                            >
                                <ArrowLeft size={14} />
                                <span>All Settings</span>
                            </button>

                            {loading ? (
                                <div className="dash-card">
                                    <div className="dash-skel" style={{ height: '240px' }} />
                                </div>
                            ) : (
                                <>
                                    {/* 1. GENERAL SETTINGS */}
                                    {activeSection === 'general' && (
                                        <section className="dash-card st-section-card">
                                            <div className="dash-card-head">
                                                <div>
                                                    <h3>General Settings</h3>
                                                    <small>
                                                        Configure default startup behavior and
                                                        views
                                                    </small>
                                                </div>
                                            </div>

                                            <div className="sp-form-grid">
                                                <label className="st-field">
                                                    <span>Application Language</span>
                                                    <select
                                                        value={prefs.language}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                language: e.target.value,
                                                            })
                                                        }
                                                    >
                                                        <option value="en">English</option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>
                                                        Default Landing / Start Page After Login
                                                    </span>
                                                    <select
                                                        value={prefs.default_landing_page}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                default_landing_page:
                                                                    e.target.value,
                                                            })
                                                        }
                                                    >
                                                        <option value="/dashboard">Dashboard</option>
                                                        <option value="/spendly">Spendly</option>
                                                        <option value="/lendly">Lendly</option>
                                                        <option value="/inflow">Inflow</option>
                                                        <option value="/saveora">Saveora</option>
                                                        <option value="/calendar">Calendar</option>
                                                        <option value="/reports">
                                                            History &amp; Reports
                                                        </option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Default Date Range</span>
                                                    <select
                                                        value={prefs.default_date_range}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                default_date_range:
                                                                    e.target.value,
                                                            })
                                                        }
                                                    >
                                                        <option value="7d">Last 7 Days</option>
                                                        <option value="30d">Last 30 Days</option>
                                                        <option value="6m">Last 6 Months</option>
                                                        <option value="12m">Last 12 Months</option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Default Transaction View</span>
                                                    <select
                                                        value={prefs.default_transaction_view}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                default_transaction_view: e.target
                                                                    .value as 'table' | 'cards',
                                                            })
                                                        }
                                                    >
                                                        <option value="table">Table View</option>
                                                        <option value="cards">Card View</option>
                                                    </select>
                                                </label>
                                            </div>

                                            <div className="st-actions-footer">
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline"
                                                    onClick={() => void handleResetGroup('general')}
                                                >
                                                    Reset to Default
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary"
                                                    disabled={saving}
                                                    onClick={() =>
                                                        void persistPreferences(
                                                            prefs,
                                                            'General settings saved.'
                                                        )
                                                    }
                                                >
                                                    {saving ? 'Saving...' : 'Save Changes'}
                                                </button>
                                            </div>
                                        </section>
                                    )}

                                    {/* 2. PROFILE SETTINGS */}
                                    {activeSection === 'profile' && (
                                        <SettingsProfileSection
                                            userId={userId}
                                            initialName={userName}
                                            initialEmail={userEmail}
                                            initialPhone={userPhone}
                                            initialAvatarPath={avatarPath}
                                            createdAt={createdAt}
                                            onFeedback={showFeedback}
                                            onProfileUpdated={(nextName, nextEmail) => {
                                                setUserName(nextName);
                                                setUserEmail(nextEmail);
                                            }}
                                        />
                                    )}

                                    {/* 3. APPEARANCE SETTINGS */}
                                    {activeSection === 'appearance' && (
                                        <section className="dash-card st-section-card">
                                            <div className="dash-card-head">
                                                <div>
                                                    <h3>Appearance Settings</h3>
                                                    <small>
                                                        Theme and display changes apply
                                                        immediately
                                                    </small>
                                                </div>
                                            </div>

                                            <div className="sp-form-grid">
                                                <label className="st-field">
                                                    <span>Theme Mode</span>
                                                    <select
                                                        value={prefs.theme}
                                                        onChange={(e) => {
                                                            const next: UserPreferences = {
                                                                ...prefs,
                                                                theme: e.target.value as ThemeMode,
                                                            };
                                                            setPrefs(next);
                                                            applyAppearancePreferences(next);
                                                        }}
                                                    >
                                                        <option value="light">Light Mode</option>
                                                        <option value="dark">Dark Mode</option>
                                                        <option value="system">
                                                            System Default
                                                        </option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Layout Density</span>
                                                    <select
                                                        value={prefs.layout_density}
                                                        onChange={(e) => {
                                                            const next: UserPreferences = {
                                                                ...prefs,
                                                                layout_density: e.target
                                                                    .value as LayoutDensity,
                                                            };
                                                            setPrefs(next);
                                                            applyAppearancePreferences(next);
                                                        }}
                                                    >
                                                        <option value="comfortable">
                                                            Comfortable
                                                        </option>
                                                        <option value="compact">Compact</option>
                                                    </select>
                                                </label>
                                            </div>

                                            <div className="st-accent-block">
                                                <span className="st-label-text">Accent Color</span>
                                                <div className="st-swatches">
                                                    {ACCENT_COLORS.map((clr) => (
                                                        <button
                                                            key={clr.hex}
                                                            type="button"
                                                            className={`st-swatch-btn ${
                                                                prefs.accent_color === clr.hex
                                                                    ? 'active'
                                                                    : ''
                                                            }`}
                                                            style={{ background: clr.hex }}
                                                            title={clr.name}
                                                            onClick={() => {
                                                                const next: UserPreferences = {
                                                                    ...prefs,
                                                                    accent_color: clr.hex,
                                                                };
                                                                setPrefs(next);
                                                                applyAppearancePreferences(next);
                                                            }}
                                                        />
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="st-toggles">
                                                <label className="sp-check">
                                                    <input
                                                        type="checkbox"
                                                        checked={prefs.sidebar_collapsed_default}
                                                        onChange={(e) => {
                                                            const val = e.target.checked;
                                                            setSidebarCollapsed(val);
                                                            setPrefs({
                                                                ...prefs,
                                                                sidebar_collapsed_default: val,
                                                            });
                                                        }}
                                                    />
                                                    <span>Start with collapsed sidebar</span>
                                                </label>
                                                <label className="sp-check">
                                                    <input
                                                        type="checkbox"
                                                        checked={prefs.reduced_animations}
                                                        onChange={(e) => {
                                                            const next: UserPreferences = {
                                                                ...prefs,
                                                                reduced_animations:
                                                                    e.target.checked,
                                                            };
                                                            setPrefs(next);
                                                            applyAppearancePreferences(next);
                                                        }}
                                                    />
                                                    <span>Reduced animations</span>
                                                </label>
                                            </div>

                                            <div className="st-actions-footer">
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline"
                                                    onClick={() =>
                                                        void handleResetGroup('appearance')
                                                    }
                                                >
                                                    Reset to Default
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary"
                                                    disabled={saving}
                                                    onClick={() =>
                                                        void persistPreferences(
                                                            prefs,
                                                            'Appearance settings saved.'
                                                        )
                                                    }
                                                >
                                                    {saving ? 'Saving...' : 'Save Changes'}
                                                </button>
                                            </div>
                                        </section>
                                    )}

                                    {/* 4. CURRENCY & REGIONAL */}
                                    {activeSection === 'currency' && (
                                        <section className="dash-card st-section-card">
                                            <div className="dash-card-head">
                                                <div>
                                                    <h3>Currency &amp; Regional Settings</h3>
                                                    <small>
                                                        Display formatting across all MONETRA
                                                        modules
                                                    </small>
                                                </div>
                                            </div>

                                            <div className="sv-rule-note" style={{ marginBottom: '14px' }}>
                                                Display formatting only: changing your currency
                                                updates how amounts are formatted without converting
                                                existing stored numeric values.
                                            </div>

                                            <div className="sp-form-grid">
                                                <label className="st-field">
                                                    <span>Currency</span>
                                                    <select
                                                        value={prefs.currency}
                                                        onChange={(e) => {
                                                            const opt = CURRENCY_OPTIONS.find(
                                                                (c) => c.code === e.target.value
                                                            );
                                                            if (!opt) return;
                                                            setPrefs({
                                                                ...prefs,
                                                                currency: opt.code as CurrencyCode,
                                                                currency_symbol: opt.symbol,
                                                                number_format: opt.defaultLocale,
                                                            });
                                                        }}
                                                    >
                                                        {CURRENCY_OPTIONS.map((opt) => (
                                                            <option key={opt.code} value={opt.code}>
                                                                {opt.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Number Formatting</span>
                                                    <select
                                                        value={prefs.number_format}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                number_format: e.target.value as
                                                                    | 'en-IN'
                                                                    | 'en-US',
                                                            })
                                                        }
                                                    >
                                                        <option value="en-IN">
                                                            Indian (1,00,000)
                                                        </option>
                                                        <option value="en-US">
                                                            International (100,000)
                                                        </option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Date Format</span>
                                                    <select
                                                        value={prefs.date_format}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                date_format: e.target
                                                                    .value as DateFormatOption,
                                                            })
                                                        }
                                                    >
                                                        <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                                                        <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                                                        <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Time Format</span>
                                                    <select
                                                        value={prefs.time_format}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                time_format: e.target
                                                                    .value as TimeFormatOption,
                                                            })
                                                        }
                                                    >
                                                        <option value="12h">12-hour (AM/PM)</option>
                                                        <option value="24h">24-hour</option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Time Zone</span>
                                                    <select
                                                        value={prefs.timezone}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                timezone: e.target.value,
                                                            })
                                                        }
                                                    >
                                                        <option value="Asia/Kolkata">
                                                            Asia/Kolkata (IST)
                                                        </option>
                                                        <option value="UTC">UTC</option>
                                                        <option value="America/New_York">
                                                            America/New_York
                                                        </option>
                                                        <option value="Europe/London">
                                                            Europe/London
                                                        </option>
                                                        <option value="Asia/Dubai">Asia/Dubai</option>
                                                        <option value="Asia/Singapore">
                                                            Asia/Singapore
                                                        </option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>First Day of the Week</span>
                                                    <select
                                                        value={prefs.first_day_of_week}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                first_day_of_week: Number(
                                                                    e.target.value
                                                                ) as 0 | 1,
                                                            })
                                                        }
                                                    >
                                                        <option value={1}>Monday</option>
                                                        <option value={0}>Sunday</option>
                                                    </select>
                                                </label>
                                            </div>

                                            <div className="st-actions-footer">
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline"
                                                    onClick={() => void handleResetGroup('currency')}
                                                >
                                                    Reset to Default
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary"
                                                    disabled={saving}
                                                    onClick={() =>
                                                        void persistPreferences(
                                                            prefs,
                                                            'Regional settings saved.'
                                                        )
                                                    }
                                                >
                                                    {saving ? 'Saving...' : 'Save Changes'}
                                                </button>
                                            </div>
                                        </section>
                                    )}

                                    {/* 5. FINANCIAL PREFERENCES */}
                                    {activeSection === 'financial' && (
                                        <section className="dash-card st-section-card">
                                            <div className="dash-card-head">
                                                <div>
                                                    <h3>Financial Preferences</h3>
                                                    <small>
                                                        Default accounts, budget limit &amp;
                                                        confirmations
                                                    </small>
                                                </div>
                                            </div>

                                            <div className="sp-form-grid">
                                                <label className="st-field">
                                                    <span>Default Account</span>
                                                    <select
                                                        value={prefs.default_account_id ?? ''}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                default_account_id:
                                                                    e.target.value || null,
                                                            })
                                                        }
                                                    >
                                                        <option value="">None selected</option>
                                                        {accounts.map((acc) => (
                                                            <option key={acc.id} value={acc.id}>
                                                                {acc.account_type.toUpperCase()} (
                                                                {formatCurrency(
                                                                    Number(acc.balance)
                                                                )}
                                                                )
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>Default Payment Method</span>
                                                    <select
                                                        value={prefs.default_payment_method}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                default_payment_method:
                                                                    e.target.value,
                                                            })
                                                        }
                                                    >
                                                        <option value="cash">Cash</option>
                                                        <option value="upi">UPI</option>
                                                        <option value="bank_transfer">
                                                            Bank Transfer
                                                        </option>
                                                        <option value="debit_card">
                                                            Debit Card
                                                        </option>
                                                        <option value="credit_card">
                                                            Credit Card
                                                        </option>
                                                        <option value="other">Other</option>
                                                    </select>
                                                </label>

                                                <label className="st-field">
                                                    <span>
                                                        Monthly Expense Limit ({prefs.currency_symbol})
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="100"
                                                        value={monthlyBudget}
                                                        onChange={(e) =>
                                                            setMonthlyBudget(e.target.value)
                                                        }
                                                    />
                                                </label>

                                                <label className="st-field">
                                                    <span>Monthly Budget Reset Day</span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        max="28"
                                                        value={prefs.budget_reset_day}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                budget_reset_day: Math.min(
                                                                    28,
                                                                    Math.max(
                                                                        1,
                                                                        Number(e.target.value) || 1
                                                                    )
                                                                ),
                                                            })
                                                        }
                                                    />
                                                </label>
                                            </div>

                                            <div className="st-toggles">
                                                <label className="sp-check">
                                                    <input
                                                        type="checkbox"
                                                        checked={prefs.savings_reminder_enabled}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                savings_reminder_enabled:
                                                                    e.target.checked,
                                                            })
                                                        }
                                                    />
                                                    <span>Savings contribution reminders</span>
                                                </label>
                                                <label className="sp-check">
                                                    <input
                                                        type="checkbox"
                                                        checked={prefs.expense_confirmation_required}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                expense_confirmation_required:
                                                                    e.target.checked,
                                                            })
                                                        }
                                                    />
                                                    <span>
                                                        Require confirmation before recording
                                                        expenses
                                                    </span>
                                                </label>
                                                <label className="sp-check">
                                                    <input
                                                        type="checkbox"
                                                        checked={prefs.show_financial_summary}
                                                        onChange={(e) =>
                                                            setPrefs({
                                                                ...prefs,
                                                                show_financial_summary:
                                                                    e.target.checked,
                                                            })
                                                        }
                                                    />
                                                    <span>
                                                        Display financial summary cards on Dashboard
                                                    </span>
                                                </label>
                                            </div>

                                            <div className="st-actions-footer">
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline"
                                                    onClick={() =>
                                                        void handleResetGroup('financial')
                                                    }
                                                >
                                                    Reset to Default
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary"
                                                    disabled={saving}
                                                    onClick={() => void handleSaveFinancialPrefs()}
                                                >
                                                    {saving ? 'Saving...' : 'Save Changes'}
                                                </button>
                                            </div>
                                        </section>
                                    )}

                                    {/* 6. NOTIFICATIONS */}
                                    {activeSection === 'notifications' && (
                                        <section className="dash-card st-section-card">
                                            <div className="dash-card-head">
                                                <div>
                                                    <h3>Notification Preferences</h3>
                                                    <small>
                                                        In-app reminders and timing preferences
                                                    </small>
                                                </div>
                                            </div>

                                            <div className="sv-rule-note" style={{ marginBottom: '14px' }}>
                                                In-app reminders appear in your MONETRA header &amp;
                                                Calendar. Email alerts require an external scheduled
                                                mailer if enabled.
                                            </div>

                                            <div className="st-notif-list">
                                                {notifications.map((row, idx) => (
                                                    <div key={row.notification_type} className="st-notif-row">
                                                        <div className="st-notif-info">
                                                            <strong>{row.label}</strong>
                                                            <small>{row.description}</small>
                                                        </div>

                                                        <div className="st-notif-controls">
                                                            <select
                                                                className="cal-filter-select"
                                                                value={row.reminder_timing}
                                                                disabled={!row.is_enabled}
                                                                onChange={(e) => {
                                                                    const copy = [...notifications];
                                                                    copy[idx] = {
                                                                        ...row,
                                                                        reminder_timing: e.target
                                                                            .value as ReminderTiming,
                                                                    };
                                                                    setNotifications(copy);
                                                                }}
                                                            >
                                                                <option value="on_due_date">
                                                                    On due date
                                                                </option>
                                                                <option value="1_day_before">
                                                                    1 day before
                                                                </option>
                                                                <option value="3_days_before">
                                                                    3 days before
                                                                </option>
                                                                <option value="1_week_before">
                                                                    1 week before
                                                                </option>
                                                            </select>

                                                            <label className="sp-check">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={row.is_enabled}
                                                                    onChange={(e) => {
                                                                        const copy = [
                                                                            ...notifications,
                                                                        ];
                                                                        copy[idx] = {
                                                                            ...row,
                                                                            is_enabled:
                                                                                e.target.checked,
                                                                        };
                                                                        setNotifications(copy);
                                                                    }}
                                                                />
                                                                <span>Enabled</span>
                                                            </label>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="st-actions-footer">
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary"
                                                    disabled={saving}
                                                    onClick={() => void handleSaveNotifications()}
                                                >
                                                    {saving ? 'Saving...' : 'Save Preferences'}
                                                </button>
                                            </div>
                                        </section>
                                    )}

                                    {/* 7. SECURITY & PRIVACY */}
                                    {activeSection === 'security' && (
                                        <SettingsSecuritySection
                                            userEmail={userEmail}
                                            onFeedback={showFeedback}
                                        />
                                    )}

                                    {/* 8. DATA MANAGEMENT */}
                                    {activeSection === 'data' && (
                                        <SettingsDataSection
                                            userId={userId}
                                            userEmail={userEmail}
                                            userName={userName}
                                            onFeedback={showFeedback}
                                        />
                                    )}

                                    {/* 9. ABOUT MONETRA */}
                                    {activeSection === 'about' && (
                                        <section className="dash-card st-section-card">
                                            <div className="st-about-card">
                                                <img
                                                    src="/assets/monetra-logo.png"
                                                    alt="MONETRA Logo"
                                                />
                                                <div>
                                                    <h3>MONETRA</h3>
                                                    <span className="st-about-tag">
                                                        TRACK • PLAN • GROW
                                                    </span>
                                                    <p>
                                                        Personal Money Management Application for
                                                        tracking expenses, lending, income, savings
                                                        goals, calendar reminders, and financial
                                                        reports.
                                                    </p>
                                                    <div className="st-about-meta">
                                                        <span>
                                                            Version: <b>1.0.0</b>
                                                        </span>
                                                        <span>
                                                            Platform: <b>React + TypeScript + Supabase</b>
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </section>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}
