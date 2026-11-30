import { supabase } from './supabase';

export type ThemeMode = 'light' | 'dark' | 'system';
export type LayoutDensity = 'comfortable' | 'compact';
export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD';
export type DateFormatOption = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
export type TimeFormatOption = '12h' | '24h';
export type ReminderTiming =
    | 'on_due_date'
    | '1_day_before'
    | '3_days_before'
    | '1_week_before';

export interface UserPreferences {
    language: string;
    theme: ThemeMode;
    accent_color: string;
    layout_density: LayoutDensity;
    sidebar_collapsed_default: boolean;
    reduced_animations: boolean;
    currency: CurrencyCode;
    currency_symbol: string;
    number_format: 'en-IN' | 'en-US';
    date_format: DateFormatOption;
    time_format: TimeFormatOption;
    timezone: string;
    first_day_of_week: 0 | 1;
    default_account_id: string | null;
    default_payment_method: string;
    default_landing_page: string;
    default_date_range: string;
    default_transaction_view: 'table' | 'cards';
    budget_reset_day: number;
    savings_reminder_enabled: boolean;
    expense_confirmation_required: boolean;
    show_financial_summary: boolean;
}

export interface NotificationPreferenceRow {
    notification_type: string;
    label: string;
    description: string;
    is_enabled: boolean;
    in_app_enabled: boolean;
    email_enabled: boolean;
    reminder_timing: ReminderTiming;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
    language: 'en',
    theme: 'light',
    accent_color: '#176F88',
    layout_density: 'comfortable',
    sidebar_collapsed_default: false,
    reduced_animations: false,
    currency: 'INR',
    currency_symbol: '₹',
    number_format: 'en-IN',
    date_format: 'DD/MM/YYYY',
    time_format: '12h',
    timezone: 'Asia/Kolkata',
    first_day_of_week: 1,
    default_account_id: null,
    default_payment_method: 'upi',
    default_landing_page: '/dashboard',
    default_date_range: '30d',
    default_transaction_view: 'table',
    budget_reset_day: 1,
    savings_reminder_enabled: true,
    expense_confirmation_required: false,
    show_financial_summary: true,
};

export const CURRENCY_OPTIONS: {
    code: CurrencyCode;
    label: string;
    symbol: string;
    defaultLocale: 'en-IN' | 'en-US';
}[] = [
    { code: 'INR', label: 'INR – Indian Rupee (₹)', symbol: '₹', defaultLocale: 'en-IN' },
    { code: 'USD', label: 'USD – US Dollar ($)', symbol: '$', defaultLocale: 'en-US' },
    { code: 'EUR', label: 'EUR – Euro (€)', symbol: '€', defaultLocale: 'en-US' },
    { code: 'GBP', label: 'GBP – British Pound (£)', symbol: '£', defaultLocale: 'en-US' },
    { code: 'AED', label: 'AED – UAE Dirham (د.إ)', symbol: 'د.إ', defaultLocale: 'en-US' },
    { code: 'SGD', label: 'SGD – Singapore Dollar (S$)', symbol: 'S$', defaultLocale: 'en-US' },
];

export const ACCENT_COLORS = [
    { name: 'MONETRA Teal', hex: '#176F88' },
    { name: 'Deep Emerald', hex: '#059669' },
    { name: 'Ocean Blue', hex: '#2563EB' },
    { name: 'Indigo', hex: '#4F46E5' },
    { name: 'Slate Navy', hex: '#1E293B' },
];

export const NOTIFICATION_TYPES: {
    type: string;
    label: string;
    description: string;
}[] = [
    {
        type: 'expense_reminders',
        label: 'Expense Reminders',
        description: 'Reminders for recurring expenses and scheduled bills.',
    },
    {
        type: 'income_reminders',
        label: 'Income Reminders',
        description: 'Expected recurring income confirmation reminders.',
    },
    {
        type: 'lending_due_reminders',
        label: 'Lending Due Date Reminders',
        description: 'Alerts when borrower expected return dates approach.',
    },
    {
        type: 'borrowing_due_reminders',
        label: 'Borrowing Due Date Reminders',
        description: 'Alerts for upcoming borrowed money repayments.',
    },
    {
        type: 'savings_reminders',
        label: 'Savings Reminders',
        description: 'Goal contribution and target deadline reminders.',
    },
    {
        type: 'budget_alerts',
        label: 'Budget Alerts',
        description: 'Warnings when approaching or exceeding monthly expense limits.',
    },
    {
        type: 'monthly_reports',
        label: 'Monthly Reports',
        description: 'Monthly financial summary availability alerts.',
    },
    {
        type: 'security_notifications',
        label: 'Security Notifications',
        description: 'Password, email, and session security alerts.',
    },
];

export const ACTIVE_PREFS_STORAGE_KEY = 'monetra_active_prefs';

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
    );
}

export function applyAppearancePreferences(prefs: UserPreferences): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    let resolvedTheme: 'light' | 'dark' = 'light';
    if (prefs.theme === 'dark') {
        resolvedTheme = 'dark';
    } else if (prefs.theme === 'system' && typeof window !== 'undefined') {
        resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    }

    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-density', prefs.layout_density);
    root.setAttribute('data-reduced-motion', prefs.reduced_animations ? 'true' : 'false');
    root.style.setProperty('--monetra-accent', prefs.accent_color || '#176F88');

    try {
        localStorage.setItem(ACTIVE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage quota issues
    }
}

export function loadCachedPreferences(): UserPreferences {
    try {
        const raw = localStorage.getItem(ACTIVE_PREFS_STORAGE_KEY);
        if (!raw) return DEFAULT_USER_PREFERENCES;
        return { ...DEFAULT_USER_PREFERENCES, ...(JSON.parse(raw) as Partial<UserPreferences>) };
    } catch {
        return DEFAULT_USER_PREFERENCES;
    }
}

export async function fetchUserSettings(userId: string): Promise<{
    preferences: UserPreferences;
    notifications: NotificationPreferenceRow[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [prefRes, notifRes] = await Promise.all([
        supabase
            .from('user_preferences')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle(),
        supabase
            .from('notification_preferences')
            .select('*')
            .eq('user_id', userId),
    ]);

    const missing = isMissingRelation(prefRes.error) || isMissingRelation(notifRes.error);
    if (missing) {
        const cached = loadCachedPreferences();
        return {
            preferences: cached,
            notifications: NOTIFICATION_TYPES.map((nt) => ({
                notification_type: nt.type,
                label: nt.label,
                description: nt.description,
                is_enabled: true,
                in_app_enabled: true,
                email_enabled: false,
                reminder_timing: '1_day_before',
            })),
            tablesMissing: true,
            error: null,
        };
    }

    const firstError = prefRes.error?.message || notifRes.error?.message || null;
    const mergedPrefs: UserPreferences = {
        ...DEFAULT_USER_PREFERENCES,
        ...((prefRes.data as Partial<UserPreferences> | null) ?? {}),
    };

    const existingNotifMap = new Map<
        string,
        {
            is_enabled: boolean;
            in_app_enabled: boolean;
            email_enabled: boolean;
            reminder_timing: ReminderTiming;
        }
    >();
    for (const row of (notifRes.data as {
        notification_type: string;
        is_enabled: boolean;
        in_app_enabled: boolean;
        email_enabled: boolean;
        reminder_timing: ReminderTiming;
    }[]) ?? []) {
        existingNotifMap.set(row.notification_type, row);
    }

    const notifications: NotificationPreferenceRow[] = NOTIFICATION_TYPES.map((nt) => {
        const saved = existingNotifMap.get(nt.type);
        return {
            notification_type: nt.type,
            label: nt.label,
            description: nt.description,
            is_enabled: saved ? saved.is_enabled : true,
            in_app_enabled: saved ? saved.in_app_enabled : true,
            email_enabled: saved ? saved.email_enabled : false,
            reminder_timing: saved ? saved.reminder_timing : '1_day_before',
        };
    });

    applyAppearancePreferences(mergedPrefs);

    return {
        preferences: mergedPrefs,
        notifications,
        tablesMissing: false,
        error: firstError,
    };
}

export async function saveUserPreferences(
    userId: string,
    prefs: UserPreferences
): Promise<{ error: string | null }> {
    applyAppearancePreferences(prefs);

    const { error } = await supabase.from('user_preferences').upsert(
        {
            user_id: userId,
            ...prefs,
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
    );

    if (error && isMissingRelation(error)) {
        return { error: 'Run the Settings database migration to persist across devices.' };
    }
    return { error: error ? error.message : null };
}

export async function saveNotificationPreferences(
    userId: string,
    rows: NotificationPreferenceRow[]
): Promise<{ error: string | null }> {
    const payload = rows.map((r) => ({
        user_id: userId,
        notification_type: r.notification_type,
        is_enabled: r.is_enabled,
        in_app_enabled: r.in_app_enabled,
        email_enabled: r.email_enabled,
        reminder_timing: r.reminder_timing,
        updated_at: new Date().toISOString(),
    }));

    const { error } = await supabase
        .from('notification_preferences')
        .upsert(payload, { onConflict: 'user_id,notification_type' });

    if (error && isMissingRelation(error)) {
        return { error: 'Run the Settings database migration first.' };
    }
    return { error: error ? error.message : null };
}

const AVATAR_BUCKET = 'profile-avatars';
const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export async function uploadProfileAvatar(
    userId: string,
    file: File
): Promise<{ path: string | null; error: string | null }> {
    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
        return { path: null, error: 'Invalid image format. Use JPG, PNG, or WebP.' };
    }
    if (file.size > MAX_AVATAR_BYTES) {
        return { path: null, error: 'Image size must be 2 MB or less.' };
    }

    const ext = file.name.split('.').pop() || 'png';
    const path = `${userId}/avatar_${Date.now()}.${ext}`;

    const { error } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(path, file, { upsert: true });

    if (error) return { path: null, error: error.message };
    return { path, error: null };
}

export async function getAvatarSignedUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
        .from(AVATAR_BUCKET)
        .createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
}
