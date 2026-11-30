-- MONETRA Spendly Module: Accounts, Expense Categories, Transactions, Recurring Expenses & Receipt Storage

-- 1. Accounts (Cash & Bank balances)
create table if not exists public.accounts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    account_type text not null check (account_type in ('cash', 'bank')),
    balance numeric(12, 2) not null default 0,
    updated_at timestamptz not null default now(),
    unique (user_id, account_type)
);

alter table public.accounts enable row level security;
grant select, insert, update, delete on table public.accounts to authenticated;

create policy "Users can view their own accounts"
    on public.accounts for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own accounts"
    on public.accounts for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own accounts"
    on public.accounts for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own accounts"
    on public.accounts for delete to authenticated
    using (auth.uid() = user_id);

-- 2. Expense Categories
create table if not exists public.expense_categories (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null,
    icon text not null default 'tag',
    color text not null default '#176F88',
    is_disabled boolean not null default false,
    is_default boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists expense_categories_user_idx
    on public.expense_categories (user_id);

alter table public.expense_categories enable row level security;
grant select, insert, update, delete on table public.expense_categories to authenticated;

create policy "Users can view their own expense categories"
    on public.expense_categories for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own expense categories"
    on public.expense_categories for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own expense categories"
    on public.expense_categories for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own expense categories"
    on public.expense_categories for delete to authenticated
    using (auth.uid() = user_id);

-- 3. Transactions (shared across Dashboard, Spendly, Calendar)
create table if not exists public.transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    category text not null,
    amount numeric(12, 2) not null check (amount > 0),
    type text not null check (
        type in (
            'expense',
            'income',
            'lending',
            'lending_repayment',
            'borrowing',
            'borrowing_repayment',
            'savings_allocation',
            'savings_withdrawal',
            'transfer'
        )
    ),
    payment_method text not null,
    account_type text check (account_type in ('cash', 'bank')),
    transaction_date date not null,
    due_date date,
    description text,
    receipt_path text,
    person_name text,
    recurring_id uuid,
    created_at timestamptz not null default now()
);

create index if not exists transactions_user_date_idx
    on public.transactions (user_id, transaction_date desc);

alter table public.transactions enable row level security;
grant select, insert, update, delete on table public.transactions to authenticated;

create policy "Users can view their own transactions"
    on public.transactions for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own transactions"
    on public.transactions for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own transactions"
    on public.transactions for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own transactions"
    on public.transactions for delete to authenticated
    using (auth.uid() = user_id);

-- 4. Recurring Expenses
create table if not exists public.recurring_expenses (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    category text not null,
    expected_amount numeric(12, 2) not null check (expected_amount > 0),
    frequency text not null check (frequency in ('weekly', 'monthly', 'yearly')),
    payment_method text not null,
    start_date date not null,
    next_due_date date not null,
    end_date date,
    is_active boolean not null default true,
    reminder_enabled boolean not null default true,
    auto_record boolean not null default false,
    last_recorded_date date,
    created_at timestamptz not null default now()
);

create index if not exists recurring_expenses_user_idx
    on public.recurring_expenses (user_id, next_due_date);

alter table public.recurring_expenses enable row level security;
grant select, insert, update, delete on table public.recurring_expenses to authenticated;

create policy "Users can view their own recurring expenses"
    on public.recurring_expenses for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own recurring expenses"
    on public.recurring_expenses for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own recurring expenses"
    on public.recurring_expenses for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own recurring expenses"
    on public.recurring_expenses for delete to authenticated
    using (auth.uid() = user_id);

-- 5. Private Receipt Storage Bucket & Owner-only Policies
insert into storage.buckets (id, name, public)
values ('spendly-receipts', 'spendly-receipts', false)
on conflict (id) do nothing;

create policy "Users can upload their own receipts"
    on storage.objects for insert to authenticated
    with check (
        bucket_id = 'spendly-receipts'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

create policy "Users can view their own receipts"
    on storage.objects for select to authenticated
    using (
        bucket_id = 'spendly-receipts'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

create policy "Users can delete their own receipts"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'spendly-receipts'
        and (storage.foldername(name))[1] = auth.uid()::text
    );
