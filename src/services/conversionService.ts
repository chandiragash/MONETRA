import { supabase } from './supabase';
import type { AccountRecord } from '../utils/financialCalculations';

export type ConversionDirection = 'account_to_cash' | 'cash_to_account';
export type ConversionEntryMode = 'internal_conversion' | 'real_world_tracking';
export type RealWorldCashType = 'cash_withdrawal' | 'cash_deposit';
export type ConversionStatus = 'completed' | 'failed';

export interface AccountConversionRow {
    id: string;
    user_id: string;
    reference_code: string;
    client_request_id: string;
    conversion_type: ConversionDirection;
    from_account: 'bank' | 'cash';
    to_account: 'cash' | 'bank';
    entry_mode: ConversionEntryMode;
    real_world_type: RealWorldCashType | null;
    amount: number;
    from_previous_balance: number;
    from_updated_balance: number;
    to_previous_balance: number;
    to_updated_balance: number;
    notes: string | null;
    status: ConversionStatus;
    linked_transaction_id: string | null;
    converted_at: string;
    created_at: string;
}

export interface ExecuteConversionInput {
    direction: ConversionDirection;
    amount: number;
    entryMode: ConversionEntryMode;
    notes?: string;
    clientRequestId: string;
    transactionDate?: string;
}

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === '42883' ||
        error.code === 'PGRST205' ||
        error.code === 'PGRST202' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table') ||
        msg.includes('could not find the function') ||
        msg.includes('schema cache')
    );
}

export async function fetchConversionPageData(userId: string): Promise<{
    accounts: AccountRecord[];
    conversions: AccountConversionRow[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [accRes, convRes] = await Promise.all([
        supabase.from('accounts').select('*').eq('user_id', userId),
        supabase
            .from('account_conversions')
            .select('*')
            .eq('user_id', userId)
            .order('converted_at', { ascending: false }),
    ]);

    const accMissing = isMissingRelation(accRes.error);
    const convMissing = isMissingRelation(convRes.error);

    const firstError =
        (!accMissing ? accRes.error?.message : null) ||
        (!convMissing ? convRes.error?.message : null) ||
        null;

    return {
        accounts: accMissing ? [] : ((accRes.data as AccountRecord[]) ?? []),
        conversions: convMissing ? [] : ((convRes.data as AccountConversionRow[]) ?? []),
        tablesMissing: convMissing,
        error: firstError,
    };
}

export async function executeAccountCashConversion(
    input: ExecuteConversionInput
): Promise<{
    conversion: AccountConversionRow | null;
    duplicate: boolean;
    tablesMissing: boolean;
    error: string | null;
}> {
    const roundedAmount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
        return {
            conversion: null,
            duplicate: false,
            tablesMissing: false,
            error: 'Please enter a valid positive conversion amount.',
        };
    }

    const realWorldType: RealWorldCashType | null =
        input.entryMode === 'real_world_tracking'
            ? input.direction === 'account_to_cash'
                ? 'cash_withdrawal'
                : 'cash_deposit'
            : null;

    const { data, error } = await supabase.rpc('execute_account_cash_conversion', {
        p_direction: input.direction,
        p_amount: roundedAmount,
        p_entry_mode: input.entryMode,
        p_real_world_type: realWorldType,
        p_notes: input.notes?.trim() || null,
        p_client_request_id: input.clientRequestId,
        p_transaction_date: input.transactionDate || new Date().toISOString().slice(0, 10),
    });

    if (error) {
        return {
            conversion: null,
            duplicate: false,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Conversion table/function is not created in Supabase yet. Run supabase/migrations/20261219_create_account_conversions.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as
        | { duplicate?: boolean; conversion?: AccountConversionRow }
        | null;

    return {
        conversion: payload?.conversion ?? null,
        duplicate: Boolean(payload?.duplicate),
        tablesMissing: false,
        error: null,
    };
}
