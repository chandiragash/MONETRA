-- MONETRA Custody Module (Money Held for Others)
-- Tables: custody_people, custody_holdings, custody_transactions
-- Atomic SECURITY DEFINER RPCs: receive, return, cash_to_bank, bank_to_cash, reverse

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
-- 4. ATOMIC RPC: RECEIVE MONEY
-- =========================================================
create or replace function public.custody_receive_money(
    p_person_id uuid,
    p_amount numeric,
    p_received_date date default current_date,
    p_storage_location text default 'cash',
    p_account_id uuid default null,
    p_purpose text default null,
    p_expected_return_date date default null,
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

    -- Ensure Cash & Bank account rows exist for this user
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
            raise exception using errcode = 'P0001', message = 'Selected account does not match user ownership or storage location.';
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

    update public.accounts
    set balance = round((balance + v_amount)::numeric, 2),
        updated_at = now()
    where id = v_account.id
      and user_id = v_user_id;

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
        v_account.id,
        nullif(trim(coalesce(p_notes, '')), ''),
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
        v_account.id,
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

revoke all on function public.custody_receive_money(uuid, numeric, date, text, uuid, text, date, text, uuid) from public;
grant execute on function public.custody_receive_money(uuid, numeric, date, text, uuid, text, date, text, uuid) to authenticated;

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

    if p_account_id is not null then
        select *
        into v_account
        from public.accounts
        where id = p_account_id
          and user_id = v_user_id
          and account_type = p_storage_location
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Selected account does not match user ownership or return method.';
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

    if not found or round(coalesce(v_account.balance, 0)::numeric, 2) < v_amount then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Insufficient physical %s account balance to return %s.',
                case when p_storage_location = 'cash' then 'Cash' else 'Bank' end,
                to_char(v_amount, 'FM999999990.00')
            );
    end if;

    update public.accounts
    set balance = round((balance - v_amount)::numeric, 2),
        updated_at = now()
    where id = v_account.id
      and user_id = v_user_id;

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
        v_account.id,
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

    -- Ensure both Cash & Bank account rows exist
    insert into public.accounts (user_id, account_type, balance)
    values
        (v_user_id, 'cash', 0),
        (v_user_id, 'bank', 0)
    on conflict (user_id, account_type) do nothing;

    -- Lock Cash & Bank deterministically (alphabetical order: bank then cash)
    perform 1
    from public.accounts
    where user_id = v_user_id
      and account_type in ('bank', 'cash')
    order by account_type
    for update;

    select *
    into v_from_acct
    from public.accounts
    where user_id = v_user_id
      and account_type = v_from_loc
    limit 1;

    if p_target_account_id is not null then
        select *
        into v_to_acct
        from public.accounts
        where id = p_target_account_id
          and user_id = v_user_id
          and account_type = v_to_loc
        limit 1;

        if not found then
            raise exception using errcode = 'P0001', message = 'Destination account does not match user ownership or transfer direction.';
        end if;
    else
        select *
        into v_to_acct
        from public.accounts
        where user_id = v_user_id
          and account_type = v_to_loc
        limit 1;
    end if;

    if round(coalesce(v_from_acct.balance, 0)::numeric, 2) < v_amount then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Insufficient physical %s account balance (%s available).',
                case when v_from_loc = 'cash' then 'Cash' else 'Bank' end,
                to_char(coalesce(v_from_acct.balance, 0), 'FM999999990.00')
            );
    end if;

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
            destination_account_id = case when p_direction = 'cash_to_bank' then v_to_acct.id else destination_account_id end,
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

    update public.accounts
    set balance = round((balance - v_amount)::numeric, 2),
        updated_at = now()
    where id = v_from_acct.id
      and user_id = v_user_id;

    update public.accounts
    set balance = round((balance + v_amount)::numeric, 2),
        updated_at = now()
    where id = v_to_acct.id
      and user_id = v_user_id;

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
        v_from_acct.id,
        v_to_acct.id,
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

-- =========================================================
-- 7. ATOMIC RPC: REVERSE INCORRECT TRANSACTION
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

    if v_orig.transaction_type in ('reversal', 'adjustment') then
        raise exception using errcode = 'P0001', message = 'Reversal or adjustment entries cannot be reversed again.';
    end if;

    if v_orig.transaction_type = 'money_received' then
        select *
        into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id
          and user_id = v_user_id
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

        select *
        into v_acct
        from public.accounts
        where id = v_orig.account_id
          and user_id = v_user_id
        for update;

        if not found or coalesce(v_acct.balance, 0) < v_orig.amount then
            raise exception using errcode = 'P0001', message = 'Insufficient account balance to reverse this custody receipt.';
        end if;

        update public.accounts
        set balance = round((balance - v_orig.amount)::numeric, 2),
            updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        update public.custody_holdings
        set
            cash_held = 0,
            bank_held = 0,
            status = 'reversed',
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

    elsif v_orig.transaction_type = 'money_returned' then
        select *
        into v_holding
        from public.custody_holdings
        where id = v_orig.holding_id
          and user_id = v_user_id
        for update;

        if not found or v_holding.status = 'reversed' then
            raise exception using errcode = 'P0001', message = 'Holding not found or already reversed.';
        end if;

        select *
        into v_acct
        from public.accounts
        where id = v_orig.account_id
          and user_id = v_user_id
        for update;

        if not found then
            raise exception using errcode = 'P0001', message = 'Linked account no longer exists.';
        end if;

        update public.accounts
        set balance = round((balance + v_orig.amount)::numeric, 2),
            updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        update public.custody_holdings
        set
            returned_amount = round((returned_amount - v_orig.amount)::numeric, 2),
            cash_held = case
                when v_orig.storage_location = 'cash' then round((cash_held + v_orig.amount)::numeric, 2)
                else cash_held
            end,
            bank_held = case
                when v_orig.storage_location = 'bank' then round((bank_held + v_orig.amount)::numeric, 2)
                else bank_held
            end,
            status = case
                when round((returned_amount - v_orig.amount)::numeric, 2) <= 0 then 'active'
                else 'partially_returned'
            end,
            updated_at = now()
        where id = v_holding.id and user_id = v_user_id;

    elsif v_orig.transaction_type in ('cash_to_bank', 'bank_to_cash') then
        perform 1
        from public.accounts
        where user_id = v_user_id
          and id in (v_orig.account_id, v_orig.destination_account_id)
        order by account_type
        for update;

        select * into v_acct
        from public.accounts
        where id = v_orig.account_id and user_id = v_user_id;

        select * into v_dest_acct
        from public.accounts
        where id = v_orig.destination_account_id and user_id = v_user_id;

        if not found or v_acct.id is null or coalesce(v_dest_acct.balance, 0) < v_orig.amount then
            raise exception using errcode = 'P0001', message = 'Insufficient destination account balance to reverse this transfer.';
        end if;

        if v_orig.allocation_details is not null and jsonb_typeof(v_orig.allocation_details) = 'array' then
            for v_alloc in
                select value from jsonb_array_elements(v_orig.allocation_details)
            loop
                v_alloc_hid := (v_alloc->>'holding_id')::uuid;
                v_alloc_amt := round(coalesce((v_alloc->>'amount')::numeric, 0)::numeric, 2);

                select *
                into v_holding
                from public.custody_holdings
                where id = v_alloc_hid
                  and user_id = v_user_id
                for update;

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
                    cash_held = case
                        when v_orig.transaction_type = 'cash_to_bank' then round((cash_held + v_alloc_amt)::numeric, 2)
                        else round((cash_held - v_alloc_amt)::numeric, 2)
                    end,
                    bank_held = case
                        when v_orig.transaction_type = 'cash_to_bank' then round((bank_held - v_alloc_amt)::numeric, 2)
                        else round((bank_held + v_alloc_amt)::numeric, 2)
                    end,
                    updated_at = now()
                where id = v_holding.id and user_id = v_user_id;
            end loop;
        end if;

        update public.accounts
        set balance = round((balance + v_orig.amount)::numeric, 2),
            updated_at = now()
        where id = v_acct.id and user_id = v_user_id;

        update public.accounts
        set balance = round((balance - v_orig.amount)::numeric, 2),
            updated_at = now()
        where id = v_dest_acct.id and user_id = v_user_id;
    end if;

    update public.custody_transactions
    set is_reversed = true
    where id = v_orig.id
      and user_id = v_user_id;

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
        reversed_transaction_id,
        idempotency_key
    )
    values (
        v_user_id,
        v_orig.person_id,
        v_orig.holding_id,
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

    return jsonb_build_object(
        'duplicate', false,
        'reversed_transaction_id', v_orig.id,
        'transaction', to_jsonb(v_reversal_tx)
    );
end;
$$;

revoke all on function public.custody_reverse_transaction(uuid, text, date, uuid) from public;
grant execute on function public.custody_reverse_transaction(uuid, text, date, uuid) to authenticated;

notify pgrst, 'reload schema';
