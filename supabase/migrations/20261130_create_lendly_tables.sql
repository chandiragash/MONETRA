-- MONETRA Lendly Module: lending_people, lending_records, lending_repayments

-- 1. Lending People
create table if not exists public.lending_people (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null,
    phone text,
    email text,
    notes text,
    created_at timestamptz not null default now()
);

create index if not exists lending_people_user_idx
    on public.lending_people (user_id, name);

alter table public.lending_people enable row level security;
grant select, insert, update, delete on table public.lending_people to authenticated;

create policy "Users can view their own lending people"
    on public.lending_people for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own lending people"
    on public.lending_people for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own lending people"
    on public.lending_people for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own lending people"
    on public.lending_people for delete to authenticated
    using (auth.uid() = user_id);

-- 2. Lending Records
create table if not exists public.lending_records (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    person_id uuid references public.lending_people(id) on delete set null,
    borrower_name text not null,
    amount_lent numeric(12, 2) not null check (amount_lent > 0),
    amount_repaid numeric(12, 2) not null default 0 check (amount_repaid >= 0),
    lending_date date not null,
    expected_return_date date,
    interest_rate numeric(5, 2),
    payment_method text not null,
    account_type text check (account_type in ('cash', 'bank')),
    notes text,
    status text not null default 'active' check (
        status in ('active', 'partially_paid', 'fully_paid', 'overdue', 'cancelled')
    ),
    created_at timestamptz not null default now()
);

create index if not exists lending_records_user_idx
    on public.lending_records (user_id, lending_date desc);

alter table public.lending_records enable row level security;
grant select, insert, update, delete on table public.lending_records to authenticated;

create policy "Users can view their own lending records"
    on public.lending_records for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own lending records"
    on public.lending_records for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own lending records"
    on public.lending_records for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own lending records"
    on public.lending_records for delete to authenticated
    using (auth.uid() = user_id);

-- 3. Lending Repayments
create table if not exists public.lending_repayments (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    lending_id uuid not null references public.lending_records(id) on delete cascade,
    borrower_name text not null,
    amount numeric(12, 2) not null check (amount > 0),
    repayment_date date not null,
    payment_method text not null,
    account_type text check (account_type in ('cash', 'bank')),
    notes text,
    created_at timestamptz not null default now()
);

create index if not exists lending_repayments_user_idx
    on public.lending_repayments (user_id, repayment_date desc);

alter table public.lending_repayments enable row level security;
grant select, insert, update, delete on table public.lending_repayments to authenticated;

create policy "Users can view their own lending repayments"
    on public.lending_repayments for select to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own lending repayments"
    on public.lending_repayments for insert to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own lending repayments"
    on public.lending_repayments for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own lending repayments"
    on public.lending_repayments for delete to authenticated
    using (auth.uid() = user_id);
