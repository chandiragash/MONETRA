-- MONETRA Account <-> Cash Conversion Module: account_conversions + atomic RPC

-- 1. Account Conversions Audit Ledger
create table if not exists public.account_conversions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    reference_code text not null,
    client_request_id uuid not null,
    conversion_type text not null check (conversion_type in ('account_to_cash', 'cash_to_account')),
    from_account text not null check (from_account in ('bank', 'cash')),
    to_account text not null check (to_account in ('cash', 'bank')),
    check (from_account <> to_account),
    entry_mode text not null default 'internal_conversion' check (
        entry_mode in ('internal_conversion', 'real_world_tracking')
    ),
    real_world_type text check (real_world_type in ('cash_withdrawal', 'cash_deposit')),
    amount numeric(12, 2) not null check (amount > 0),
    from_previous_balance numeric(12, 2) not null check (from_previous_balance >= 0),
    from_updated_balance numeric(12, 2) not null check (from_updated_balance >= 0),
    to_previous_balance numeric(12, 2) not null check (to_previous_balance >= 0),
    to_updated_balance numeric(12, 2) not null check (to_updated_balance >= 0),
    notes text,
    status text not null default 'completed' check (status in ('completed', 'failed')),
    linked_transaction_id uuid references public.transactions(id) on delete set null,
    converted_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    unique (user_id, client_request_id)
);

create index if not exists account_conversions_user_date_idx
    on public.account_conversions (user_id, converted_at desc);

create index if not exists account_conversions_user_type_idx
    on public.account_conversions (user_id, conversion_type, converted_at desc);

alter table public.account_conversions enable row level security;
grant select, insert on table public.account_conversions to authenticated;

drop policy if exists "Users can view their own conversions" on public.account_conversions;
create policy "Users can view their own conversions"
    on public.account_conversions for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own conversions" on public.account_conversions;
create policy "Users can insert their own conversions"
    on public.account_conversions for insert to authenticated
    with check (auth.uid() = user_id);

-- 2. Atomic Conversion Function (locks rows, validates balance, updates both accounts, logs conversion + transfer)
create or replace function public.execute_account_cash_conversion(
    p_direction text,
    p_amount numeric,
    p_entry_mode text default 'internal_conversion',
    p_real_world_type text default null,
    p_notes text default null,
    p_client_request_id uuid default gen_random_uuid(),
    p_transaction_date date default current_date
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.account_conversions%rowtype;
    v_from_acct text;
    v_to_acct text;
    v_real_world_type text;
    v_bank_bal numeric(12, 2) := 0;
    v_cash_bal numeric(12, 2) := 0;
    v_from_prev numeric(12, 2);
    v_to_prev numeric(12, 2);
    v_from_updated numeric(12, 2);
    v_to_updated numeric(12, 2);
    v_tx_id uuid;
    v_tx_title text;
    v_tx_category text;
    v_tx_desc text;
    v_ref_code text;
    v_inserted public.account_conversions%rowtype;
begin
    if v_user_id is null then
        raise exception using errcode = '42501', message = 'Authentication required.';
    end if;

    if p_amount is null or p_amount <= 0 then
        raise exception using errcode = '22023', message = 'Conversion amount must be greater than zero.';
    end if;

    if p_direction not in ('account_to_cash', 'cash_to_account') then
        raise exception using errcode = '22023', message = 'Invalid conversion direction.';
    end if;

    if p_entry_mode not in ('internal_conversion', 'real_world_tracking') then
        raise exception using errcode = '22023', message = 'Invalid conversion tracking mode.';
    end if;

    -- Idempotent duplicate prevention
    if p_client_request_id is not null then
        select *
        into v_existing
        from public.account_conversions
        where user_id = v_user_id
          and client_request_id = p_client_request_id
        limit 1;

        if found then
            return jsonb_build_object(
                'duplicate', true,
                'conversion', to_jsonb(v_existing)
            );
        end if;
    end if;

    v_from_acct := case when p_direction = 'account_to_cash' then 'bank' else 'cash' end;
    v_to_acct := case when p_direction = 'account_to_cash' then 'cash' else 'bank' end;

    if p_entry_mode = 'real_world_tracking' then
        v_real_world_type := case
            when p_real_world_type in ('cash_withdrawal', 'cash_deposit') then p_real_world_type
            when p_direction = 'account_to_cash' then 'cash_withdrawal'
            else 'cash_deposit'
        end;
    else
        v_real_world_type := null;
    end if;

    -- Ensure both account rows exist for this user
    insert into public.accounts (user_id, account_type, balance)
    values
        (v_user_id, 'bank', 0),
        (v_user_id, 'cash', 0)
    on conflict (user_id, account_type) do nothing;

    -- Lock both rows deterministically to avoid race conditions or deadlocks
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

    v_from_prev := case when v_from_acct = 'bank' then v_bank_bal else v_cash_bal end;
    v_to_prev := case when v_to_acct = 'bank' then v_bank_bal else v_cash_bal end;

    if v_from_prev < p_amount then
        raise exception using
            errcode = 'P0001',
            message = format(
                'Insufficient %s balance. Available balance is %s.',
                case when v_from_acct = 'bank' then 'Account' else 'Cash' end,
                to_char(v_from_prev, 'FM999999990.00')
            );
    end if;

    v_from_updated := round((v_from_prev - p_amount)::numeric, 2);
    v_to_updated := round((v_to_prev + p_amount)::numeric, 2);

    if v_from_updated < 0 or v_to_updated < 0 then
        raise exception using errcode = 'P0001', message = 'Conversion would result in a negative balance.';
    end if;

    update public.accounts
    set balance = v_from_updated, updated_at = now()
    where user_id = v_user_id and account_type = v_from_acct;

    update public.accounts
    set balance = v_to_updated, updated_at = now()
    where user_id = v_user_id and account_type = v_to_acct;

    if p_entry_mode = 'real_world_tracking' then
        v_tx_title := case
            when p_direction = 'account_to_cash' then 'Cash Withdrawal (Account to Cash)'
            else 'Cash Deposit (Cash to Account)'
        end;
        v_tx_category := 'Cash Movement';
    else
        v_tx_title := case
            when p_direction = 'account_to_cash' then 'Internal Conversion: Account to Cash'
            else 'Internal Conversion: Cash to Account'
        end;
        v_tx_category := 'Internal Transfer';
    end if;

    v_tx_desc := nullif(trim(coalesce(p_notes, '')), '');

    insert into public.transactions (
        user_id,
        title,
        category,
        amount,
        type,
        payment_method,
        account_type,
        transaction_date,
        description
    )
    values (
        v_user_id,
        v_tx_title,
        v_tx_category,
        p_amount,
        'transfer',
        case when v_from_acct = 'bank' then 'bank_transfer' else 'cash' end,
        v_from_acct,
        coalesce(p_transaction_date, current_date),
        v_tx_desc
    )
    returning id into v_tx_id;

    v_ref_code := 'CONV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

    insert into public.account_conversions (
        user_id,
        reference_code,
        client_request_id,
        conversion_type,
        from_account,
        to_account,
        entry_mode,
        real_world_type,
        amount,
        from_previous_balance,
        from_updated_balance,
        to_previous_balance,
        to_updated_balance,
        notes,
        status,
        linked_transaction_id
    )
    values (
        v_user_id,
        v_ref_code,
        coalesce(p_client_request_id, gen_random_uuid()),
        p_direction,
        v_from_acct,
        v_to_acct,
        p_entry_mode,
        v_real_world_type,
        p_amount,
        v_from_prev,
        v_from_updated,
        v_to_prev,
        v_to_updated,
        v_tx_desc,
        'completed',
        v_tx_id
    )
    returning * into v_inserted;

    return jsonb_build_object(
        'duplicate', false,
        'conversion', to_jsonb(v_inserted)
    );
end;
$$;

grant execute on function public.execute_account_cash_conversion(
    text,
    numeric,
    text,
    text,
    text,
    uuid,
    date
) to authenticated;

-- Reload PostgREST schema cache so the table and RPC are immediately callable
notify pgrst, 'reload schema';
