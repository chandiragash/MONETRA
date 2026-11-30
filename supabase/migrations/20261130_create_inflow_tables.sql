-- MONETRA Inflow Module: income_categories, recurring_income & attachment storage
-- Reuses existing public.transactions and public.accounts tables.

-- 1. Income Categories
create table if not exists public.income_categories (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null,
    is_disabled boolean not null default false,
    is_default boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists income_categories_user_idx
    on public.income_categories (user_id);

alter table public.income_categories enable row level security;
grant select, insert, update, delete on table public.income_categories to authenticated;

create policy "Users can view their own income categories"
    on public.income_categories for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own income categories"
    on public.income_categories for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own income categories"
    on public.income_categories for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own income categories"
    on public.income_categories for delete to authenticated
    using (auth.uid() = user_id);

-- 2. Recurring Income Schedules (Expected income reminders, manual confirmation)
create table if not exists public.recurring_income (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    category text not null,
    expected_amount numeric(12, 2) not null check (expected_amount > 0),
    frequency text not null check (frequency in ('weekly', 'monthly', 'yearly')),
    payment_method text not null,
    account_type text check (account_type in ('cash', 'bank')),
    start_date date not null,
    next_expected_date date not null,
    end_date date,
    is_active boolean not null default true,
    reminder_enabled boolean not null default true,
    last_confirmed_date date,
    created_at timestamptz not null default now()
);

create index if not exists recurring_income_user_idx
    on public.recurring_income (user_id, next_expected_date);

alter table public.recurring_income enable row level security;
grant select, insert, update, delete on table public.recurring_income to authenticated;

create policy "Users can view their own recurring income"
    on public.recurring_income for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own recurring income"
    on public.recurring_income for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own recurring income"
    on public.recurring_income for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own recurring income"
    on public.recurring_income for delete to authenticated
    using (auth.uid() = user_id);

-- 3. Private Inflow Attachments Bucket & Owner-only Policies
insert into storage.buckets (id, name, public)
values ('inflow-attachments', 'inflow-attachments', false)
on conflict (id) do nothing;

create policy "Users can upload their own inflow attachments"
    on storage.objects for insert to authenticated
    with check (
        bucket_id = 'inflow-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

create policy "Users can view their own inflow attachments"
    on storage.objects for select to authenticated
    using (
        bucket_id = 'inflow-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

create policy "Users can delete their own inflow attachments"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'inflow-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );
