-- MONETRA Saveora Module: savings_goals & savings_transactions

-- 1. Savings Goals
create table if not exists public.savings_goals (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    goal_name text not null,
    target_amount numeric(12, 2) not null check (target_amount > 0),
    saved_amount numeric(12, 2) not null default 0 check (saved_amount >= 0),
    target_date date,
    category text not null,
    priority text not null default 'Medium' check (priority in ('High', 'Medium', 'Low')),
    description text,
    icon text default 'piggy-bank',
    status text not null default 'not_started' check (
        status in ('not_started', 'in_progress', 'completed', 'paused', 'cancelled')
    ),
    completed boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists savings_goals_user_idx
    on public.savings_goals (user_id, created_at desc);

alter table public.savings_goals enable row level security;
grant select, insert, update, delete on table public.savings_goals to authenticated;

drop policy if exists "Users can view their own savings goals" on public.savings_goals;
create policy "Users can view their own savings goals"
    on public.savings_goals for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own savings goals" on public.savings_goals;
create policy "Users can insert their own savings goals"
    on public.savings_goals for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own savings goals" on public.savings_goals;
create policy "Users can update their own savings goals"
    on public.savings_goals for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own savings goals" on public.savings_goals;
create policy "Users can delete their own savings goals"
    on public.savings_goals for delete to authenticated
    using (auth.uid() = user_id);

-- 2. Savings Transactions (contributions & withdrawals)
create table if not exists public.savings_transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    goal_id uuid references public.savings_goals(id) on delete set null,
    goal_name text not null,
    transaction_type text not null check (transaction_type in ('contribution', 'withdrawal')),
    amount numeric(12, 2) not null check (amount > 0),
    transaction_date date not null,
    account_id uuid references public.accounts(id) on delete set null,
    account_type text check (account_type in ('cash', 'bank')),
    payment_method text not null,
    notes text,
    created_at timestamptz not null default now()
);

create index if not exists savings_transactions_user_idx
    on public.savings_transactions (user_id, transaction_date desc);

create index if not exists savings_transactions_goal_idx
    on public.savings_transactions (goal_id);

alter table public.savings_transactions enable row level security;
grant select, insert, update, delete on table public.savings_transactions to authenticated;

drop policy if exists "Users can view their own savings transactions" on public.savings_transactions;
create policy "Users can view their own savings transactions"
    on public.savings_transactions for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own savings transactions" on public.savings_transactions;
create policy "Users can insert their own savings transactions"
    on public.savings_transactions for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own savings transactions" on public.savings_transactions;
create policy "Users can update their own savings transactions"
    on public.savings_transactions for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own savings transactions" on public.savings_transactions;
create policy "Users can delete their own savings transactions"
    on public.savings_transactions for delete to authenticated
    using (auth.uid() = user_id);
