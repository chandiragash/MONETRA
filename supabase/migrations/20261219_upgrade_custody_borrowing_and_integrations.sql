-- MONETRA COMPLETE CUSTODY & BORROWING SETUP (ALL-IN-ONE IDEMPOTENT SQL)
-- Safe to run once cleanly whether Custody tables were already created or not.

-- =========================================================
-- 1. CUSTODY PEOPLE
-- =========================================================
create table if not exists public.custody_people (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (length(trim(name)) > 0),
    phone text,
    email text,
    address text,
    notes text,
    is_archived boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists custody_people_user_idx
    on public.custody_people (user_id, is_archived, name);

alter table public.custody_people enable row level security;
grant select, insert, update, delete on table public.custody_people to authenticated;

drop policy if exists "Users can view their own custody people" on public.custody_people;
create policy "Users can view their own custody people"
    on public.custody_people for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody people" on public.custody_people;
create policy "Users can insert their own custody people"
    on public.custody_people for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own custody people" on public.custody_people;
create policy "Users can update their own custody people"
    on public.custody_people for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own custody people" on public.custody_people;
create policy "Users can delete their own custody people"
    on public.custody_people for delete to authenticated
    using (auth.uid() = user_id);

-- =========================================================
-- 2. CUSTODY HOLDINGS
-- =========================================================
create table if not exists public.custody_holdings (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    person_id uuid not null references public.custody_people(id) on delete restrict,
    original_amount numeric(12, 2) not null check (original_amount > 0),
    returned_amount numeric(12, 2) not null default 0 check (returned_amount >= 0),
    cash_held numeric(12, 2) not null default 0 check (cash_held >= 0),
    bank_held numeric(12, 2) not null default 0 check (bank_held >= 0),
    received_date date not null,
    expected_return_date date,
    purpose text,
    status text not null default 'active' check (
        status in ('active', 'partially_returned', 'fully_returned', 'overdue', 'reversed')
    ),
    destination_account_id uuid references public.accounts(id) on delete set null,
    notes text,
    idempotency_key uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (returned_amount <= original_amount),
    check (
        status = 'reversed'
        or round((cash_held + bank_held)::numeric, 2) = round((original_amount - returned_amount)::numeric, 2)
    )
);

create unique index if not exists custody_holdings_user_idem_uidx
    on public.custody_holdings (user_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists custody_holdings_user_date_idx
    on public.custody_holdings (user_id, received_date desc);

create index if not exists custody_holdings_user_person_idx
    on public.custody_holdings (user_id, person_id);

create index if not exists custody_holdings_user_status_idx
    on public.custody_holdings (user_id, status);

alter table public.custody_holdings enable row level security;
grant select, insert, update, delete on table public.custody_holdings to authenticated;

drop policy if exists "Users can view their own custody holdings" on public.custody_holdings;
create policy "Users can view their own custody holdings"
    on public.custody_holdings for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody holdings" on public.custody_holdings;
create policy "Users can insert their own custody holdings"
    on public.custody_holdings for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own custody holdings" on public.custody_holdings;
create policy "Users can update their own custody holdings"
    on public.custody_holdings for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own custody holdings" on public.custody_holdings;
create policy "Users can delete their own custody holdings"
    on public.custody_holdings for delete to authenticated
    using (auth.uid() = user_id);

-- =========================================================
-- 3. CUSTODY TRANSACTIONS
-- =========================================================
create table if not exists public.custody_transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    person_id uuid references public.custody_people(id) on delete restrict,
    holding_id uuid references public.custody_holdings(id) on delete restrict,
    transaction_type text not null check (
        transaction_type in (
            'money_received',
            'money_returned',
            'cash_to_bank',
            'bank_to_cash',
            'adjustment',
            'reversal'
        )
    ),
    amount numeric(12, 2) not null check (amount > 0),
    storage_location text not null check (
        storage_location in ('cash', 'bank', 'cash_to_bank', 'bank_to_cash')
    ),
    account_id uuid references public.accounts(id) on delete set null,
    destination_account_id uuid references public.accounts(id) on delete set null,
    transaction_date date not null,
    notes text,
    allocation_details jsonb,
    reversed_transaction_id uuid references public.custody_transactions(id) on delete restrict,
    is_reversed boolean not null default false,
    idempotency_key uuid not null,
    created_at timestamptz not null default now(),
    unique (user_id, idempotency_key)
);

create index if not exists custody_transactions_user_date_idx
    on public.custody_transactions (user_id, transaction_date desc, created_at desc);

create index if not exists custody_transactions_holding_idx
    on public.custody_transactions (holding_id);

create index if not exists custody_transactions_person_idx
    on public.custody_transactions (person_id);

alter table public.custody_transactions enable row level security;
grant select, insert, update on table public.custody_transactions to authenticated;

drop policy if exists "Users can view their own custody transactions" on public.custody_transactions;
create policy "Users can view their own custody transactions"
    on public.custody_transactions for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody transactions" on public.custody_transactions;
create policy "Users can insert their own custody transactions"
    on public.custody_transactions for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own custody transactions" on public.custody_transactions;
create policy "Users can update their own custody transactions"
    on public.custody_transactions for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);


-- =========================================================
-- 5. ATOMIC RPC: RETURN MONEY
-- =========================================================
create or replace function public.custody_return_money(
    p_person_id uuid,
    p_holding_id uuid,
    p_amount numeric,
    p_return_date date default current_date,
    p_storage_location text default 'cash',
    p_account_id uuid default null,
    p_notes text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_transactions%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_account public.accounts%rowtype;
    v_tx public.custody_transactions%rowtype;
    v_amount numeric(12, 2);
    v_outstanding numeric(12, 2);
    v_location_held numeric(12, 2);
    v_next_returned numeric(12, 2);
    v_next_cash numeric(12, 2);
    v_next_bank numeric(12, 2);
    v_next_status text;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    v_amount := round(coalesce(p_amount, 0)::numeric, 2);
    if v_amount <= 0 then
        raise exception using errcode = '22023', message = 'Return amount must be greater than zero.';
    end if;

    if p_storage_location not in ('cash', 'bank') then
        raise exception using errcode = '22023', message = 'Return location must be cash or bank.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_transactions
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            select *
            into v_holding
            from public.custody_holdings
            where id = v_existing.holding_id
              and user_id = v_user_id
            limit 1;

            return jsonb_build_object(
                'duplicate', true,
                'holding', to_jsonb(v_holding),
                'transaction', to_jsonb(v_existing)
            );
        end if;
    end if;

    select *
    into v_holding
    from public.custody_holdings
    where id = p_holding_id
      and person_id = p_person_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Custody holding record not found.';
    end if;

    if v_holding.status = 'reversed' then
        raise exception using errcode = 'P0001', message = 'Cannot return money on a reversed holding.';
    end if;

    v_outstanding := round((v_holding.original_amount - v_holding.returned_amount)::numeric, 2);
    if v_outstanding <= 0 then
        raise exception using errcode = 'P0001', message = 'This holding is already fully returned.';
    end if;

    if v_amount > v_outstanding then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Return amount (%s) cannot exceed outstanding holding balance (%s).',
                to_char(v_amount, 'FM999999990.00'),
                to_char(v_outstanding, 'FM999999990.00')
            );
    end if;

    v_location_held := case when p_storage_location = 'cash' then v_holding.cash_held else v_holding.bank_held end;
    if v_amount > v_location_held then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Insufficient custody %s held on this holding (%s available). Switch return method or transfer Custody Cash <-> Bank first.',
                p_storage_location,
                to_char(v_location_held, 'FM999999990.00')
            );
    end if;

    v_next_returned := round((v_holding.returned_amount + v_amount)::numeric, 2);
    v_next_cash := case
        when p_storage_location = 'cash' then round((v_holding.cash_held - v_amount)::numeric, 2)
        else v_holding.cash_held
    end;
    v_next_bank := case
        when p_storage_location = 'bank' then round((v_holding.bank_held - v_amount)::numeric, 2)
        else v_holding.bank_held
    end;

    v_next_status := case
        when v_next_returned >= v_holding.original_amount then 'fully_returned'
        else 'partially_returned'
    end;

    update public.custody_holdings
    set
        returned_amount = v_next_returned,
        cash_held = v_next_cash,
        bank_held = v_next_bank,
        status = v_next_status,
        updated_at = now()
    where id = v_holding.id
      and user_id = v_user_id
    returning * into v_holding;

    -- Money Held for Others is completely separate from personal Cash/Bank balances
    insert into public.custody_transactions (
        user_id,
        person_id,
        holding_id,
        transaction_type,
        amount,
        storage_location,
        account_id,
        transaction_date,
        notes,
        idempotency_key
    )
    values (
        v_user_id,
        v_holding.person_id,
        v_holding.id,
        'money_returned',
        v_amount,
        p_storage_location,
        null,
        coalesce(p_return_date, current_date),
        nullif(trim(coalesce(p_notes, '')), ''),
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_tx;

    return jsonb_build_object(
        'duplicate', false,
        'holding', to_jsonb(v_holding),
        'transaction', to_jsonb(v_tx)
    );
end;
$$;

revoke all on function public.custody_return_money(uuid, uuid, numeric, date, text, uuid, text, uuid) from public;
grant execute on function public.custody_return_money(uuid, uuid, numeric, date, text, uuid, text, uuid) to authenticated;

-- =========================================================
-- 6. PRIVATE INTERNAL TRANSFER HELPER + 2 PUBLIC TRANSFER RPCs
-- =========================================================
create or replace function public._custody_execute_location_transfer(
    p_direction text,
    p_amount numeric,
    p_transfer_date date default current_date,
    p_holding_id uuid default null,
    p_target_account_id uuid default null,
    p_notes text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_transactions%rowtype;
    v_amount numeric(12, 2);
    v_from_loc text;
    v_to_loc text;
    v_from_acct public.accounts%rowtype;
    v_to_acct public.accounts%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_allocations jsonb := '[]'::jsonb;
    v_remaining numeric(12, 2);
    v_take numeric(12, 2);
    v_pool_held numeric(12, 2);
    v_tx_person_id uuid := null;
    v_tx_holding_id uuid := null;
    v_tx public.custody_transactions%rowtype;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    v_amount := round(coalesce(p_amount, 0)::numeric, 2);
    if v_amount <= 0 then
        raise exception using errcode = '22023', message = 'Transfer amount must be greater than zero.';
    end if;

    if p_direction not in ('cash_to_bank', 'bank_to_cash') then
        raise exception using errcode = '22023', message = 'Invalid transfer direction.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_transactions
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            return jsonb_build_object(
                'duplicate', true,
                'transaction', to_jsonb(v_existing)
            );
        end if;
    end if;

    v_from_loc := case when p_direction = 'cash_to_bank' then 'cash' else 'bank' end;
    v_to_loc := case when p_direction = 'cash_to_bank' then 'bank' else 'cash' end;

    if p_holding_id is not null then
        select *
        into v_holding
        from public.custody_holdings
        where id = p_holding_id
          and user_id = v_user_id
        for update;

        if not found or v_holding.status in ('fully_returned', 'reversed') then
            raise exception using errcode = 'P0001', message = 'Selected active custody holding was not found.';
        end if;

        if v_from_loc = 'cash' and v_holding.cash_held < v_amount then
            raise exception using errcode = 'P0001', message = 'Selected holding does not have enough Custody Cash for this transfer.';
        end if;
        if v_from_loc = 'bank' and v_holding.bank_held < v_amount then
            raise exception using errcode = 'P0001', message = 'Selected holding does not have enough Custody Bank for this transfer.';
        end if;

        update public.custody_holdings
        set
            cash_held = case
                when p_direction = 'cash_to_bank' then round((cash_held - v_amount)::numeric, 2)
                else round((cash_held + v_amount)::numeric, 2)
            end,
            bank_held = case
                when p_direction = 'cash_to_bank' then round((bank_held + v_amount)::numeric, 2)
                else round((bank_held - v_amount)::numeric, 2)
            end,
            updated_at = now()
        where id = v_holding.id
          and user_id = v_user_id;

        v_tx_person_id := v_holding.person_id;
        v_tx_holding_id := v_holding.id;
        v_allocations := jsonb_build_array(
            jsonb_build_object(
                'holding_id', v_holding.id,
                'person_id', v_holding.person_id,
                'amount', v_amount
            )
        );
    else
        -- Pool-level Custody shift across active holdings deterministically
        perform 1
        from public.custody_holdings
        where user_id = v_user_id
          and status in ('active', 'partially_returned', 'overdue')
          and (
              (p_direction = 'cash_to_bank' and cash_held > 0)
              or (p_direction = 'bank_to_cash' and bank_held > 0)
          )
        order by received_date asc, created_at asc, id asc
        for update;

        select coalesce(
            sum(case when p_direction = 'cash_to_bank' then cash_held else bank_held end),
            0
        )
        into v_pool_held
        from public.custody_holdings
        where user_id = v_user_id
          and status in ('active', 'partially_returned', 'overdue');

        v_pool_held := round(coalesce(v_pool_held, 0)::numeric, 2);
        if v_pool_held < v_amount then
            raise exception using
                errcode = 'P0001',
                message = format(
                    'Insufficient Custody %s held (%s available).',
                    case when v_from_loc = 'cash' then 'Cash' else 'Bank' end,
                    to_char(v_pool_held, 'FM999999990.00')
                );
        end if;

        v_remaining := v_amount;

        for v_holding in
            select *
            from public.custody_holdings
            where user_id = v_user_id
              and status in ('active', 'partially_returned', 'overdue')
              and (
                  (p_direction = 'cash_to_bank' and cash_held > 0)
                  or (p_direction = 'bank_to_cash' and bank_held > 0)
              )
            order by received_date asc, created_at asc, id asc
        loop
            exit when v_remaining <= 0;

            v_take := least(
                v_remaining,
                case when p_direction = 'cash_to_bank' then v_holding.cash_held else v_holding.bank_held end
            );

            update public.custody_holdings
            set
                cash_held = case
                    when p_direction = 'cash_to_bank' then round((cash_held - v_take)::numeric, 2)
                    else round((cash_held + v_take)::numeric, 2)
                end,
                bank_held = case
                    when p_direction = 'cash_to_bank' then round((bank_held + v_take)::numeric, 2)
                    else round((bank_held - v_take)::numeric, 2)
                end,
                updated_at = now()
            where id = v_holding.id
              and user_id = v_user_id;

            v_allocations := v_allocations || jsonb_build_array(
                jsonb_build_object(
                    'holding_id', v_holding.id,
                    'person_id', v_holding.person_id,
                    'amount', v_take
                )
            );

            if jsonb_array_length(v_allocations) = 1 then
                v_tx_person_id := v_holding.person_id;
                v_tx_holding_id := v_holding.id;
            else
                -- Multiple holdings spanned; clear top-level single link so reversal & views inspect allocation_details
                v_tx_person_id := null;
                v_tx_holding_id := null;
            end if;

            v_remaining := round((v_remaining - v_take)::numeric, 2);
        end loop;
    end if;

    -- Custody transfers shift Custody Cash <-> Bank ONLY; personal accounts remain unchanged
    insert into public.custody_transactions (
        user_id,
        person_id,
        holding_id,
        transaction_type,
        amount,
        storage_location,
        account_id,
        destination_account_id,
        transaction_date,
        notes,
        allocation_details,
        idempotency_key
    )
    values (
        v_user_id,
        v_tx_person_id,
        v_tx_holding_id,
        p_direction,
        v_amount,
        p_direction,
        null,
        null,
        coalesce(p_transfer_date, current_date),
        nullif(trim(coalesce(p_notes, '')), ''),
        v_allocations,
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_tx;

    return jsonb_build_object(
        'duplicate', false,
        'transaction', to_jsonb(v_tx)
    );
end;
$$;

revoke all on function public._custody_execute_location_transfer(text, numeric, date, uuid, uuid, text, uuid) from public;
revoke all on function public._custody_execute_location_transfer(text, numeric, date, uuid, uuid, text, uuid) from authenticated;
revoke all on function public._custody_execute_location_transfer(text, numeric, date, uuid, uuid, text, uuid) from anon;

create or replace function public.custody_transfer_cash_to_bank(
    p_amount numeric,
    p_transfer_date date default current_date,
    p_holding_id uuid default null,
    p_bank_account_id uuid default null,
    p_notes text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    return public._custody_execute_location_transfer(
        'cash_to_bank',
        p_amount,
        p_transfer_date,
        p_holding_id,
        p_bank_account_id,
        p_notes,
        p_idempotency_key
    );
end;
$$;

revoke all on function public.custody_transfer_cash_to_bank(numeric, date, uuid, uuid, text, uuid) from public;
grant execute on function public.custody_transfer_cash_to_bank(numeric, date, uuid, uuid, text, uuid) to authenticated;

create or replace function public.custody_transfer_bank_to_cash(
    p_amount numeric,
    p_transfer_date date default current_date,
    p_holding_id uuid default null,
    p_cash_account_id uuid default null,
    p_notes text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    return public._custody_execute_location_transfer(
        'bank_to_cash',
        p_amount,
        p_transfer_date,
        p_holding_id,
        p_cash_account_id,
        p_notes,
        p_idempotency_key
    );
end;
$$;

revoke all on function public.custody_transfer_bank_to_cash(numeric, date, uuid, uuid, text, uuid) from public;
grant execute on function public.custody_transfer_bank_to_cash(numeric, date, uuid, uuid, text, uuid) to authenticated;


-- MONETRA Custody Module Upgrade:
-- Money Held for Others attachments + Money Borrowed (custody_loans, custody_repayments)
-- + Borrowed Money Spending in Spendly + Calendar / Storage / Reversal support

-- =========================================================
-- 1. EXTEND EXISTING CUSTODY TABLES SAFELY
-- =========================================================
alter table public.custody_holdings
    add column if not exists receipt_path text;

-- =========================================================
-- 2. MONEY BORROWED: CUSTODY LOANS
-- =========================================================
create table if not exists public.custody_loans (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    person_id uuid not null references public.custody_people(id) on delete restrict,
    principal_amount numeric(12, 2) not null check (principal_amount > 0),
    repaid_amount numeric(12, 2) not null default 0 check (repaid_amount >= 0),
    amount_spent numeric(12, 2) not null default 0 check (amount_spent >= 0),
    interest_rate numeric(6, 2) check (interest_rate is null or interest_rate >= 0),
    explicit_interest_due numeric(12, 2) not null default 0 check (explicit_interest_due >= 0),
    interest_paid numeric(12, 2) not null default 0 check (interest_paid >= 0),
    borrowed_date date not null,
    expected_repayment_date date,
    storage_location text not null check (storage_location in ('cash', 'bank')),
    account_id uuid references public.accounts(id) on delete set null,
    purpose text,
    notes text,
    attachment_path text,
    status text not null default 'active' check (
        status in ('active', 'partially_repaid', 'fully_repaid', 'overdue', 'reversed')
    ),
    idempotency_key uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (repaid_amount <= principal_amount),
    check (interest_paid <= explicit_interest_due)
);

create unique index if not exists custody_loans_user_idem_uidx
    on public.custody_loans (user_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists custody_loans_user_date_idx
    on public.custody_loans (user_id, borrowed_date desc);

create index if not exists custody_loans_user_person_idx
    on public.custody_loans (user_id, person_id);

create index if not exists custody_loans_user_status_idx
    on public.custody_loans (user_id, status);

alter table public.custody_loans enable row level security;
grant select, insert, update, delete on table public.custody_loans to authenticated;

drop policy if exists "Users can view their own custody loans" on public.custody_loans;
create policy "Users can view their own custody loans"
    on public.custody_loans for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody loans" on public.custody_loans;
create policy "Users can insert their own custody loans"
    on public.custody_loans for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own custody loans" on public.custody_loans;
create policy "Users can update their own custody loans"
    on public.custody_loans for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own custody loans" on public.custody_loans;
create policy "Users can delete their own custody loans"
    on public.custody_loans for delete to authenticated
    using (auth.uid() = user_id);

-- =========================================================
-- 3. LOAN REPAYMENTS LEDGER
-- =========================================================
create table if not exists public.custody_repayments (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    loan_id uuid not null references public.custody_loans(id) on delete restrict,
    person_id uuid not null references public.custody_people(id) on delete restrict,
    principal_paid numeric(12, 2) not null default 0 check (principal_paid >= 0),
    interest_paid numeric(12, 2) not null default 0 check (interest_paid >= 0),
    repayment_date date not null,
    payment_method text not null check (payment_method in ('cash', 'bank')),
    account_id uuid references public.accounts(id) on delete set null,
    linked_interest_tx_id uuid references public.transactions(id) on delete set null,
    notes text,
    is_reversed boolean not null default false,
    idempotency_key uuid not null,
    created_at timestamptz not null default now(),
    check ((principal_paid + interest_paid) > 0),
    unique (user_id, idempotency_key)
);

create index if not exists custody_repayments_user_date_idx
    on public.custody_repayments (user_id, repayment_date desc);

create index if not exists custody_repayments_loan_idx
    on public.custody_repayments (loan_id);

alter table public.custody_repayments enable row level security;
grant select, insert, update on table public.custody_repayments to authenticated;

drop policy if exists "Users can view their own custody repayments" on public.custody_repayments;
create policy "Users can view their own custody repayments"
    on public.custody_repayments for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody repayments" on public.custody_repayments;
create policy "Users can insert their own custody repayments"
    on public.custody_repayments for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own custody repayments" on public.custody_repayments;
create policy "Users can update their own custody repayments"
    on public.custody_repayments for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- =========================================================
-- 4. EXTEND CUSTODY TRANSACTIONS FOR BORROWING & REPAYMENTS
-- =========================================================
alter table public.custody_transactions
    add column if not exists loan_id uuid references public.custody_loans(id) on delete restrict,
    add column if not exists repayment_id uuid references public.custody_repayments(id) on delete restrict;

do $$
declare
    v_constraint_rec record;
begin
    for v_constraint_rec in
        select conname
        from pg_constraint
        where conrelid = 'public.custody_transactions'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) ilike '%transaction_type%'
    loop
        execute format('alter table public.custody_transactions drop constraint %I', v_constraint_rec.conname);
    end loop;
end $$;

alter table public.custody_transactions
    add constraint custody_transactions_type_check check (
        transaction_type in (
            'money_received',
            'money_returned',
            'money_borrowed',
            'borrowed_spending',
            'loan_repayment',
            'interest_payment',
            'cash_to_bank',
            'bank_to_cash',
            'adjustment',
            'reversal'
        )
    );

create index if not exists custody_transactions_loan_idx
    on public.custody_transactions (loan_id)
    where loan_id is not null;

-- =========================================================
-- 5. EXTEND PUBLIC.TRANSACTIONS FOR SPENDLY BORROWED FUNDING
-- =========================================================
alter table public.transactions
    add column if not exists available_deducted numeric(12, 2),
    add column if not exists savings_deducted numeric(12, 2) not null default 0,
    add column if not exists deduction_breakdown jsonb,
    add column if not exists client_request_id uuid,
    add column if not exists funding_source text not null default 'personal',
    add column if not exists custody_loan_id uuid references public.custody_loans(id) on delete set null;

create unique index if not exists transactions_user_client_req_uidx
    on public.transactions (user_id, client_request_id)
    where client_request_id is not null;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.transactions'::regclass
          and conname = 'transactions_funding_source_check'
    ) then
        alter table public.transactions
            add constraint transactions_funding_source_check
            check (funding_source in ('personal', 'borrowed'));
    end if;
end $$;

create index if not exists transactions_custody_loan_idx
    on public.transactions (custody_loan_id)
    where custody_loan_id is not null;

-- =========================================================
-- 6. PRIVATE CUSTODY ATTACHMENTS BUCKET + OWNER RLS POLICIES
-- =========================================================
insert into storage.buckets (id, name, public)
values ('custody-attachments', 'custody-attachments', false)
on conflict (id) do nothing;

drop policy if exists "Users can upload their own custody attachments" on storage.objects;
create policy "Users can upload their own custody attachments"
    on storage.objects for insert to authenticated
    with check (
        bucket_id = 'custody-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can view their own custody attachments" on storage.objects;
create policy "Users can view their own custody attachments"
    on storage.objects for select to authenticated
    using (
        bucket_id = 'custody-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can delete their own custody attachments" on storage.objects;
create policy "Users can delete their own custody attachments"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'custody-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

-- =========================================================
-- 7. UPDATE CUSTODY RECEIVE RPC TO ACCEPT RECEIPT ATTACHMENT
-- =========================================================
drop function if exists public.custody_receive_money(uuid, numeric, date, text, uuid, text, date, text, uuid);

create or replace function public.custody_receive_money(
    p_person_id uuid,
    p_amount numeric,
    p_received_date date default current_date,
    p_storage_location text default 'cash',
    p_account_id uuid default null,
    p_purpose text default null,
    p_expected_return_date date default null,
    p_notes text default null,
    p_receipt_path text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_transactions%rowtype;
    v_existing_holding public.custody_holdings%rowtype;
    v_person public.custody_people%rowtype;
    v_account public.accounts%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_tx public.custody_transactions%rowtype;
    v_amount numeric(12, 2);
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    v_amount := round(coalesce(p_amount, 0)::numeric, 2);
    if v_amount <= 0 then
        raise exception using errcode = '22023', message = 'Amount must be greater than zero.';
    end if;

    if p_storage_location not in ('cash', 'bank') then
        raise exception using errcode = '22023', message = 'Storage location must be cash or bank.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_transactions
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            select *
            into v_existing_holding
            from public.custody_holdings
            where id = v_existing.holding_id
              and user_id = v_user_id
            limit 1;

            return jsonb_build_object(
                'duplicate', true,
                'holding', to_jsonb(v_existing_holding),
                'transaction', to_jsonb(v_existing)
            );
        end if;
    end if;

    select *
    into v_person
    from public.custody_people
    where id = p_person_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Custody person record not found.';
    end if;

    if v_person.is_archived then
        raise exception using errcode = 'P0001', message = 'Cannot receive money for an archived person. Restore the person first.';
    end if;

    -- Money Held for Others is completely separate from personal Cash/Bank balances
    insert into public.custody_holdings (
        user_id,
        person_id,
        original_amount,
        returned_amount,
        cash_held,
        bank_held,
        received_date,
        expected_return_date,
        purpose,
        status,
        destination_account_id,
        notes,
        receipt_path,
        idempotency_key
    )
    values (
        v_user_id,
        v_person.id,
        v_amount,
        0,
        case when p_storage_location = 'cash' then v_amount else 0 end,
        case when p_storage_location = 'bank' then v_amount else 0 end,
        coalesce(p_received_date, current_date),
        p_expected_return_date,
        nullif(trim(coalesce(p_purpose, '')), ''),
        'active',
        null,
        nullif(trim(coalesce(p_notes, '')), ''),
        nullif(trim(coalesce(p_receipt_path, '')), ''),
        p_idempotency_key
    )
    returning * into v_holding;

    insert into public.custody_transactions (
        user_id,
        person_id,
        holding_id,
        transaction_type,
        amount,
        storage_location,
        account_id,
        transaction_date,
        notes,
        idempotency_key
    )
    values (
        v_user_id,
        v_person.id,
        v_holding.id,
        'money_received',
        v_amount,
        p_storage_location,
        null,
        coalesce(p_received_date, current_date),
        coalesce(
            nullif(trim(coalesce(p_notes, '')), ''),
            nullif(trim(coalesce(p_purpose, '')), '')
        ),
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_tx;

    return jsonb_build_object(
        'duplicate', false,
        'holding', to_jsonb(v_holding),
        'transaction', to_jsonb(v_tx)
    );
end;
$$;

revoke all on function public.custody_receive_money(uuid, numeric, date, text, uuid, text, date, text, text, uuid) from public;
grant execute on function public.custody_receive_money(uuid, numeric, date, text, uuid, text, date, text, text, uuid) to authenticated;

-- =========================================================
-- 8. ATOMIC RPC: BORROW MONEY FROM OTHERS
-- =========================================================
create or replace function public.custody_borrow_money(
    p_person_id uuid,
    p_amount numeric,
    p_borrowed_date date default current_date,
    p_storage_location text default 'bank',
    p_account_id uuid default null,
    p_interest_rate numeric default null,
    p_explicit_interest_due numeric default 0,
    p_expected_repayment_date date default null,
    p_purpose text default null,
    p_notes text default null,
    p_attachment_path text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_transactions%rowtype;
    v_existing_loan public.custody_loans%rowtype;
    v_person public.custody_people%rowtype;
    v_account public.accounts%rowtype;
    v_loan public.custody_loans%rowtype;
    v_tx public.custody_transactions%rowtype;
    v_amount numeric(12, 2);
    v_interest_due numeric(12, 2);
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    v_amount := round(coalesce(p_amount, 0)::numeric, 2);
    if v_amount <= 0 then
        raise exception using errcode = '22023', message = 'Borrowed amount must be greater than zero.';
    end if;

    v_interest_due := round(greatest(0, coalesce(p_explicit_interest_due, 0))::numeric, 2);

    if p_storage_location not in ('cash', 'bank') then
        raise exception using errcode = '22023', message = 'Destination must be cash or bank.';
    end if;

    if p_interest_rate is not null and p_interest_rate < 0 then
        raise exception using errcode = '22023', message = 'Interest rate cannot be negative.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_transactions
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            select *
            into v_existing_loan
            from public.custody_loans
            where id = v_existing.loan_id
              and user_id = v_user_id
            limit 1;

            return jsonb_build_object(
                'duplicate', true,
                'loan', to_jsonb(v_existing_loan),
                'transaction', to_jsonb(v_existing)
            );
        end if;
    end if;

    select *
    into v_person
    from public.custody_people
    where id = p_person_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Lender / person record not found.';
    end if;

    if v_person.is_archived then
        raise exception using errcode = 'P0001', message = 'Cannot borrow money from an archived person. Restore the person first.';
    end if;

    insert into public.accounts (user_id, account_type, balance)
    values
        (v_user_id, 'cash', 0),
        (v_user_id, 'bank', 0)
    on conflict (user_id, account_type) do nothing;

    if p_account_id is not null then
        select *
        into v_account
        from public.accounts
        where id = p_account_id
          and user_id = v_user_id
          and account_type = p_storage_location
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Selected account does not match user ownership or location.';
        end if;
    else
        select *
        into v_account
        from public.accounts
        where user_id = v_user_id
          and account_type = p_storage_location
        limit 1
        for update;
    end if;

    -- Increase physical Cash/Bank balance (never classified as earned income)
    update public.accounts
    set balance = round((balance + v_amount)::numeric, 2),
        updated_at = now()
    where id = v_account.id
      and user_id = v_user_id;

    insert into public.custody_loans (
        user_id,
        person_id,
        principal_amount,
        repaid_amount,
        amount_spent,
        interest_rate,
        explicit_interest_due,
        interest_paid,
        borrowed_date,
        expected_repayment_date,
        storage_location,
        account_id,
        purpose,
        notes,
        attachment_path,
        status,
        idempotency_key
    )
    values (
        v_user_id,
        v_person.id,
        v_amount,
        0,
        0,
        p_interest_rate,
        v_interest_due,
        0,
        coalesce(p_borrowed_date, current_date),
        p_expected_repayment_date,
        p_storage_location,
        v_account.id,
        nullif(trim(coalesce(p_purpose, '')), ''),
        nullif(trim(coalesce(p_notes, '')), ''),
        nullif(trim(coalesce(p_attachment_path, '')), ''),
        'active',
        p_idempotency_key
    )
    returning * into v_loan;

    insert into public.custody_transactions (
        user_id,
        person_id,
        loan_id,
        transaction_type,
        amount,
        storage_location,
        account_id,
        transaction_date,
        notes,
        idempotency_key
    )
    values (
        v_user_id,
        v_person.id,
        v_loan.id,
        'money_borrowed',
        v_amount,
        p_storage_location,
        v_account.id,
        coalesce(p_borrowed_date, current_date),
        coalesce(
            nullif(trim(coalesce(p_notes, '')), ''),
            nullif(trim(coalesce(p_purpose, '')), '')
        ),
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_tx;

    return jsonb_build_object(
        'duplicate', false,
        'loan', to_jsonb(v_loan),
        'transaction', to_jsonb(v_tx)
    );
end;
$$;

revoke all on function public.custody_borrow_money(uuid, numeric, date, text, uuid, numeric, numeric, date, text, text, text, uuid) from public;
grant execute on function public.custody_borrow_money(uuid, numeric, date, text, uuid, numeric, numeric, date, text, text, text, uuid) to authenticated;

-- =========================================================
-- 9. ATOMIC RPC: LOAN REPAYMENT (PRINCIPAL + EXPLICIT INTEREST)
-- =========================================================
create or replace function public.custody_repay_loan(
    p_person_id uuid,
    p_loan_id uuid,
    p_principal_paid numeric,
    p_interest_paid numeric default 0,
    p_add_explicit_interest numeric default 0,
    p_repayment_date date default current_date,
    p_payment_method text default 'bank',
    p_account_id uuid default null,
    p_notes text default null,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_repayments%rowtype;
    v_loan public.custody_loans%rowtype;
    v_person public.custody_people%rowtype;
    v_account public.accounts%rowtype;
    v_principal numeric(12, 2);
    v_interest numeric(12, 2);
    v_add_interest numeric(12, 2);
    v_total_outflow numeric(12, 2);
    v_outstanding_principal numeric(12, 2);
    v_new_explicit_interest_due numeric(12, 2);
    v_remaining_interest_due numeric(12, 2);
    v_next_repaid numeric(12, 2);
    v_next_interest_paid numeric(12, 2);
    v_next_status text;
    v_interest_tx_id uuid := null;
    v_repayment public.custody_repayments%rowtype;
    v_tx public.custody_transactions%rowtype;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    v_principal := round(greatest(0, coalesce(p_principal_paid, 0))::numeric, 2);
    v_interest := round(greatest(0, coalesce(p_interest_paid, 0))::numeric, 2);
    v_add_interest := round(greatest(0, coalesce(p_add_explicit_interest, 0))::numeric, 2);
    v_total_outflow := round((v_principal + v_interest)::numeric, 2);

    if v_total_outflow <= 0 then
        raise exception using errcode = '22023', message = 'Repayment amount must be greater than zero.';
    end if;

    if p_payment_method not in ('cash', 'bank') then
        raise exception using errcode = '22023', message = 'Payment method must be cash or bank.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_repayments
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            select *
            into v_loan
            from public.custody_loans
            where id = v_existing.loan_id
              and user_id = v_user_id
            limit 1;

            return jsonb_build_object(
                'duplicate', true,
                'loan', to_jsonb(v_loan),
                'repayment', to_jsonb(v_existing)
            );
        end if;
    end if;

    select *
    into v_loan
    from public.custody_loans
    where id = p_loan_id
      and person_id = p_person_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Loan record not found.';
    end if;

    if v_loan.status = 'reversed' then
        raise exception using errcode = 'P0001', message = 'Cannot repay a reversed loan.';
    end if;

    select * into v_person
    from public.custody_people
    where id = v_loan.person_id and user_id = v_user_id;

    v_outstanding_principal := round((v_loan.principal_amount - v_loan.repaid_amount)::numeric, 2);
    v_new_explicit_interest_due := round((v_loan.explicit_interest_due + v_add_interest)::numeric, 2);
    v_remaining_interest_due := round((v_new_explicit_interest_due - v_loan.interest_paid)::numeric, 2);

    if v_principal > v_outstanding_principal then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Principal repayment (%s) cannot exceed outstanding loan principal (%s).',
                to_char(v_principal, 'FM999999990.00'),
                to_char(v_outstanding_principal, 'FM999999990.00')
            );
    end if;

    if v_interest > v_remaining_interest_due then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Interest payment (%s) exceeds explicitly recorded payable interest (%s).',
                to_char(v_interest, 'FM999999990.00'),
                to_char(v_remaining_interest_due, 'FM999999990.00')
            );
    end if;

    if p_account_id is not null then
        select *
        into v_account
        from public.accounts
        where id = p_account_id
          and user_id = v_user_id
          and account_type = p_payment_method
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Selected account does not match user ownership or payment method.';
        end if;
    else
        select *
        into v_account
        from public.accounts
        where user_id = v_user_id
          and account_type = p_payment_method
        limit 1
        for update;
    end if;

    if not found or round(coalesce(v_account.balance, 0)::numeric, 2) < v_total_outflow then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Insufficient %s balance (%s available) for total repayment of %s.',
                case when p_payment_method = 'cash' then 'Cash' else 'Bank' end,
                to_char(coalesce(v_account.balance, 0), 'FM999999990.00'),
                to_char(v_total_outflow, 'FM999999990.00')
            );
    end if;

    -- Deduct total Cash/Bank outflow once
    update public.accounts
    set balance = round((balance - v_total_outflow)::numeric, 2),
        updated_at = now()
    where id = v_account.id
      and user_id = v_user_id;

    v_next_repaid := round((v_loan.repaid_amount + v_principal)::numeric, 2);
    v_next_interest_paid := round((v_loan.interest_paid + v_interest)::numeric, 2);
    v_next_status := case
        when v_next_repaid >= v_loan.principal_amount then 'fully_repaid'
        when v_next_repaid > 0 or v_next_interest_paid > 0 then 'partially_repaid'
        else 'active'
    end;

    update public.custody_loans
    set
        repaid_amount = v_next_repaid,
        explicit_interest_due = v_new_explicit_interest_due,
        interest_paid = v_next_interest_paid,
        status = v_next_status,
        updated_at = now()
    where id = v_loan.id
      and user_id = v_user_id
    returning * into v_loan;

    -- If interest was paid, record ONE clear Interest Payment expense in transactions (without double deducting accounts)
    if v_interest > 0 then
        insert into public.transactions (
            user_id,
            title,
            category,
            amount,
            type,
            payment_method,
            account_type,
            transaction_date,
            person_name,
            description,
            funding_source,
            custody_loan_id
        )
        values (
            v_user_id,
            'Loan Interest: ' || coalesce(v_person.name, 'Lender'),
            'Interest Payment',
            v_interest,
            'expense',
            case when p_payment_method = 'bank' then 'bank_transfer' else 'cash' end,
            p_payment_method,
            coalesce(p_repayment_date, current_date),
            v_person.name,
            coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Interest paid on borrowed loan'),
            'personal',
            v_loan.id
        )
        returning id into v_interest_tx_id;
    end if;

    insert into public.custody_repayments (
        user_id,
        loan_id,
        person_id,
        principal_paid,
        interest_paid,
        repayment_date,
        payment_method,
        account_id,
        linked_interest_tx_id,
        notes,
        idempotency_key
    )
    values (
        v_user_id,
        v_loan.id,
        v_loan.person_id,
        v_principal,
        v_interest,
        coalesce(p_repayment_date, current_date),
        p_payment_method,
        v_account.id,
        v_interest_tx_id,
        nullif(trim(coalesce(p_notes, '')), ''),
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_repayment;

    if v_principal > 0 then
        insert into public.custody_transactions (
            user_id,
            person_id,
            loan_id,
            repayment_id,
            transaction_type,
            amount,
            storage_location,
            account_id,
            transaction_date,
            notes,
            idempotency_key
        )
        values (
            v_user_id,
            v_loan.person_id,
            v_loan.id,
            v_repayment.id,
            'loan_repayment',
            v_principal,
            p_payment_method,
            v_account.id,
            coalesce(p_repayment_date, current_date),
            nullif(trim(coalesce(p_notes, '')), ''),
            coalesce(p_idempotency_key, gen_random_uuid())
        )
        returning * into v_tx;
    end if;

    if v_interest > 0 then
        insert into public.custody_transactions (
            user_id,
            person_id,
            loan_id,
            repayment_id,
            transaction_type,
            amount,
            storage_location,
            account_id,
            transaction_date,
            notes,
            idempotency_key
        )
        values (
            v_user_id,
            v_loan.person_id,
            v_loan.id,
            v_repayment.id,
            'interest_payment',
            v_interest,
            p_payment_method,
            v_account.id,
            coalesce(p_repayment_date, current_date),
            coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Interest payment'),
            gen_random_uuid()
        );
    end if;

    return jsonb_build_object(
        'duplicate', false,
        'loan', to_jsonb(v_loan),
        'repayment', to_jsonb(v_repayment),
        'transaction', to_jsonb(v_tx)
    );
end;
$$;

revoke all on function public.custody_repay_loan(uuid, uuid, numeric, numeric, numeric, date, text, uuid, text, uuid) from public;
grant execute on function public.custody_repay_loan(uuid, uuid, numeric, numeric, numeric, date, text, uuid, text, uuid) to authenticated;

-- =========================================================
-- 10. UPDATE SPENDLY EXPENSE RPCs FOR BORROWED FUNDING SOURCE
-- =========================================================
drop function if exists public.create_expense_with_savings_fallback(text, text, numeric, text, text, date, text, text, uuid, uuid);

create or replace function public.create_expense_with_savings_fallback(
    p_title text,
    p_category text,
    p_amount numeric,
    p_payment_method text,
    p_account_type text,
    p_transaction_date date,
    p_description text default null,
    p_receipt_path text default null,
    p_recurring_id uuid default null,
    p_client_request_id uuid default null,
    p_funding_source text default 'personal',
    p_custody_loan_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.transactions%rowtype;
    v_funding text := coalesce(nullif(trim(p_funding_source), ''), 'personal');
    v_loan public.custody_loans%rowtype;
    v_unspent_loan numeric(12, 2) := 0;
    v_bank_bal numeric(12, 2) := 0;
    v_cash_bal numeric(12, 2) := 0;
    v_total_money numeric(12, 2) := 0;
    v_total_savings numeric(12, 2) := 0;
    v_total_held numeric(12, 2) := 0;
    v_available_to_spend numeric(12, 2) := 0;
    v_combined_balance numeric(12, 2) := 0;
    v_available_deducted numeric(12, 2) := 0;
    v_savings_deducted numeric(12, 2) := 0;
    v_remaining_available numeric(12, 2) := 0;
    v_remaining_savings numeric(12, 2) := 0;
    v_primary_bal numeric(12, 2) := 0;
    v_primary_deduct numeric(12, 2) := 0;
    v_secondary_deduct numeric(12, 2) := 0;
    v_bank_deduct numeric(12, 2) := 0;
    v_cash_deduct numeric(12, 2) := 0;
    v_bank_after numeric(12, 2) := 0;
    v_cash_after numeric(12, 2) := 0;
    v_remaining_sav numeric(12, 2) := 0;
    v_take numeric(12, 2) := 0;
    v_next_goal_saved numeric(12, 2) := 0;
    v_goal_completed boolean := false;
    v_goal_status text;
    v_goals_breakdown jsonb := '[]'::jsonb;
    v_breakdown jsonb;
    v_inserted public.transactions%rowtype;
    v_goal record;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    if p_title is null or trim(p_title) = '' then
        raise exception using errcode = '22023', message = 'Expense title is required.';
    end if;

    if p_amount is null or p_amount <= 0 then
        raise exception using errcode = '22023', message = 'Expense amount must be greater than zero.';
    end if;

    if p_account_type is not null and p_account_type not in ('cash', 'bank') then
        raise exception using errcode = '22023', message = 'Invalid account type.';
    end if;

    if v_funding not in ('personal', 'borrowed') then
        raise exception using errcode = '22023', message = 'Invalid funding source.';
    end if;

    if p_client_request_id is not null then
        select *
        into v_existing
        from public.transactions
        where user_id = v_user_id
          and client_request_id = p_client_request_id
        limit 1;

        if found then
            return jsonb_build_object(
                'duplicate', true,
                'expense', to_jsonb(v_existing),
                'available_deducted', coalesce(v_existing.available_deducted, 0),
                'savings_deducted', coalesce(v_existing.savings_deducted, 0),
                'breakdown', coalesce(v_existing.deduction_breakdown, '{}'::jsonb)
            );
        end if;
    end if;

    -- BORROWED FUNDS SPENDING PATH
    if v_funding = 'borrowed' then
        if p_custody_loan_id is null then
            raise exception using errcode = '22023', message = 'Please select the borrowed loan record for this expense.';
        end if;

        select *
        into v_loan
        from public.custody_loans
        where id = p_custody_loan_id
          and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Selected borrowed loan record was not found.';
        end if;

        v_unspent_loan := round((v_loan.principal_amount - v_loan.amount_spent)::numeric, 2);
        if p_amount > v_unspent_loan then
            raise exception using
                errcode = 'P0001',
                message = format(
                    'Expense (%s) exceeds unspent borrowed funds on this loan (%s remaining).',
                    to_char(p_amount, 'FM999999990.00'),
                    to_char(v_unspent_loan, 'FM999999990.00')
                );
        end if;

        if p_account_type in ('cash', 'bank') then
            perform 1
            from public.accounts
            where user_id = v_user_id
              and account_type = p_account_type
            for update;

            select coalesce(balance, 0)
            into v_primary_bal
            from public.accounts
            where user_id = v_user_id
              and account_type = p_account_type;

            if v_primary_bal < p_amount then
                raise exception using
                    errcode = 'P0001',
                    message = format(
                        'Insufficient %s balance (%s available) for borrowed expense of %s.',
                        case when p_account_type = 'cash' then 'Cash' else 'Bank' end,
                        to_char(v_primary_bal, 'FM999999990.00'),
                        to_char(p_amount, 'FM999999990.00')
                    );
            end if;

            update public.accounts
            set balance = round((balance - p_amount)::numeric, 2),
                updated_at = now()
            where user_id = v_user_id
              and account_type = p_account_type;
        end if;

        -- Track how much borrowed money was spent WITHOUT reducing loan liability
        update public.custody_loans
        set amount_spent = round((amount_spent + p_amount)::numeric, 2),
            updated_at = now()
        where id = v_loan.id
          and user_id = v_user_id;

        v_available_deducted := case when p_account_type in ('cash', 'bank') then round(p_amount::numeric, 2) else 0 end;
        v_savings_deducted := 0;
        v_breakdown := jsonb_build_object(
            'mode', 'borrowed_funds',
            'custody_loan_id', v_loan.id,
            'available_deducted', v_available_deducted,
            'savings_deducted', 0,
            'account_deductions', jsonb_build_object(
                'bank', case when p_account_type = 'bank' then round(p_amount::numeric, 2) else 0 end,
                'cash', case when p_account_type = 'cash' then round(p_amount::numeric, 2) else 0 end
            ),
            'goals', '[]'::jsonb
        );

        insert into public.transactions (
            user_id,
            title,
            category,
            amount,
            type,
            payment_method,
            account_type,
            transaction_date,
            description,
            receipt_path,
            recurring_id,
            available_deducted,
            savings_deducted,
            deduction_breakdown,
            client_request_id,
            funding_source,
            custody_loan_id
        )
        values (
            v_user_id,
            trim(p_title),
            p_category,
            round(p_amount::numeric, 2),
            'expense',
            p_payment_method,
            p_account_type,
            p_transaction_date,
            nullif(trim(coalesce(p_description, '')), ''),
            p_receipt_path,
            p_recurring_id,
            v_available_deducted,
            0,
            v_breakdown,
            p_client_request_id,
            'borrowed',
            v_loan.id
        )
        returning * into v_inserted;

        return jsonb_build_object(
            'duplicate', false,
            'expense', to_jsonb(v_inserted),
            'available_deducted', v_available_deducted,
            'savings_deducted', 0,
            'remaining_available', 0,
            'remaining_savings', 0,
            'breakdown', v_breakdown
        );
    end if;

    -- PERSONAL FUNDS PATH (Priority 1 Available -> Priority 2 Savings Fallback)
    if p_account_type in ('cash', 'bank') then
        insert into public.accounts (user_id, account_type, balance)
        values
            (v_user_id, 'bank', 0),
            (v_user_id, 'cash', 0)
        on conflict (user_id, account_type) do nothing;

        perform 1
        from public.accounts
        where user_id = v_user_id
          and account_type in ('bank', 'cash')
        order by account_type
        for update;

        select
            coalesce(max(case when account_type = 'bank' then balance end), 0),
            coalesce(max(case when account_type = 'cash' then balance end), 0)
        into v_bank_bal, v_cash_bal
        from public.accounts
        where user_id = v_user_id
          and account_type in ('bank', 'cash');

        v_total_money := round((v_bank_bal + v_cash_bal)::numeric, 2);

        perform 1
        from public.savings_goals
        where user_id = v_user_id
          and status <> 'cancelled'
          and saved_amount > 0
        order by created_at asc, id asc
        for update;

        select coalesce(sum(saved_amount), 0)
        into v_total_savings
        from public.savings_goals
        where user_id = v_user_id
          and status <> 'cancelled'
          and saved_amount > 0;

        v_total_savings := round(v_total_savings::numeric, 2);

        -- Money Held for Others is outside personal Cash/Bank balances; borrowed funds inside Cash/Bank remain spendable
        v_available_to_spend := greatest(0, round((v_total_money - v_total_savings)::numeric, 2));
        v_combined_balance := round((v_available_to_spend + v_total_savings)::numeric, 2);

        if p_amount > v_combined_balance or p_amount > v_total_money then
            raise exception using
                errcode = 'P0001',
                message = format(
                    'Insufficient combined balance. Expense is %s, Available to Spend is %s, and Savings is %s (Combined: %s).',
                    to_char(p_amount, 'FM999999990.00'),
                    to_char(v_available_to_spend, 'FM999999990.00'),
                    to_char(v_total_savings, 'FM999999990.00'),
                    to_char(least(v_combined_balance, v_total_money), 'FM999999990.00')
                );
        end if;

        v_available_deducted := least(p_amount, v_available_to_spend);
        v_savings_deducted := round((p_amount - v_available_deducted)::numeric, 2);
        v_remaining_available := round((v_available_to_spend - v_available_deducted)::numeric, 2);
        v_remaining_savings := round((v_total_savings - v_savings_deducted)::numeric, 2);

        v_primary_bal := case when p_account_type = 'bank' then v_bank_bal else v_cash_bal end;
        v_primary_deduct := least(p_amount, greatest(0, v_primary_bal));
        v_secondary_deduct := round((p_amount - v_primary_deduct)::numeric, 2);

        if p_account_type = 'bank' then
            v_bank_deduct := v_primary_deduct;
            v_cash_deduct := v_secondary_deduct;
        else
            v_cash_deduct := v_primary_deduct;
            v_bank_deduct := v_secondary_deduct;
        end if;

        v_bank_after := round((v_bank_bal - v_bank_deduct)::numeric, 2);
        v_cash_after := round((v_cash_bal - v_cash_deduct)::numeric, 2);

        if v_bank_after < 0 or v_cash_after < 0 then
            raise exception using errcode = 'P0001', message = 'Account balances cannot become negative.';
        end if;

        if v_bank_deduct > 0 then
            update public.accounts
            set balance = v_bank_after, updated_at = now()
            where user_id = v_user_id and account_type = 'bank';
        end if;

        if v_cash_deduct > 0 then
            update public.accounts
            set balance = v_cash_after, updated_at = now()
            where user_id = v_user_id and account_type = 'cash';
        end if;

        if v_savings_deducted > 0 then
            v_remaining_sav := v_savings_deducted;

            for v_goal in
                select id, goal_name, target_amount, saved_amount
                from public.savings_goals
                where user_id = v_user_id
                  and status <> 'cancelled'
                  and saved_amount > 0
                order by
                    case priority
                        when 'Low' then 1
                        when 'Medium' then 2
                        else 3
                    end asc,
                    created_at asc,
                    id asc
            loop
                exit when v_remaining_sav <= 0;

                v_take := least(v_goal.saved_amount, v_remaining_sav);
                v_next_goal_saved := round((v_goal.saved_amount - v_take)::numeric, 2);
                v_goal_completed := v_next_goal_saved >= v_goal.target_amount;
                v_goal_status := case
                    when v_goal_completed then 'completed'
                    when v_next_goal_saved > 0 then 'in_progress'
                    else 'not_started'
                end;

                update public.savings_goals
                set
                    saved_amount = v_next_goal_saved,
                    completed = v_goal_completed,
                    status = v_goal_status,
                    updated_at = now()
                where id = v_goal.id
                  and user_id = v_user_id;

                insert into public.savings_transactions (
                    user_id,
                    goal_id,
                    goal_name,
                    transaction_type,
                    amount,
                    transaction_date,
                    account_type,
                    payment_method,
                    notes
                )
                values (
                    v_user_id,
                    v_goal.id,
                    v_goal.goal_name,
                    'withdrawal',
                    v_take,
                    p_transaction_date,
                    p_account_type,
                    p_payment_method,
                    'Automatic savings fallback for expense: ' || trim(p_title)
                );

                v_goals_breakdown := v_goals_breakdown || jsonb_build_array(
                    jsonb_build_object(
                        'goal_id', v_goal.id,
                        'goal_name', v_goal.goal_name,
                        'previous_saved', v_goal.saved_amount,
                        'deducted', v_take,
                        'remaining_saved', v_next_goal_saved
                    )
                );

                v_remaining_sav := round((v_remaining_sav - v_take)::numeric, 2);
            end loop;

            if v_remaining_sav > 0 then
                raise exception using errcode = 'P0001', message = 'Insufficient savings balance to cover expense shortfall.';
            end if;
        end if;

        v_breakdown := jsonb_build_object(
            'mode', 'personal_funds',
            'available_before', v_available_to_spend,
            'savings_before', v_total_savings,
            'available_deducted', v_available_deducted,
            'savings_deducted', v_savings_deducted,
            'remaining_available', v_remaining_available,
            'remaining_savings', v_remaining_savings,
            'account_deductions', jsonb_build_object(
                'bank', v_bank_deduct,
                'cash', v_cash_deduct
            ),
            'goals', v_goals_breakdown
        );
    else
        v_available_deducted := 0;
        v_savings_deducted := 0;
        v_breakdown := jsonb_build_object(
            'mode', 'no_account_deduction',
            'available_deducted', 0,
            'savings_deducted', 0,
            'account_deductions', jsonb_build_object('bank', 0, 'cash', 0),
            'goals', '[]'::jsonb
        );
    end if;

    insert into public.transactions (
        user_id,
        title,
        category,
        amount,
        type,
        payment_method,
        account_type,
        transaction_date,
        description,
        receipt_path,
        recurring_id,
        available_deducted,
        savings_deducted,
        deduction_breakdown,
        client_request_id,
        funding_source,
        custody_loan_id
    )
    values (
        v_user_id,
        trim(p_title),
        p_category,
        round(p_amount::numeric, 2),
        'expense',
        p_payment_method,
        p_account_type,
        p_transaction_date,
        nullif(trim(coalesce(p_description, '')), ''),
        p_receipt_path,
        p_recurring_id,
        v_available_deducted,
        v_savings_deducted,
        v_breakdown,
        p_client_request_id,
        'personal',
        null
    )
    returning * into v_inserted;

    return jsonb_build_object(
        'duplicate', false,
        'expense', to_jsonb(v_inserted),
        'available_deducted', v_available_deducted,
        'savings_deducted', v_savings_deducted,
        'remaining_available', v_remaining_available,
        'remaining_savings', v_remaining_savings,
        'breakdown', v_breakdown
    );
end;
$$;

revoke all on function public.create_expense_with_savings_fallback(text, text, numeric, text, text, date, text, text, uuid, uuid, text, uuid) from public;
grant execute on function public.create_expense_with_savings_fallback(text, text, numeric, text, text, date, text, text, uuid, uuid, text, uuid) to authenticated;

-- Restore borrowed amount_spent if a borrowed-funds expense is deleted
create or replace function public.delete_expense_with_restore(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_tx public.transactions%rowtype;
    v_bank_restore numeric(12, 2) := 0;
    v_cash_restore numeric(12, 2) := 0;
    v_goal_item jsonb;
    v_goal_id uuid;
    v_goal_restore numeric(12, 2);
    v_goal_row public.savings_goals%rowtype;
    v_next_saved numeric(12, 2);
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    select *
    into v_tx
    from public.transactions
    where id = p_expense_id
      and user_id = v_user_id
      and type = 'expense'
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Expense record not found.';
    end if;

    delete from public.transactions
    where id = v_tx.id
      and user_id = v_user_id;

    if v_tx.funding_source = 'borrowed' and v_tx.custody_loan_id is not null then
        update public.custody_loans
        set amount_spent = greatest(0, round((amount_spent - v_tx.amount)::numeric, 2)),
            updated_at = now()
        where id = v_tx.custody_loan_id
          and user_id = v_user_id;
    end if;

    if v_tx.deduction_breakdown is not null and (v_tx.deduction_breakdown ? 'account_deductions') then
        v_bank_restore := coalesce((v_tx.deduction_breakdown->'account_deductions'->>'bank')::numeric, 0);
        v_cash_restore := coalesce((v_tx.deduction_breakdown->'account_deductions'->>'cash')::numeric, 0);
    elsif v_tx.account_type = 'bank' then
        v_bank_restore := v_tx.amount;
    elsif v_tx.account_type = 'cash' then
        v_cash_restore := v_tx.amount;
    end if;

    if v_bank_restore > 0 then
        insert into public.accounts (user_id, account_type, balance)
        values (v_user_id, 'bank', v_bank_restore)
        on conflict (user_id, account_type) do update
            set balance = public.accounts.balance + v_bank_restore,
                updated_at = now();
    end if;

    if v_cash_restore > 0 then
        insert into public.accounts (user_id, account_type, balance)
        values (v_user_id, 'cash', v_cash_restore)
        on conflict (user_id, account_type) do update
            set balance = public.accounts.balance + v_cash_restore,
                updated_at = now();
    end if;

    if v_tx.deduction_breakdown is not null and jsonb_typeof(v_tx.deduction_breakdown->'goals') = 'array' then
        for v_goal_item in
            select value from jsonb_array_elements(v_tx.deduction_breakdown->'goals')
        loop
            v_goal_id := (v_goal_item->>'goal_id')::uuid;
            v_goal_restore := coalesce((v_goal_item->>'deducted')::numeric, 0);

            if v_goal_id is not null and v_goal_restore > 0 then
                select *
                into v_goal_row
                from public.savings_goals
                where id = v_goal_id
                  and user_id = v_user_id
                for update;

                if found and v_goal_row.status <> 'cancelled' then
                    v_next_saved := round((v_goal_row.saved_amount + v_goal_restore)::numeric, 2);
                    update public.savings_goals
                    set
                        saved_amount = v_next_saved,
                        completed = (v_next_saved >= v_goal_row.target_amount),
                        status = case
                            when v_next_saved >= v_goal_row.target_amount then 'completed'
                            when v_next_saved > 0 then 'in_progress'
                            else 'not_started'
                        end,
                        updated_at = now()
                    where id = v_goal_id and user_id = v_user_id;

                    insert into public.savings_transactions (
                        user_id,
                        goal_id,
                        goal_name,
                        transaction_type,
                        amount,
                        transaction_date,
                        account_type,
                        payment_method,
                        notes
                    )
                    values (
                        v_user_id,
                        v_goal_id,
                        v_goal_row.goal_name,
                        'contribution',
                        v_goal_restore,
                        current_date,
                        v_tx.account_type,
                        v_tx.payment_method,
                        'Restored savings after deleting expense: ' || v_tx.title
                    );
                end if;
            end if;
        end loop;
    end if;
end;
$$;

revoke all on function public.delete_expense_with_restore(uuid) from public;
grant execute on function public.delete_expense_with_restore(uuid) to authenticated;

-- =========================================================
-- 11. EXTEND REVERSAL RPC FOR BORROWING & REPAYMENTS
-- =========================================================
create or replace function public.custody_reverse_transaction(
    p_transaction_id uuid,
    p_reason text default null,
    p_reversal_date date default current_date,
    p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.custody_transactions%rowtype;
    v_orig public.custody_transactions%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_loan public.custody_loans%rowtype;
    v_repay public.custody_repayments%rowtype;
    v_acct public.accounts%rowtype;
    v_dest_acct public.accounts%rowtype;
    v_alloc jsonb;
    v_alloc_hid uuid;
    v_alloc_amt numeric(12, 2);
    v_reversal_tx public.custody_transactions%rowtype;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    if p_idempotency_key is not null then
        select *
        into v_existing
        from public.custody_transactions
        where user_id = v_user_id
          and idempotency_key = p_idempotency_key
        limit 1;

        if found then
            return jsonb_build_object(
                'duplicate', true,
                'transaction', to_jsonb(v_existing)
            );
        end if;
    end if;

    select *
    into v_orig
    from public.custody_transactions
    where id = p_transaction_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Custody transaction not found.';
    end if;

    if v_orig.is_reversed then
        raise exception using errcode = 'P0001', message = 'This transaction has already been reversed.';
    end if;

    if v_orig.transaction_type in ('reversal', 'adjustment', 'borrowed_spending', 'interest_payment') then
        raise exception using errcode = 'P0001', message = 'This entry type cannot be reversed directly here.';
    end if;

    if v_orig.transaction_type = 'money_received' then
        select * into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id
        for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Holding cannot be reversed.';
        end if;

        if v_holding.returned_amount > 0 then
            raise exception using errcode = 'P0001', message = 'Cannot reverse receipt after returns have been recorded. Reverse the return transactions first.';
        end if;

        if (v_orig.storage_location = 'cash' and v_holding.cash_held < v_orig.amount)
           or (v_orig.storage_location = 'bank' and v_holding.bank_held < v_orig.amount) then
            raise exception using errcode = 'P0001', message = 'Cannot reverse receipt after custody funds were transferred between Cash and Bank. Reverse the transfer first.';
        end if;

        if v_orig.account_id is not null then
            select * into v_acct
            from public.accounts
            where id = v_orig.account_id and user_id = v_user_id
            for update;

            if found and coalesce(v_acct.balance, 0) >= v_orig.amount then
                update public.accounts
                set balance = round((balance - v_orig.amount)::numeric, 2), updated_at = now()
                where id = v_acct.id and user_id = v_user_id;
            elsif found then
                raise exception using errcode = 'P0001', message = 'Insufficient personal account balance to reverse this legacy custody receipt.';
            end if;
        end if;

        update public.custody_holdings
        set cash_held = 0, bank_held = 0, status = 'reversed', updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'money_returned' then
        select * into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id
        for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Holding not found or already reversed.';
        end if;

        if v_orig.account_id is not null then
            select * into v_acct
            from public.accounts
            where id = v_orig.account_id and user_id = v_user_id
            for update;

            if found then
                update public.accounts
                set balance = round((balance + v_orig.amount)::numeric, 2), updated_at = now()
                where id = v_acct.id and user_id = v_user_id;
            end if;
        end if;

        update public.custody_holdings
        set
            returned_amount = round((returned_amount - v_orig.amount)::numeric, 2),
            cash_held = case when v_orig.storage_location = 'cash' then round((cash_held + v_orig.amount)::numeric, 2) else cash_held end,
            bank_held = case when v_orig.storage_location = 'bank' then round((bank_held + v_orig.amount)::numeric, 2) else bank_held end,
            status = case when round((returned_amount - v_orig.amount)::numeric, 2) <= 0 then 'active' else 'partially_returned' end,
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'money_borrowed' then
        select * into v_loan
        from public.custody_loans
        where id = v_orig.loan_id and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Loan record not found or already reversed.';
        end if;

        if v_loan.repaid_amount > 0 or v_loan.amount_spent > 0 or v_loan.interest_paid > 0 then
            raise exception using errcode = 'P0001', message = 'Cannot reverse loan after repayments or borrowed spending have occurred.';
        end if;

        select * into v_acct
        from public.accounts
        where id = v_orig.account_id and user_id = v_user_id
        for update;

        if not found or coalesce(v_acct.balance, 0) < v_orig.amount then
            raise exception using errcode = 'P0001', message = 'Insufficient account balance to reverse this borrowed loan.';
        end if;

        update public.accounts
        set balance = round((balance - v_orig.amount)::numeric, 2), updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        update public.custody_loans
        set status = 'reversed', updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'loan_repayment' then
        select * into v_loan
        from public.custody_loans
        where id = v_orig.loan_id and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Loan record not found.';
        end if;

        if v_orig.repayment_id is not null then
            select * into v_repay
            from public.custody_repayments
            where id = v_orig.repayment_id and user_id = v_user_id
            for update;

            if found and v_repay.interest_paid > 0 then
                raise exception using errcode = 'P0001', message = 'This repayment included an Interest Expense record. Delete the linked Interest expense first or keep history intact.';
            end if;

            if found then
                update public.custody_repayments
                set is_reversed = true
                where id = v_repay.id and user_id = v_user_id;
            end if;
        end if;

        select * into v_acct
        from public.accounts
        where id = v_orig.account_id and user_id = v_user_id
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Linked account no longer exists.';
        end if;

        update public.accounts
        set balance = round((balance + v_orig.amount)::numeric, 2), updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        update public.custody_loans
        set
            repaid_amount = greatest(0, round((repaid_amount - v_orig.amount)::numeric, 2)),
            status = case
                when round((repaid_amount - v_orig.amount)::numeric, 2) <= 0 and interest_paid <= 0 then 'active'
                else 'partially_repaid'
            end,
            updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

    elsif v_orig.transaction_type in ('cash_to_bank', 'bank_to_cash') then
        if v_orig.allocation_details is not null and jsonb_typeof(v_orig.allocation_details) = 'array' then
            for v_alloc in select value from jsonb_array_elements(v_orig.allocation_details)
            loop
                v_alloc_hid := (v_alloc->>'holding_id')::uuid;
                v_alloc_amt := round(coalesce((v_alloc->>'amount')::numeric, 0)::numeric, 2);

                select * into v_holding from public.custody_holdings
                where id = v_alloc_hid and user_id = v_user_id for update;

                if not found then
                    raise exception using errcode = 'P0001', message = 'Referenced holding not found for transfer reversal.';
                end if;
                if v_orig.transaction_type = 'cash_to_bank' and v_holding.bank_held < v_alloc_amt then
                    raise exception using errcode = 'P0001', message = 'Cannot reverse transfer because those bank funds were already returned or shifted.';
                end if;
                if v_orig.transaction_type = 'bank_to_cash' and v_holding.cash_held < v_alloc_amt then
                    raise exception using errcode = 'P0001', message = 'Cannot reverse transfer because those cash funds were already returned or shifted.';
                end if;

                update public.custody_holdings
                set
                    cash_held = case when v_orig.transaction_type = 'cash_to_bank' then round((cash_held + v_alloc_amt)::numeric, 2) else round((cash_held - v_alloc_amt)::numeric, 2) end,
                    bank_held = case when v_orig.transaction_type = 'cash_to_bank' then round((bank_held - v_alloc_amt)::numeric, 2) else round((bank_held + v_alloc_amt)::numeric, 2) end,
                    updated_at = now()
                where id = v_holding.id and user_id = v_user_id;
            end loop;
        end if;
    end if;

    update public.custody_transactions
    set is_reversed = true
    where id = v_orig.id and user_id = v_user_id;

    insert into public.custody_transactions (
        user_id,
        person_id,
        holding_id,
        loan_id,
        repayment_id,
        transaction_type,
        amount,
        storage_location,
        account_id,
        destination_account_id,
        transaction_date,
        notes,
        reversed_transaction_id,
        idempotency_key
    )
    values (
        v_user_id,
        v_orig.person_id,
        v_orig.holding_id,
        v_orig.loan_id,
        v_orig.repayment_id,
        'reversal',
        v_orig.amount,
        v_orig.storage_location,
        v_orig.account_id,
        v_orig.destination_account_id,
        coalesce(p_reversal_date, current_date),
        coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Reversal of ' || replace(v_orig.transaction_type, '_', ' ')),
        v_orig.id,
        coalesce(p_idempotency_key, gen_random_uuid())
    )
    returning * into v_reversal_tx;

    insert into public.custody_audit_logs (
        user_id,
        action,
        entity_type,
        transaction_id,
        before_data,
        after_data,
        reason
    )
    values (
        v_user_id,
        'reverse',
        v_orig.transaction_type,
        v_orig.id,
        to_jsonb(v_orig),
        to_jsonb(v_reversal_tx),
        nullif(trim(coalesce(p_reason, '')), '')
    );

    return jsonb_build_object(
        'duplicate', false,
        'reversed_transaction_id', v_orig.id,
        'transaction', to_jsonb(v_reversal_tx)
    );
end;
$$;

revoke all on function public.custody_reverse_transaction(uuid, text, date, uuid) from public;
grant execute on function public.custody_reverse_transaction(uuid, text, date, uuid) to authenticated;

-- =========================================================
-- 11B. AUDIT LOGS + ATOMIC EDIT & DELETE TRANSACTION RPCs
-- =========================================================
create table if not exists public.custody_audit_logs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    action text not null check (action in ('edit', 'delete', 'reverse', 'repair')),
    entity_type text not null,
    transaction_id uuid not null,
    before_data jsonb,
    after_data jsonb,
    reason text,
    created_at timestamptz not null default now()
);

do $$
declare
    v_log_rec record;
begin
    for v_log_rec in
        select conname
        from pg_constraint
        where conrelid = 'public.custody_audit_logs'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) ilike '%action%'
    loop
        execute format('alter table public.custody_audit_logs drop constraint %I', v_log_rec.conname);
    end loop;

    alter table public.custody_audit_logs
        add constraint custody_audit_logs_action_check
        check (action in ('edit', 'delete', 'reverse', 'repair'));
end $$;

create index if not exists custody_audit_logs_user_date_idx
    on public.custody_audit_logs (user_id, created_at desc);

alter table public.custody_audit_logs enable row level security;
grant select, insert on table public.custody_audit_logs to authenticated;

drop policy if exists "Users can view their own custody audit logs" on public.custody_audit_logs;
create policy "Users can view their own custody audit logs"
    on public.custody_audit_logs for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own custody audit logs" on public.custody_audit_logs;
create policy "Users can insert their own custody audit logs"
    on public.custody_audit_logs for insert to authenticated
    with check (auth.uid() = user_id);

create or replace function public.custody_edit_transaction(
    p_transaction_id uuid,
    p_source_kind text default 'custody_tx',
    p_person_id uuid default null,
    p_amount numeric default null,
    p_interest_paid numeric default null,
    p_date date default null,
    p_storage_location text default null,
    p_account_id uuid default null,
    p_purpose text default null,
    p_notes text default null,
    p_title text default null,
    p_category text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_orig public.custody_transactions%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_loan public.custody_loans%rowtype;
    v_repay public.custody_repayments%rowtype;
    v_person public.custody_people%rowtype;
    v_spend_tx public.transactions%rowtype;
    v_old_acct public.accounts%rowtype;
    v_new_acct public.accounts%rowtype;
    v_acct public.accounts%rowtype;
    v_before jsonb;
    v_after jsonb;
    v_new_person_id uuid;
    v_new_amount numeric(12, 2);
    v_new_interest numeric(12, 2);
    v_new_date date;
    v_new_loc text;
    v_delta numeric(12, 2);
    v_next_cash numeric(12, 2);
    v_next_bank numeric(12, 2);
    v_base_returned numeric(12, 2);
    v_base_cash numeric(12, 2);
    v_base_bank numeric(12, 2);
    v_base_repaid numeric(12, 2);
    v_base_interest numeric(12, 2);
    v_old_outflow numeric(12, 2);
    v_new_outflow numeric(12, 2);
    v_old_bal numeric(12, 2);
    v_new_bal numeric(12, 2);
    v_linked_int_id uuid;
    v_int_custody_tx public.custody_transactions%rowtype;
    v_alloc jsonb;
    v_alloc_hid uuid;
    v_alloc_amt numeric(12, 2);
    v_new_allocs jsonb := '[]'::jsonb;
    v_remaining numeric(12, 2);
    v_take numeric(12, 2);
    v_pool_held numeric(12, 2);
    v_tx_person_id uuid;
    v_tx_holding_id uuid;
    v_unspent numeric(12, 2);
    v_new_title text;
    v_new_cat text;
    v_breakdown jsonb;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    -- PATH A: BORROWED SPENDING EXPENSE (public.transactions)
    if coalesce(p_source_kind, 'custody_tx') = 'spendly_borrowed' then
        select *
        into v_spend_tx
        from public.transactions
        where id = p_transaction_id
          and user_id = v_user_id
          and type = 'expense'
          and funding_source = 'borrowed'
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Borrowed expense record not found.';
        end if;

        if v_spend_tx.custody_loan_id is null then
            raise exception using errcode = 'P0001', message = 'Linked borrowed loan was not found on this expense.';
        end if;

        select *
        into v_loan
        from public.custody_loans
        where id = v_spend_tx.custody_loan_id
          and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Linked loan record was not found or is reversed.';
        end if;

        v_before := to_jsonb(v_spend_tx);
        v_new_title := coalesce(nullif(trim(coalesce(p_title, '')), ''), v_spend_tx.title);
        v_new_cat := coalesce(nullif(trim(coalesce(p_category, '')), ''), v_spend_tx.category);
        v_new_amount := coalesce(round(p_amount::numeric, 2), v_spend_tx.amount);
        v_new_date := coalesce(p_date, v_spend_tx.transaction_date);
        v_new_loc := coalesce(nullif(trim(coalesce(p_storage_location, '')), ''), v_spend_tx.account_type);

        if v_new_amount <= 0 then
            raise exception using errcode = '22023', message = 'Expense amount must be greater than zero.';
        end if;

        if v_new_loc is not null and v_new_loc not in ('cash', 'bank') then
            raise exception using errcode = '22023', message = 'Account location must be cash or bank.';
        end if;

        v_unspent := round((v_loan.principal_amount - greatest(0, v_loan.amount_spent - v_spend_tx.amount))::numeric, 2);
        if v_new_amount > v_unspent then
            raise exception using
                errcode = 'P0001',
                message = format(
                    'Expense (%s) exceeds available unspent funds on this borrowed loan (%s).',
                    to_char(v_new_amount, 'FM999999990.00'),
                    to_char(v_unspent, 'FM999999990.00')
                );
        end if;

        perform 1
        from public.accounts
        where user_id = v_user_id and account_type in ('bank', 'cash')
        order by account_type
        for update;

        -- Refund previous expense deduction first in memory/db check
        if v_spend_tx.account_type in ('cash', 'bank') then
            update public.accounts
            set balance = round((balance + v_spend_tx.amount)::numeric, 2), updated_at = now()
            where user_id = v_user_id and account_type = v_spend_tx.account_type;
        end if;

        if v_new_loc in ('cash', 'bank') then
            select * into v_acct
            from public.accounts
            where user_id = v_user_id and account_type = v_new_loc
            limit 1;

            if not found or round(coalesce(v_acct.balance, 0)::numeric, 2) < v_new_amount then
                raise exception using
                    errcode = 'P0001',
                    message = format(
                        'Insufficient %s balance (%s available) for edited expense of %s.',
                        case when v_new_loc = 'cash' then 'Cash' else 'Bank' end,
                        to_char(coalesce(v_acct.balance, 0), 'FM999999990.00'),
                        to_char(v_new_amount, 'FM999999990.00')
                    );
            end if;

            update public.accounts
            set balance = round((balance - v_new_amount)::numeric, 2), updated_at = now()
            where id = v_acct.id and user_id = v_user_id;
        end if;

        update public.custody_loans
        set amount_spent = greatest(0, round((amount_spent - v_spend_tx.amount + v_new_amount)::numeric, 2)),
            updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

        v_breakdown := jsonb_build_object(
            'mode', 'borrowed_funds',
            'custody_loan_id', v_loan.id,
            'available_deducted', case when v_new_loc in ('cash', 'bank') then v_new_amount else 0 end,
            'savings_deducted', 0,
            'account_deductions', jsonb_build_object(
                'bank', case when v_new_loc = 'bank' then v_new_amount else 0 end,
                'cash', case when v_new_loc = 'cash' then v_new_amount else 0 end
            ),
            'goals', '[]'::jsonb
        );

        update public.transactions
        set
            title = v_new_title,
            category = v_new_cat,
            amount = v_new_amount,
            transaction_date = v_new_date,
            account_type = v_new_loc,
            payment_method = case when v_new_loc = 'bank' then 'bank_transfer' when v_new_loc = 'cash' then 'cash' else v_spend_tx.payment_method end,
            description = case when p_notes is null then v_spend_tx.description else nullif(trim(p_notes), '') end,
            available_deducted = case when v_new_loc in ('cash', 'bank') then v_new_amount else 0 end,
            deduction_breakdown = v_breakdown
        where id = v_spend_tx.id and user_id = v_user_id
        returning * into v_spend_tx;

        v_after := to_jsonb(v_spend_tx);
        insert into public.custody_audit_logs (user_id, action, entity_type, transaction_id, before_data, after_data)
        values (v_user_id, 'edit', 'borrowed_spending', v_spend_tx.id, v_before, v_after);

        return jsonb_build_object('transaction', v_after, 'source_kind', 'spendly_borrowed');
    end if;

    -- PATH B: CUSTODY TRANSACTIONS (public.custody_transactions)
    select *
    into v_orig
    from public.custody_transactions
    where id = p_transaction_id
      and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Custody transaction not found.';
    end if;

    if v_orig.is_reversed then
        raise exception using errcode = 'P0001', message = 'Reversed transactions cannot be edited.';
    end if;

    if v_orig.transaction_type in ('reversal', 'adjustment', 'borrowed_spending', 'interest_payment') then
        raise exception using errcode = 'P0001', message = 'Edit the primary Custody or Loan Repayment record directly.';
    end if;

    v_before := to_jsonb(v_orig);

    if v_orig.transaction_type = 'money_received' then
        select * into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id
        for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Holding record not found or reversed.';
        end if;

        v_new_person_id := coalesce(p_person_id, v_holding.person_id);
        v_new_amount := coalesce(round(p_amount::numeric, 2), v_orig.amount);
        v_new_date := coalesce(p_date, v_orig.transaction_date);
        v_new_loc := coalesce(nullif(trim(coalesce(p_storage_location, '')), ''), v_orig.storage_location);

        if v_new_amount <= 0 then
            raise exception using errcode = '22023', message = 'Amount must be greater than zero.';
        end if;
        if v_new_loc not in ('cash', 'bank') then
            raise exception using errcode = '22023', message = 'Storage location must be cash or bank.';
        end if;

        select * into v_person
        from public.custody_people
        where id = v_new_person_id and user_id = v_user_id
        for update;
        if not found then
            raise exception using errcode = 'P0001', message = 'Selected person record not found.';
        end if;

        if v_new_amount < v_holding.returned_amount then
            raise exception using
                errcode = 'P0001',
                message = format(
                    'Edited received amount (%s) cannot be less than already returned amount (%s). Edit or delete dependent returns first.',
                    to_char(v_new_amount, 'FM999999990.00'),
                    to_char(v_holding.returned_amount, 'FM999999990.00')
                );
        end if;

        if v_new_loc = v_orig.storage_location then
            v_delta := round((v_new_amount - v_orig.amount)::numeric, 2);
            v_next_cash := case when v_new_loc = 'cash' then round((v_holding.cash_held + v_delta)::numeric, 2) else v_holding.cash_held end;
            v_next_bank := case when v_new_loc = 'bank' then round((v_holding.bank_held + v_delta)::numeric, 2) else v_holding.bank_held end;
        else
            v_next_cash := case
                when v_orig.storage_location = 'cash' then round((v_holding.cash_held - v_orig.amount)::numeric, 2)
                else round((v_holding.cash_held + v_new_amount)::numeric, 2)
            end;
            v_next_bank := case
                when v_orig.storage_location = 'bank' then round((v_holding.bank_held - v_orig.amount)::numeric, 2)
                else round((v_holding.bank_held + v_new_amount)::numeric, 2)
            end;
        end if;

        if v_next_cash < 0 or v_next_bank < 0 then
            raise exception using errcode = 'P0001', message = 'Cannot apply this edit because dependent returns or transfers already used funds from Cash/Bank. Resolve dependent transactions first.';
        end if;

        update public.custody_holdings
        set
            person_id = v_new_person_id,
            original_amount = v_new_amount,
            cash_held = v_next_cash,
            bank_held = v_next_bank,
            received_date = v_new_date,
            purpose = case when p_purpose is null then purpose else nullif(trim(p_purpose), '') end,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end,
            status = case
                when v_holding.returned_amount >= v_new_amount then 'fully_returned'
                when v_holding.returned_amount > 0 then 'partially_returned'
                else 'active'
            end,
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

        if v_new_person_id <> v_holding.person_id then
            update public.custody_transactions
            set person_id = v_new_person_id
            where holding_id = v_holding.id and user_id = v_user_id and id <> v_orig.id;
        end if;

        update public.custody_transactions
        set
            person_id = v_new_person_id,
            amount = v_new_amount,
            storage_location = v_new_loc,
            transaction_date = v_new_date,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
        where id = v_orig.id and user_id = v_user_id
        returning * into v_orig;

    elsif v_orig.transaction_type = 'money_returned' then
        select * into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id
        for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Holding record not found or reversed.';
        end if;

        v_new_amount := coalesce(round(p_amount::numeric, 2), v_orig.amount);
        v_new_date := coalesce(p_date, v_orig.transaction_date);
        v_new_loc := coalesce(nullif(trim(coalesce(p_storage_location, '')), ''), v_orig.storage_location);

        if v_new_amount <= 0 then
            raise exception using errcode = '22023', message = 'Return amount must be greater than zero.';
        end if;
        if v_new_loc not in ('cash', 'bank') then
            raise exception using errcode = '22023', message = 'Return location must be cash or bank.';
        end if;

        v_base_returned := round((v_holding.returned_amount - v_orig.amount)::numeric, 2);
        v_base_cash := case when v_orig.storage_location = 'cash' then round((v_holding.cash_held + v_orig.amount)::numeric, 2) else v_holding.cash_held end;
        v_base_bank := case when v_orig.storage_location = 'bank' then round((v_holding.bank_held + v_orig.amount)::numeric, 2) else v_holding.bank_held end;

        if v_new_amount > round((v_holding.original_amount - v_base_returned)::numeric, 2) then
            raise exception using errcode = 'P0001', message = 'Edited return amount exceeds remaining outstanding holding balance.';
        end if;

        v_next_cash := case when v_new_loc = 'cash' then round((v_base_cash - v_new_amount)::numeric, 2) else v_base_cash end;
        v_next_bank := case when v_new_loc = 'bank' then round((v_base_bank - v_new_amount)::numeric, 2) else v_base_bank end;

        if v_next_cash < 0 or v_next_bank < 0 then
            raise exception using errcode = 'P0001', message = format('Insufficient Custody %s held on this holding (%s available).', v_new_loc, to_char(case when v_new_loc = 'cash' then v_base_cash else v_base_bank end, 'FM999999990.00'));
        end if;

        update public.custody_holdings
        set
            returned_amount = round((v_base_returned + v_new_amount)::numeric, 2),
            cash_held = v_next_cash,
            bank_held = v_next_bank,
            status = case
                when round((v_base_returned + v_new_amount)::numeric, 2) >= v_holding.original_amount then 'fully_returned'
                else 'partially_returned'
            end,
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

        update public.custody_transactions
        set
            amount = v_new_amount,
            storage_location = v_new_loc,
            transaction_date = v_new_date,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
        where id = v_orig.id and user_id = v_user_id
        returning * into v_orig;

    elsif v_orig.transaction_type = 'money_borrowed' then
        select * into v_loan
        from public.custody_loans
        where id = v_orig.loan_id and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Borrowed loan record not found or reversed.';
        end if;

        v_new_person_id := coalesce(p_person_id, v_loan.person_id);
        v_new_amount := coalesce(round(p_amount::numeric, 2), v_orig.amount);
        v_new_date := coalesce(p_date, v_orig.transaction_date);
        v_new_loc := coalesce(nullif(trim(coalesce(p_storage_location, '')), ''), v_loan.storage_location);

        if v_new_amount <= 0 then
            raise exception using errcode = '22023', message = 'Borrowed amount must be greater than zero.';
        end if;
        if v_new_loc not in ('cash', 'bank') then
            raise exception using errcode = '22023', message = 'Storage location must be cash or bank.';
        end if;

        select * into v_person
        from public.custody_people
        where id = v_new_person_id and user_id = v_user_id
        for update;
        if not found then
            raise exception using errcode = 'P0001', message = 'Selected lender record not found.';
        end if;

        if v_new_amount < v_loan.repaid_amount then
            raise exception using errcode = 'P0001', message = 'Edited loan principal cannot be less than already repaid principal.';
        end if;
        if v_new_amount < v_loan.amount_spent then
            raise exception using errcode = 'P0001', message = 'Edited loan principal cannot be less than borrowed funds already spent in Spendly.';
        end if;

        insert into public.accounts (user_id, account_type, balance)
        values (v_user_id, 'cash', 0), (v_user_id, 'bank', 0)
        on conflict (user_id, account_type) do nothing;

        perform 1 from public.accounts
        where user_id = v_user_id and account_type in ('bank', 'cash')
        order by account_type for update;

        select * into v_old_acct from public.accounts
        where id = coalesce(v_loan.account_id, v_orig.account_id) and user_id = v_user_id;
        if not found then
            select * into v_old_acct from public.accounts
            where user_id = v_user_id and account_type = v_loan.storage_location limit 1;
        end if;

        if p_account_id is not null then
            select * into v_new_acct from public.accounts
            where id = p_account_id and user_id = v_user_id and account_type = v_new_loc;
            if not found then
                raise exception using errcode = 'P0001', message = 'Selected destination account does not match storage location.';
            end if;
        else
            select * into v_new_acct from public.accounts
            where user_id = v_user_id and account_type = v_new_loc limit 1;
        end if;

        if v_old_acct.id = v_new_acct.id then
            v_new_bal := round((v_old_acct.balance - v_orig.amount + v_new_amount)::numeric, 2);
            if v_new_bal < 0 then
                raise exception using errcode = 'P0001', message = 'Personal account balance cannot become negative after editing this loan.';
            end if;
            update public.accounts set balance = v_new_bal, updated_at = now()
            where id = v_old_acct.id and user_id = v_user_id;
        else
            v_old_bal := round((v_old_acct.balance - v_orig.amount)::numeric, 2);
            if v_old_bal < 0 then
                raise exception using errcode = 'P0001', message = 'Insufficient balance in the previous account to move this loan.';
            end if;
            update public.accounts set balance = v_old_bal, updated_at = now()
            where id = v_old_acct.id and user_id = v_user_id;
            update public.accounts set balance = round((balance + v_new_amount)::numeric, 2), updated_at = now()
            where id = v_new_acct.id and user_id = v_user_id;
        end if;

        update public.custody_loans
        set
            person_id = v_new_person_id,
            principal_amount = v_new_amount,
            borrowed_date = v_new_date,
            storage_location = v_new_loc,
            account_id = v_new_acct.id,
            purpose = case when p_purpose is null then purpose else nullif(trim(p_purpose), '') end,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end,
            status = case
                when v_loan.repaid_amount >= v_new_amount then 'fully_repaid'
                when v_loan.repaid_amount > 0 or v_loan.interest_paid > 0 then 'partially_repaid'
                else 'active'
            end,
            updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

        if v_new_person_id <> v_loan.person_id then
            update public.custody_repayments set person_id = v_new_person_id
            where loan_id = v_loan.id and user_id = v_user_id;
            update public.custody_transactions set person_id = v_new_person_id
            where loan_id = v_loan.id and user_id = v_user_id and id <> v_orig.id;
        end if;

        update public.custody_transactions
        set
            person_id = v_new_person_id,
            amount = v_new_amount,
            storage_location = v_new_loc,
            account_id = v_new_acct.id,
            transaction_date = v_new_date,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
        where id = v_orig.id and user_id = v_user_id
        returning * into v_orig;

    elsif v_orig.transaction_type = 'loan_repayment' then
        select * into v_repay
        from public.custody_repayments
        where id = v_orig.repayment_id and user_id = v_user_id
        for update;

        if not found or v_repay.is_reversed then
            raise exception using errcode = 'P0001', message = 'Loan repayment record not found.';
        end if;

        select * into v_loan
        from public.custody_loans
        where id = v_repay.loan_id and user_id = v_user_id
        for update;

        if not found or v_loan.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Linked loan not found or reversed.';
        end if;

        select * into v_person from public.custody_people
        where id = v_loan.person_id and user_id = v_user_id;

        v_new_amount := coalesce(round(p_amount::numeric, 2), v_repay.principal_paid);
        v_new_interest := coalesce(round(p_interest_paid::numeric, 2), v_repay.interest_paid);
        v_new_date := coalesce(p_date, v_repay.repayment_date);
        v_new_loc := coalesce(nullif(trim(coalesce(p_storage_location, '')), ''), v_repay.payment_method);

        if v_new_amount < 0 or v_new_interest < 0 or (v_new_amount + v_new_interest) <= 0 then
            raise exception using errcode = '22023', message = 'Repayment principal and/or interest must be positive.';
        end if;
        if v_new_loc not in ('cash', 'bank') then
            raise exception using errcode = '22023', message = 'Payment method must be cash or bank.';
        end if;

        v_base_repaid := round((v_loan.repaid_amount - v_repay.principal_paid)::numeric, 2);
        v_base_interest := round((v_loan.interest_paid - v_repay.interest_paid)::numeric, 2);

        if v_new_amount > round((v_loan.principal_amount - v_base_repaid)::numeric, 2) then
            raise exception using errcode = 'P0001', message = 'Edited principal repayment exceeds remaining loan principal.';
        end if;

        v_old_outflow := round((v_repay.principal_paid + v_repay.interest_paid)::numeric, 2);
        v_new_outflow := round((v_new_amount + v_new_interest)::numeric, 2);

        perform 1 from public.accounts
        where user_id = v_user_id and account_type in ('bank', 'cash')
        order by account_type for update;

        select * into v_old_acct from public.accounts
        where id = v_repay.account_id and user_id = v_user_id;
        if not found then
            select * into v_old_acct from public.accounts
            where user_id = v_user_id and account_type = v_repay.payment_method limit 1;
        end if;

        if p_account_id is not null then
            select * into v_new_acct from public.accounts
            where id = p_account_id and user_id = v_user_id and account_type = v_new_loc;
            if not found then
                raise exception using errcode = 'P0001', message = 'Selected payment account does not match payment method.';
            end if;
        else
            select * into v_new_acct from public.accounts
            where user_id = v_user_id and account_type = v_new_loc limit 1;
        end if;

        if v_old_acct.id = v_new_acct.id then
            v_new_bal := round((v_old_acct.balance + v_old_outflow - v_new_outflow)::numeric, 2);
            if v_new_bal < 0 then
                raise exception using errcode = 'P0001', message = 'Insufficient personal Cash/Bank balance for the updated repayment amount.';
            end if;
            update public.accounts set balance = v_new_bal, updated_at = now()
            where id = v_old_acct.id and user_id = v_user_id;
        else
            if round(coalesce(v_new_acct.balance, 0)::numeric, 2) < v_new_outflow then
                raise exception using errcode = 'P0001', message = format('Insufficient %s balance for the updated repayment.', v_new_loc);
            end if;
            update public.accounts set balance = round((balance + v_old_outflow)::numeric, 2), updated_at = now()
            where id = v_old_acct.id and user_id = v_user_id;
            update public.accounts set balance = round((balance - v_new_outflow)::numeric, 2), updated_at = now()
            where id = v_new_acct.id and user_id = v_user_id;
        end if;

        -- Sync optional interest expense + custody interest tx
        v_linked_int_id := v_repay.linked_interest_tx_id;
        if v_new_interest > 0 then
            if v_linked_int_id is not null then
                update public.transactions
                set
                    amount = v_new_interest,
                    transaction_date = v_new_date,
                    payment_method = case when v_new_loc = 'bank' then 'bank_transfer' else 'cash' end,
                    account_type = v_new_loc,
                    description = case when p_notes is null then description else coalesce(nullif(trim(p_notes), ''), 'Interest paid on borrowed loan') end
                where id = v_linked_int_id and user_id = v_user_id;
            else
                insert into public.transactions (
                    user_id, title, category, amount, type, payment_method, account_type,
                    transaction_date, person_name, description, funding_source, custody_loan_id
                )
                values (
                    v_user_id,
                    'Loan Interest: ' || coalesce(v_person.name, 'Lender'),
                    'Interest Payment',
                    v_new_interest,
                    'expense',
                    case when v_new_loc = 'bank' then 'bank_transfer' else 'cash' end,
                    v_new_loc,
                    v_new_date,
                    v_person.name,
                    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Interest paid on borrowed loan'),
                    'personal',
                    v_loan.id
                )
                returning id into v_linked_int_id;
            end if;

            select * into v_int_custody_tx from public.custody_transactions
            where repayment_id = v_repay.id and transaction_type = 'interest_payment' and user_id = v_user_id
            limit 1;

            if found then
                update public.custody_transactions
                set
                    amount = v_new_interest,
                    storage_location = v_new_loc,
                    account_id = v_new_acct.id,
                    transaction_date = v_new_date,
                    notes = case when p_notes is null then notes else coalesce(nullif(trim(p_notes), ''), 'Interest payment') end
                where id = v_int_custody_tx.id and user_id = v_user_id;
            else
                insert into public.custody_transactions (
                    user_id, person_id, loan_id, repayment_id, transaction_type, amount,
                    storage_location, account_id, transaction_date, notes, idempotency_key
                )
                values (
                    v_user_id, v_loan.person_id, v_loan.id, v_repay.id, 'interest_payment', v_new_interest,
                    v_new_loc, v_new_acct.id, v_new_date,
                    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'Interest payment'),
                    gen_random_uuid()
                );
            end if;
        else
            delete from public.custody_transactions
            where repayment_id = v_repay.id and transaction_type = 'interest_payment' and user_id = v_user_id;
            if v_linked_int_id is not null then
                delete from public.transactions where id = v_linked_int_id and user_id = v_user_id;
                v_linked_int_id := null;
            end if;
        end if;

        update public.custody_loans
        set
            repaid_amount = round((v_base_repaid + v_new_amount)::numeric, 2),
            interest_paid = round((v_base_interest + v_new_interest)::numeric, 2),
            explicit_interest_due = greatest(explicit_interest_due, round((v_base_interest + v_new_interest)::numeric, 2)),
            status = case
                when round((v_base_repaid + v_new_amount)::numeric, 2) >= v_loan.principal_amount then 'fully_repaid'
                when round((v_base_repaid + v_new_amount)::numeric, 2) > 0 or round((v_base_interest + v_new_interest)::numeric, 2) > 0 then 'partially_repaid'
                else 'active'
            end,
            updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

        update public.custody_repayments
        set
            principal_paid = v_new_amount,
            interest_paid = v_new_interest,
            repayment_date = v_new_date,
            payment_method = v_new_loc,
            account_id = v_new_acct.id,
            linked_interest_tx_id = v_linked_int_id,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
        where id = v_repay.id and user_id = v_user_id;

        update public.custody_transactions
        set
            amount = v_new_amount,
            storage_location = v_new_loc,
            account_id = v_new_acct.id,
            transaction_date = v_new_date,
            notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
        where id = v_orig.id and user_id = v_user_id
        returning * into v_orig;

    elsif v_orig.transaction_type in ('cash_to_bank', 'bank_to_cash') then
        v_new_amount := coalesce(round(p_amount::numeric, 2), v_orig.amount);
        v_new_date := coalesce(p_date, v_orig.transaction_date);

        if v_new_amount <= 0 then
            raise exception using errcode = '22023', message = 'Transfer amount must be greater than zero.';
        end if;

        if v_new_amount = v_orig.amount then
            update public.custody_transactions
            set
                transaction_date = v_new_date,
                notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
            where id = v_orig.id and user_id = v_user_id
            returning * into v_orig;
        else
            -- Temporarily undo prior shift in custody_holdings
            if v_orig.allocation_details is not null and jsonb_typeof(v_orig.allocation_details) = 'array' then
                for v_alloc in select value from jsonb_array_elements(v_orig.allocation_details)
                loop
                    v_alloc_hid := (v_alloc->>'holding_id')::uuid;
                    v_alloc_amt := round(coalesce((v_alloc->>'amount')::numeric, 0)::numeric, 2);

                    select * into v_holding from public.custody_holdings
                    where id = v_alloc_hid and user_id = v_user_id for update;

                    if not found then
                        raise exception using errcode = 'P0001', message = 'Referenced holding not found for editing transfer.';
                    end if;
                    if v_orig.transaction_type = 'cash_to_bank' and v_holding.bank_held < v_alloc_amt then
                        raise exception using errcode = 'P0001', message = 'Cannot edit transfer because shifted Bank funds were already returned or moved.';
                    end if;
                    if v_orig.transaction_type = 'bank_to_cash' and v_holding.cash_held < v_alloc_amt then
                        raise exception using errcode = 'P0001', message = 'Cannot edit transfer because shifted Cash funds were already returned or moved.';
                    end if;

                    update public.custody_holdings
                    set
                        cash_held = case when v_orig.transaction_type = 'cash_to_bank' then round((cash_held + v_alloc_amt)::numeric, 2) else round((cash_held - v_alloc_amt)::numeric, 2) end,
                        bank_held = case when v_orig.transaction_type = 'cash_to_bank' then round((bank_held - v_alloc_amt)::numeric, 2) else round((bank_held + v_alloc_amt)::numeric, 2) end,
                        updated_at = now()
                    where id = v_holding.id and user_id = v_user_id;
                end loop;
            end if;

            -- Re-apply new_amount onto the target holding or pool
            if v_orig.holding_id is not null then
                select * into v_holding from public.custody_holdings
                where id = v_orig.holding_id and user_id = v_user_id for update;

                if not found then
                    raise exception using errcode = 'P0001', message = 'Holding record not found.';
                end if;
                if v_orig.transaction_type = 'cash_to_bank' and v_holding.cash_held < v_new_amount then
                    raise exception using errcode = 'P0001', message = 'Insufficient Custody Cash on this holding for the updated transfer amount.';
                end if;
                if v_orig.transaction_type = 'bank_to_cash' and v_holding.bank_held < v_new_amount then
                    raise exception using errcode = 'P0001', message = 'Insufficient Custody Bank on this holding for the updated transfer amount.';
                end if;

                update public.custody_holdings
                set
                    cash_held = case when v_orig.transaction_type = 'cash_to_bank' then round((cash_held - v_new_amount)::numeric, 2) else round((cash_held + v_new_amount)::numeric, 2) end,
                    bank_held = case when v_orig.transaction_type = 'cash_to_bank' then round((bank_held + v_new_amount)::numeric, 2) else round((bank_held - v_new_amount)::numeric, 2) end,
                    updated_at = now()
                where id = v_holding.id and user_id = v_user_id;

                v_tx_person_id := v_holding.person_id;
                v_tx_holding_id := v_holding.id;
                v_new_allocs := jsonb_build_array(jsonb_build_object('holding_id', v_holding.id, 'person_id', v_holding.person_id, 'amount', v_new_amount));
            else
                select coalesce(sum(case when v_orig.transaction_type = 'cash_to_bank' then cash_held else bank_held end), 0)
                into v_pool_held
                from public.custody_holdings
                where user_id = v_user_id and status in ('active', 'partially_returned', 'overdue');

                if round(coalesce(v_pool_held, 0)::numeric, 2) < v_new_amount then
                    raise exception using errcode = 'P0001', message = 'Insufficient Custody Cash/Bank held for the updated transfer amount.';
                end if;

                v_remaining := v_new_amount;
                for v_holding in
                    select * from public.custody_holdings
                    where user_id = v_user_id
                      and status in ('active', 'partially_returned', 'overdue')
                      and ((v_orig.transaction_type = 'cash_to_bank' and cash_held > 0) or (v_orig.transaction_type = 'bank_to_cash' and bank_held > 0))
                    order by received_date asc, created_at asc, id asc
                loop
                    exit when v_remaining <= 0;
                    v_take := least(v_remaining, case when v_orig.transaction_type = 'cash_to_bank' then v_holding.cash_held else v_holding.bank_held end);

                    update public.custody_holdings
                    set
                        cash_held = case when v_orig.transaction_type = 'cash_to_bank' then round((cash_held - v_take)::numeric, 2) else round((cash_held + v_take)::numeric, 2) end,
                        bank_held = case when v_orig.transaction_type = 'cash_to_bank' then round((bank_held + v_take)::numeric, 2) else round((bank_held - v_take)::numeric, 2) end,
                        updated_at = now()
                    where id = v_holding.id and user_id = v_user_id;

                    v_new_allocs := v_new_allocs || jsonb_build_array(jsonb_build_object('holding_id', v_holding.id, 'person_id', v_holding.person_id, 'amount', v_take));
                    if jsonb_array_length(v_new_allocs) = 1 then
                        v_tx_person_id := v_holding.person_id;
                        v_tx_holding_id := v_holding.id;
                    else
                        v_tx_person_id := null;
                        v_tx_holding_id := null;
                    end if;
                    v_remaining := round((v_remaining - v_take)::numeric, 2);
                end loop;
            end if;

            update public.custody_transactions
            set
                person_id = v_tx_person_id,
                holding_id = v_tx_holding_id,
                amount = v_new_amount,
                transaction_date = v_new_date,
                allocation_details = v_new_allocs,
                notes = case when p_notes is null then notes else nullif(trim(p_notes), '') end
            where id = v_orig.id and user_id = v_user_id
            returning * into v_orig;
        end if;
    end if;

    v_after := to_jsonb(v_orig);
    insert into public.custody_audit_logs (user_id, action, entity_type, transaction_id, before_data, after_data)
    values (v_user_id, 'edit', v_orig.transaction_type, v_orig.id, v_before, v_after);

    return jsonb_build_object('transaction', v_after, 'source_kind', 'custody_tx');
end;
$$;

revoke all on function public.custody_edit_transaction(uuid, text, uuid, numeric, numeric, date, text, uuid, text, text, text, text) from public;
grant execute on function public.custody_edit_transaction(uuid, text, uuid, numeric, numeric, date, text, uuid, text, text, text, text) to authenticated;

create or replace function public.custody_delete_transaction(
    p_transaction_id uuid,
    p_source_kind text default 'custody_tx',
    p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_orig public.custody_transactions%rowtype;
    v_holding public.custody_holdings%rowtype;
    v_loan public.custody_loans%rowtype;
    v_repay public.custody_repayments%rowtype;
    v_spend_tx public.transactions%rowtype;
    v_acct public.accounts%rowtype;
    v_alloc jsonb;
    v_alloc_hid uuid;
    v_alloc_amt numeric(12, 2);
    v_before jsonb;
    v_reverted_legacy boolean := false;
    v_next_returned numeric(12, 2);
    v_next_repaid numeric(12, 2);
    v_next_interest numeric(12, 2);
    v_total_restore numeric(12, 2);
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    -- PATH A: BORROWED SPENDING EXPENSE
    if coalesce(p_source_kind, 'custody_tx') = 'spendly_borrowed' then
        select * into v_spend_tx
        from public.transactions
        where id = p_transaction_id
          and user_id = v_user_id
          and type = 'expense'
          and funding_source = 'borrowed'
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Borrowed expense record not found.';
        end if;

        v_before := to_jsonb(v_spend_tx);
        perform public.delete_expense_with_restore(v_spend_tx.id);

        insert into public.custody_audit_logs (user_id, action, entity_type, transaction_id, before_data, reason)
        values (v_user_id, 'delete', 'borrowed_spending', v_spend_tx.id, v_before, nullif(trim(coalesce(p_reason, '')), ''));

        return jsonb_build_object('deleted_id', v_spend_tx.id, 'source_kind', 'spendly_borrowed');
    end if;

    -- PATH B: CUSTODY TRANSACTIONS
    select * into v_orig
    from public.custody_transactions
    where id = p_transaction_id and user_id = v_user_id
    for update;

    if not found then
        raise exception using errcode = 'P0001', message = 'Custody transaction not found.';
    end if;

    if v_orig.is_reversed or v_orig.transaction_type in ('reversal', 'adjustment') then
        raise exception using errcode = 'P0001', message = 'Reversed or audit reversal records cannot be deleted.';
    end if;

    if exists (select 1 from public.custody_transactions where reversed_transaction_id = v_orig.id) then
        raise exception using errcode = 'P0001', message = 'Cannot delete a transaction referenced by a reversal audit entry.';
    end if;

    v_before := to_jsonb(v_orig);

    if v_orig.transaction_type = 'money_received' then
        select * into v_holding from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Holding record not found.';
        end if;

        if v_holding.returned_amount > 0 or exists (
            select 1 from public.custody_transactions
            where holding_id = v_holding.id and id <> v_orig.id and not is_reversed
        ) or exists (
            select 1 from public.custody_transactions
            where user_id = v_user_id
              and transaction_type in ('cash_to_bank', 'bank_to_cash')
              and not is_reversed
              and allocation_details @> jsonb_build_array(jsonb_build_object('holding_id', v_holding.id))
        ) then
            raise exception using errcode = 'P0001', message = 'Cannot delete this receipt because dependent returns or Custody Cash/Bank transfers exist. Delete the dependent transactions first.';
        end if;

        if exists (select 1 from public.custody_transactions where holding_id = v_holding.id and id <> v_orig.id) then
            raise exception using errcode = 'P0001', message = 'Cannot delete this receipt while linked audit transactions still reference it.';
        end if;

        -- Only revert personal account if this was a legacy receipt created with a linked account_id
        if v_orig.account_id is not null then
            select * into v_acct from public.accounts
            where id = v_orig.account_id and user_id = v_user_id for update;

            if found and round(coalesce(v_acct.balance, 0)::numeric, 2) >= v_orig.amount then
                update public.accounts
                set balance = round((balance - v_orig.amount)::numeric, 2), updated_at = now()
                where id = v_acct.id and user_id = v_user_id;
                v_reverted_legacy := true;
            elsif found then
                raise exception using errcode = 'P0001', message = 'Insufficient personal Cash/Bank balance to delete this legacy custody receipt.';
            end if;
        end if;

        delete from public.custody_transactions where id = v_orig.id and user_id = v_user_id;
        delete from public.custody_holdings where id = v_holding.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'money_returned' then
        select * into v_holding from public.custody_holdings
        where id = v_orig.holding_id and user_id = v_user_id for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Linked holding not found or reversed.';
        end if;

        if v_orig.account_id is not null then
            select * into v_acct from public.accounts
            where id = v_orig.account_id and user_id = v_user_id for update;

            if found then
                update public.accounts
                set balance = round((balance + v_orig.amount)::numeric, 2), updated_at = now()
                where id = v_acct.id and user_id = v_user_id;
                v_reverted_legacy := true;
            end if;
        end if;

        v_next_returned := greatest(0, round((v_holding.returned_amount - v_orig.amount)::numeric, 2));

        update public.custody_holdings
        set
            returned_amount = v_next_returned,
            cash_held = case when v_orig.storage_location = 'cash' then round((cash_held + v_orig.amount)::numeric, 2) else cash_held end,
            bank_held = case when v_orig.storage_location = 'bank' then round((bank_held + v_orig.amount)::numeric, 2) else bank_held end,
            status = case when v_next_returned <= 0 then 'active' else 'partially_returned' end,
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

        delete from public.custody_transactions where id = v_orig.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'money_borrowed' then
        select * into v_loan from public.custody_loans
        where id = v_orig.loan_id and user_id = v_user_id for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Loan record not found.';
        end if;

        if v_loan.repaid_amount > 0 or v_loan.interest_paid > 0 or exists (
            select 1 from public.custody_repayments where loan_id = v_loan.id and not is_reversed
        ) then
            raise exception using errcode = 'P0001', message = 'Cannot delete this borrowed loan because repayment transaction(s) depend on it. Delete the loan repayments first.';
        end if;

        if v_loan.amount_spent > 0 or exists (
            select 1 from public.transactions where custody_loan_id = v_loan.id and funding_source = 'borrowed'
        ) then
            raise exception using errcode = 'P0001', message = 'Cannot delete this borrowed loan because Spendly expense(s) depend on it. Delete those borrowed-funds expenses first.';
        end if;

        if exists (select 1 from public.custody_transactions where loan_id = v_loan.id and id <> v_orig.id) or exists (select 1 from public.custody_repayments where loan_id = v_loan.id) then
            raise exception using errcode = 'P0001', message = 'Cannot delete this loan while linked audit records still reference it.';
        end if;

        select * into v_acct from public.accounts
        where id = coalesce(v_loan.account_id, v_orig.account_id) and user_id = v_user_id for update;

        if not found or round(coalesce(v_acct.balance, 0)::numeric, 2) < v_orig.amount then
            raise exception using errcode = 'P0001', message = 'Insufficient personal Cash/Bank balance to delete this borrowed loan.';
        end if;

        update public.accounts
        set balance = round((balance - v_orig.amount)::numeric, 2), updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        delete from public.custody_transactions where id = v_orig.id and user_id = v_user_id;
        delete from public.custody_loans where id = v_loan.id and user_id = v_user_id;

    elsif v_orig.transaction_type in ('loan_repayment', 'interest_payment') then
        if v_orig.repayment_id is null then
            raise exception using errcode = 'P0001', message = 'Linked loan repayment record was not found.';
        end if;

        select * into v_repay from public.custody_repayments
        where id = v_orig.repayment_id and user_id = v_user_id for update;

        if not found or v_repay.is_reversed then
            raise exception using errcode = 'P0001', message = 'Loan repayment record not found or already reversed.';
        end if;

        if v_orig.transaction_type = 'interest_payment' and v_repay.principal_paid > 0 then
            raise exception using errcode = 'P0001', message = 'This interest entry is paired with a Loan Repayment. Edit or delete the Loan Repayment record instead.';
        end if;

        select * into v_loan from public.custody_loans
        where id = v_repay.loan_id and user_id = v_user_id for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Linked loan not found.';
        end if;

        select * into v_acct from public.accounts
        where id = v_repay.account_id and user_id = v_user_id for update;

        v_total_restore := round((v_repay.principal_paid + v_repay.interest_paid)::numeric, 2);
        if found and v_total_restore > 0 then
            update public.accounts
            set balance = round((balance + v_total_restore)::numeric, 2), updated_at = now()
            where id = v_acct.id and user_id = v_user_id;
        end if;

        v_next_repaid := greatest(0, round((v_loan.repaid_amount - v_repay.principal_paid)::numeric, 2));
        v_next_interest := greatest(0, round((v_loan.interest_paid - v_repay.interest_paid)::numeric, 2));

        update public.custody_loans
        set
            repaid_amount = v_next_repaid,
            interest_paid = v_next_interest,
            status = case
                when v_next_repaid >= v_loan.principal_amount then 'fully_repaid'
                when v_next_repaid > 0 or v_next_interest > 0 then 'partially_repaid'
                else 'active'
            end,
            updated_at = now()
        where id = v_loan.id and user_id = v_user_id;

        if v_repay.linked_interest_tx_id is not null then
            delete from public.transactions where id = v_repay.linked_interest_tx_id and user_id = v_user_id;
        end if;

        delete from public.custody_transactions where repayment_id = v_repay.id and user_id = v_user_id;
        delete from public.custody_repayments where id = v_repay.id and user_id = v_user_id;

    elsif v_orig.transaction_type in ('cash_to_bank', 'bank_to_cash') then
        if v_orig.allocation_details is not null and jsonb_typeof(v_orig.allocation_details) = 'array' then
            for v_alloc in select value from jsonb_array_elements(v_orig.allocation_details)
            loop
                v_alloc_hid := (v_alloc->>'holding_id')::uuid;
                v_alloc_amt := round(coalesce((v_alloc->>'amount')::numeric, 0)::numeric, 2);

                select * into v_holding from public.custody_holdings
                where id = v_alloc_hid and user_id = v_user_id for update;

                if not found then
                    raise exception using errcode = 'P0001', message = 'Referenced holding not found for deleting transfer.';
                end if;
                if v_orig.transaction_type = 'cash_to_bank' and v_holding.bank_held < v_alloc_amt then
                    raise exception using errcode = 'P0001', message = 'Cannot delete transfer because shifted Bank funds were already returned or moved. Delete dependent transactions first.';
                end if;
                if v_orig.transaction_type = 'bank_to_cash' and v_holding.cash_held < v_alloc_amt then
                    raise exception using errcode = 'P0001', message = 'Cannot delete transfer because shifted Cash funds were already returned or moved. Delete dependent transactions first.';
                end if;

                update public.custody_holdings
                set
                    cash_held = case when v_orig.transaction_type = 'cash_to_bank' then round((cash_held + v_alloc_amt)::numeric, 2) else round((cash_held - v_alloc_amt)::numeric, 2) end,
                    bank_held = case when v_orig.transaction_type = 'cash_to_bank' then round((bank_held - v_alloc_amt)::numeric, 2) else round((bank_held + v_alloc_amt)::numeric, 2) end,
                    updated_at = now()
                where id = v_holding.id and user_id = v_user_id;
            end loop;
        end if;

        delete from public.custody_transactions where id = v_orig.id and user_id = v_user_id;
    end if;

    insert into public.custody_audit_logs (user_id, action, entity_type, transaction_id, before_data, after_data, reason)
    values (
        v_user_id,
        'delete',
        v_orig.transaction_type,
        v_orig.id,
        v_before,
        case when v_reverted_legacy then jsonb_build_object('reverted_legacy_account', true) else null end,
        nullif(trim(coalesce(p_reason, '')), '')
    );

    return jsonb_build_object('deleted_id', v_orig.id, 'source_kind', 'custody_tx');
end;
$$;

revoke all on function public.custody_delete_transaction(uuid, text, text) from public;
grant execute on function public.custody_delete_transaction(uuid, text, text) to authenticated;

-- =========================================================
-- 12. EXTEND CALENDAR EVENTS TYPES FOR OPTIONAL CUSTODY REMINDERS
-- =========================================================
do $$
declare
    v_cal_rec record;
begin
    if to_regclass('public.calendar_events') is not null then
        for v_cal_rec in
            select conname
            from pg_constraint
            where conrelid = 'public.calendar_events'::regclass
              and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%event_type%'
        loop
            execute format('alter table public.calendar_events drop constraint %I', v_cal_rec.conname);
        end loop;

        alter table public.calendar_events
            add constraint calendar_events_type_check check (
                event_type in (
                    'income',
                    'expense',
                    'lending',
                    'expected_lending_return',
                    'borrowing_repayment',
                    'savings_contribution',
                    'custody_return',
                    'custody_loan_repayment',
                    'bill_reminder',
                    'custom_reminder'
                )
            );
    end if;
end $$;

-- =========================================================
-- 13. LEDGER-VERIFIED IDEMPOTENT LEGACY BALANCE REPAIR
-- Safely checks audit logs & custody transactions and reverses any
-- pre-separation Custody Money Received addition to personal Cash/Bank
-- at most once (never runs twice; preserves unrelated transactions).
-- =========================================================
do $$
declare
    v_del record;
    v_tx record;
    v_acct public.accounts%rowtype;
    v_amt numeric(12, 2);
    v_ret_offset numeric(12, 2);
    v_net_deduct numeric(12, 2);
    v_holding_id uuid;
    v_acct_id uuid;
    v_after_bal numeric(12, 2);
begin
    -- A. Already-deleted legacy Money Received entries (e.g., deleted before legacy-account cleanup)
    for v_del in
        select l.*
        from public.custody_audit_logs l
        where l.action = 'delete'
          and l.entity_type = 'money_received'
          and nullif(l.before_data->>'account_id', '') is not null
          and coalesce(l.after_data->>'reverted_legacy_account', 'false') <> 'true'
          and not exists (
              select 1
              from public.custody_audit_logs r
              where r.user_id = l.user_id
                and r.action in ('repair', 'reverse')
                and r.transaction_id = l.transaction_id
          )
    loop
        v_acct_id := (v_del.before_data->>'account_id')::uuid;
        v_holding_id := nullif(v_del.before_data->>'holding_id', '')::uuid;
        v_amt := round(coalesce((v_del.before_data->>'amount')::numeric, 0)::numeric, 2);

        v_ret_offset := 0;
        if v_holding_id is not null then
            select coalesce(sum(round(coalesce((a.before_data->>'amount')::numeric, 0)::numeric, 2)), 0)
            into v_ret_offset
            from public.custody_audit_logs a
            where a.user_id = v_del.user_id
              and a.action = 'delete'
              and a.entity_type = 'money_returned'
              and nullif(a.before_data->>'holding_id', '')::uuid = v_holding_id
              and nullif(a.before_data->>'account_id', '')::uuid = v_acct_id
              and coalesce(a.after_data->>'reverted_legacy_account', 'false') = 'true';
        end if;

        v_net_deduct := greatest(0, round((v_amt - coalesce(v_ret_offset, 0))::numeric, 2));
        if v_net_deduct > 0 then
            select * into v_acct
            from public.accounts
            where id = v_acct_id and user_id = v_del.user_id
            for update;

            if found and round(coalesce(v_acct.balance, 0)::numeric, 2) >= v_net_deduct then
                v_after_bal := round((v_acct.balance - v_net_deduct)::numeric, 2);

                update public.accounts
                set balance = v_after_bal,
                    updated_at = now()
                where id = v_acct.id and user_id = v_del.user_id;

                insert into public.custody_audit_logs (
                    user_id,
                    action,
                    entity_type,
                    transaction_id,
                    before_data,
                    after_data,
                    reason
                )
                values (
                    v_del.user_id,
                    'repair',
                    'legacy_balance_repair',
                    v_del.transaction_id,
                    jsonb_build_object(
                        'account_id', v_acct.id,
                        'account_type', v_acct.account_type,
                        'balance_before', v_acct.balance,
                        'source_tx_id', v_del.transaction_id
                    ),
                    jsonb_build_object(
                        'account_id', v_acct.id,
                        'account_type', v_acct.account_type,
                        'balance_after', v_after_bal,
                        'deducted', v_net_deduct
                    ),
                    'Repaired personal ' || initcap(v_acct.account_type) || ' balance from pre-separation Custody Money Received entry'
                );
            end if;
        end if;
    end loop;

    -- B. Any still-active legacy Money Held entries carrying account_id IS NOT NULL
    for v_tx in
        select t.*
        from public.custody_transactions t
        where t.transaction_type = 'money_received'
          and not t.is_reversed
          and t.account_id is not null
          and not exists (
              select 1
              from public.custody_audit_logs r
              where r.user_id = t.user_id
                and r.action = 'repair'
                and r.transaction_id = t.id
          )
    loop
        select coalesce(sum(rt.amount), 0)
        into v_ret_offset
        from public.custody_transactions rt
        where rt.user_id = v_tx.user_id
          and rt.holding_id = v_tx.holding_id
          and rt.transaction_type = 'money_returned'
          and not rt.is_reversed
          and rt.account_id = v_tx.account_id;

        v_net_deduct := greatest(0, round((v_tx.amount - coalesce(v_ret_offset, 0))::numeric, 2));

        if v_net_deduct > 0 then
            select * into v_acct
            from public.accounts
            where id = v_tx.account_id and user_id = v_tx.user_id
            for update;

            if found and round(coalesce(v_acct.balance, 0)::numeric, 2) >= v_net_deduct then
                v_after_bal := round((v_acct.balance - v_net_deduct)::numeric, 2);

                update public.accounts
                set balance = v_after_bal,
                    updated_at = now()
                where id = v_acct.id and user_id = v_tx.user_id;

                update public.custody_transactions
                set account_id = null,
                    destination_account_id = null
                where holding_id = v_tx.holding_id
                  and user_id = v_tx.user_id
                  and transaction_type in ('money_received', 'money_returned', 'cash_to_bank', 'bank_to_cash');

                update public.custody_holdings
                set destination_account_id = null
                where id = v_tx.holding_id
                  and user_id = v_tx.user_id;

                insert into public.custody_audit_logs (
                    user_id,
                    action,
                    entity_type,
                    transaction_id,
                    before_data,
                    after_data,
                    reason
                )
                values (
                    v_tx.user_id,
                    'repair',
                    'legacy_balance_repair',
                    v_tx.id,
                    jsonb_build_object(
                        'account_id', v_acct.id,
                        'account_type', v_acct.account_type,
                        'balance_before', v_acct.balance
                    ),
                    jsonb_build_object(
                        'account_id', v_acct.id,
                        'account_type', v_acct.account_type,
                        'balance_after', v_after_bal,
                        'deducted', v_net_deduct
                    ),
                    'Detached active Custody holding from personal ' || initcap(v_acct.account_type) || ' balance'
                );
            end if;
        end if;
    end loop;
end $$;

notify pgrst, 'reload schema';