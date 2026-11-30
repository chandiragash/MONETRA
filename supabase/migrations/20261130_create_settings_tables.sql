-- MONETRA Settings Module: user_preferences, notification_preferences, account_deletion_requests & profile-avatars storage

-- 1. User Preferences
create table if not exists public.user_preferences (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null unique references auth.users(id) on delete cascade,
    language text not null default 'en',
    theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
    accent_color text not null default '#176F88',
    layout_density text not null default 'comfortable' check (layout_density in ('comfortable', 'compact')),
    sidebar_collapsed_default boolean not null default false,
    reduced_animations boolean not null default false,
    currency text not null default 'INR' check (currency in ('INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD')),
    currency_symbol text not null default '₹',
    number_format text not null default 'en-IN' check (number_format in ('en-IN', 'en-US')),
    date_format text not null default 'DD/MM/YYYY' check (date_format in ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')),
    time_format text not null default '12h' check (time_format in ('12h', '24h')),
    timezone text not null default 'Asia/Kolkata',
    first_day_of_week integer not null default 1 check (first_day_of_week in (0, 1)),
    default_account_id uuid references public.accounts(id) on delete set null,
    default_payment_method text not null default 'upi',
    default_landing_page text not null default '/dashboard',
    default_date_range text not null default '30d',
    default_transaction_view text not null default 'table' check (default_transaction_view in ('table', 'cards')),
    budget_reset_day integer not null default 1 check (budget_reset_day between 1 and 28),
    savings_reminder_enabled boolean not null default true,
    expense_confirmation_required boolean not null default false,
    show_financial_summary boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;
grant select, insert, update, delete on table public.user_preferences to authenticated;

drop policy if exists "Users can view their own preferences" on public.user_preferences;
drop policy if exists "user_prefs_own" on public.user_preferences;
create policy "Users can view their own preferences"
    on public.user_preferences for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own preferences" on public.user_preferences;
create policy "Users can insert their own preferences"
    on public.user_preferences for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own preferences" on public.user_preferences;
create policy "Users can update their own preferences"
    on public.user_preferences for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own preferences" on public.user_preferences;
create policy "Users can delete their own preferences"
    on public.user_preferences for delete to authenticated
    using (auth.uid() = user_id);

-- 2. Notification Preferences
create table if not exists public.notification_preferences (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    notification_type text not null,
    is_enabled boolean not null default true,
    in_app_enabled boolean not null default true,
    email_enabled boolean not null default false,
    reminder_timing text not null default '1_day_before' check (
        reminder_timing in ('on_due_date', '1_day_before', '3_days_before', '1_week_before')
    ),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, notification_type)
);

create index if not exists notification_preferences_user_idx
    on public.notification_preferences (user_id);

alter table public.notification_preferences enable row level security;
grant select, insert, update, delete on table public.notification_preferences to authenticated;

drop policy if exists "Users can view their own notification preferences" on public.notification_preferences;
create policy "Users can view their own notification preferences"
    on public.notification_preferences for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own notification preferences" on public.notification_preferences;
create policy "Users can insert their own notification preferences"
    on public.notification_preferences for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own notification preferences" on public.notification_preferences;
create policy "Users can update their own notification preferences"
    on public.notification_preferences for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own notification preferences" on public.notification_preferences;
create policy "Users can delete their own notification preferences"
    on public.notification_preferences for delete to authenticated
    using (auth.uid() = user_id);

-- 3. Account Deletion Requests (secure workflow without exposing admin privileges)
create table if not exists public.account_deletion_requests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    reason text,
    status text not null default 'pending' check (status in ('pending', 'cancelled')),
    requested_at timestamptz not null default now()
);

alter table public.account_deletion_requests enable row level security;
grant select, insert, update on table public.account_deletion_requests to authenticated;

drop policy if exists "Users can view their own deletion requests" on public.account_deletion_requests;
create policy "Users can view their own deletion requests"
    on public.account_deletion_requests for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can create their own deletion requests" on public.account_deletion_requests;
create policy "Users can create their own deletion requests"
    on public.account_deletion_requests for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own deletion requests" on public.account_deletion_requests;
create policy "Users can update their own deletion requests"
    on public.account_deletion_requests for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- 4. Private Profile Avatars Storage Bucket
insert into storage.buckets (id, name, public)
values ('profile-avatars', 'profile-avatars', false)
on conflict (id) do nothing;

drop policy if exists "Users can upload their own avatar" on storage.objects;
create policy "Users can upload their own avatar"
    on storage.objects for insert to authenticated
    with check (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can view their own avatar" on storage.objects;
create policy "Users can view their own avatar"
    on storage.objects for select to authenticated
    using (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can update their own avatar" on storage.objects;
create policy "Users can update their own avatar"
    on storage.objects for update to authenticated
    using (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can delete their own avatar" on storage.objects;
create policy "Users can delete their own avatar"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );
