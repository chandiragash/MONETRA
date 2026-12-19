-- MONETRA Automatic Savings Fallback on Expense Creation + Atomic Breakdown Ledger

-- 1. Extend transactions table with deduction breakdown & idempotency key
alter table public.transactions
    add column if not exists available_deducted numeric(12, 2),
    add column if not exists savings_deducted numeric(12, 2) not null default 0,
    add column if not exists deduction_breakdown jsonb,
    add column if not exists client_request_id uuid;

create unique index if not exists transactions_user_client_req_uidx
    on public.transactions (user_id, client_request_id)
    where client_request_id is not null;

-- 2. Atomic RPC: Create Expense with Automatic Savings Fallback
-- Priority: Available to Spend first -> Remaining from Savings -> Reject if combined balance < amount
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
    p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_existing public.transactions%rowtype;
    v_bank_bal numeric(12, 2) := 0;
    v_cash_bal numeric(12, 2) := 0;
    v_total_money numeric(12, 2) := 0;
    v_total_savings numeric(12, 2) := 0;
    v_total_custody numeric(12, 2) := 0;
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

    -- Idempotent duplicate prevention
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

    if p_account_type in ('cash', 'bank') then
        -- Ensure account rows exist
        insert into public.accounts (user_id, account_type, balance)
        values
            (v_user_id, 'bank', 0),
            (v_user_id, 'cash', 0)
        on conflict (user_id, account_type) do nothing;

        -- Lock accounts deterministically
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

        -- Lock active savings goals deterministically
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

        -- Deduct custody liability if Custody module tables exist
        if to_regclass('public.custody_holdings') is not null then
            select coalesce(sum(cash_held + bank_held), 0)
            into v_total_custody
            from public.custody_holdings
            where user_id = v_user_id
              and status in ('active', 'partially_returned', 'overdue');
        end if;
        v_total_custody := round(coalesce(v_total_custody, 0)::numeric, 2);

        v_available_to_spend := greatest(0, round((v_total_money - v_total_savings - v_total_custody)::numeric, 2));
        v_combined_balance := round((v_available_to_spend + v_total_savings)::numeric, 2);

        -- Reject if combined balance cannot cover the expense (zero partial deductions)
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

        -- Priority 1: Available to Spend; Priority 2: Automatic Savings Fallback
        v_available_deducted := least(p_amount, v_available_to_spend);
        v_savings_deducted := round((p_amount - v_available_deducted)::numeric, 2);
        v_remaining_available := round((v_available_to_spend - v_available_deducted)::numeric, 2);
        v_remaining_savings := round((v_total_savings - v_savings_deducted)::numeric, 2);

        -- Deduct selected account first, spilling only shortfall to the other account so neither goes negative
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

        -- Deduct remaining shortfall automatically from Savings Goals (Low priority first so critical goals are last)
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

    -- Record entire expense as ONE single transaction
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
        client_request_id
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
        p_client_request_id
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

grant execute on function public.create_expense_with_savings_fallback(
    text,
    text,
    numeric,
    text,
    text,
    date,
    text,
    text,
    uuid,
    uuid
) to authenticated;

-- 3. Atomic RPC: Delete Expense and Restore Accounts + Any Auto-Deducted Savings
create or replace function public.delete_expense_with_restore(p_expense_id uuid)
returns void
language plpgsql
security invoker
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

grant execute on function public.delete_expense_with_restore(uuid) to authenticated;

notify pgrst, 'reload schema';
