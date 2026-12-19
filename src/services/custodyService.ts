import { supabase } from './supabase';
import type { AccountKind, AccountRecord } from '../utils/financialCalculations';

export type CustodyHoldingStatus =
    | 'active'
    | 'partially_returned'
    | 'fully_returned'
    | 'overdue'
    | 'reversed';

export type CustodyTxType =
    | 'money_received'
    | 'money_returned'
    | 'cash_to_bank'
    | 'bank_to_cash'
    | 'adjustment'
    | 'reversal';

export type CustodyStorageLocation =
    | 'cash'
    | 'bank'
    | 'cash_to_bank'
    | 'bank_to_cash';

export interface CustodyPersonRow {
    id: string;
    user_id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    notes: string | null;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
}

export interface CustodyHoldingRow {
    id: string;
    user_id: string;
    person_id: string;
    original_amount: number;
    returned_amount: number;
    cash_held: number;
    bank_held: number;
    received_date: string;
    expected_return_date: string | null;
    purpose: string | null;
    status: CustodyHoldingStatus;
    destination_account_id: string | null;
    notes: string | null;
    idempotency_key: string | null;
    created_at: string;
    updated_at: string;
}

export interface CustodyTransactionRow {
    id: string;
    user_id: string;
    person_id: string | null;
    holding_id: string | null;
    transaction_type: CustodyTxType;
    amount: number;
    storage_location: CustodyStorageLocation;
    account_id: string | null;
    destination_account_id: string | null;
    transaction_date: string;
    notes: string | null;
    allocation_details?: { holding_id: string; person_id: string; amount: number }[] | null;
    reversed_transaction_id: string | null;
    is_reversed: boolean;
    idempotency_key: string;
    created_at: string;
}

export interface CustodyPersonInput {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
}

export interface ReceiveCustodyMoneyInput {
    personId: string;
    amount: number;
    receivedDate: string;
    storageLocation: AccountKind;
    accountId?: string | null;
    purpose?: string;
    expectedReturnDate?: string;
    notes?: string;
    idempotencyKey: string;
}

export interface ReturnCustodyMoneyInput {
    personId: string;
    holdingId: string;
    amount: number;
    returnDate: string;
    storageLocation: AccountKind;
    accountId?: string | null;
    notes?: string;
    idempotencyKey: string;
}

export interface TransferCustodyFundsInput {
    direction: 'cash_to_bank' | 'bank_to_cash';
    amount: number;
    transferDate: string;
    holdingId?: string | null;
    targetAccountId?: string | null;
    notes?: string;
    idempotencyKey: string;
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

export function generateIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function deriveCustodyHoldingStatus(h: CustodyHoldingRow): CustodyHoldingStatus {
    if (h.status === 'reversed') return 'reversed';
    const orig = Number(h.original_amount || 0);
    const ret = Number(h.returned_amount || 0);
    const outstanding = Math.max(0, orig - ret);
    if (outstanding <= 0) return 'fully_returned';

    const todayIso = new Date().toISOString().slice(0, 10);
    if (h.expected_return_date && h.expected_return_date < todayIso) {
        return 'overdue';
    }
    if (ret > 0) return 'partially_returned';
    return 'active';
}

export function getCustodyStatusLabel(status: CustodyHoldingStatus): string {
    switch (status) {
        case 'active':
            return 'Active';
        case 'partially_returned':
            return 'Partially Returned';
        case 'fully_returned':
            return 'Fully Returned';
        case 'overdue':
            return 'Overdue';
        case 'reversed':
            return 'Reversed';
        default:
            return status;
    }
}

export function getCustodyTxTypeLabel(type: CustodyTxType): string {
    switch (type) {
        case 'money_received':
            return 'Money Received';
        case 'money_returned':
            return 'Money Returned';
        case 'cash_to_bank':
            return 'Cash to Bank Transfer';
        case 'bank_to_cash':
            return 'Bank to Cash Transfer';
        case 'adjustment':
            return 'Adjustment';
        case 'reversal':
            return 'Reversal';
        default:
            return type;
    }
}

export function getCustodyStorageLabel(loc: CustodyStorageLocation): string {
    switch (loc) {
        case 'cash':
            return 'Cash';
        case 'bank':
            return 'Bank';
        case 'cash_to_bank':
            return 'Cash → Bank';
        case 'bank_to_cash':
            return 'Bank → Cash';
        default:
            return loc;
    }
}

export async function fetchCustodyData(userId: string): Promise<{
    people: CustodyPersonRow[];
    holdings: CustodyHoldingRow[];
    transactions: CustodyTransactionRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [peopleRes, holdingsRes, txRes, accRes] = await Promise.all([
        supabase
            .from('custody_people')
            .select('*')
            .eq('user_id', userId)
            .order('name', { ascending: true }),
        supabase
            .from('custody_holdings')
            .select('*')
            .eq('user_id', userId)
            .order('received_date', { ascending: false })
            .order('created_at', { ascending: false }),
        supabase
            .from('custody_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false })
            .order('created_at', { ascending: false }),
        supabase.from('accounts').select('*').eq('user_id', userId),
    ]);

    const peopleMissing = isMissingRelation(peopleRes.error);
    const holdingsMissing = isMissingRelation(holdingsRes.error);
    const txMissing = isMissingRelation(txRes.error);
    const accMissing = isMissingRelation(accRes.error);

    const tablesMissing = peopleMissing || holdingsMissing || txMissing;

    const firstError =
        (!peopleMissing ? peopleRes.error?.message : null) ||
        (!holdingsMissing ? holdingsRes.error?.message : null) ||
        (!txMissing ? txRes.error?.message : null) ||
        (!accMissing ? accRes.error?.message : null) ||
        null;

    return {
        people: peopleMissing ? [] : ((peopleRes.data as CustodyPersonRow[]) ?? []),
        holdings: holdingsMissing ? [] : ((holdingsRes.data as CustodyHoldingRow[]) ?? []),
        transactions: txMissing ? [] : ((txRes.data as CustodyTransactionRow[]) ?? []),
        accounts: accMissing ? [] : ((accRes.data as AccountRecord[]) ?? []),
        tablesMissing,
        error: firstError,
    };
}

export async function createCustodyPerson(
    userId: string,
    input: CustodyPersonInput
): Promise<{ person: CustodyPersonRow | null; error: string | null }> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
        return { person: null, error: 'Full Name is required.' };
    }

    const { data, error } = await supabase
        .from('custody_people')
        .insert({
            user_id: userId,
            name: trimmedName,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || null,
        })
        .select('*')
        .single();

    if (error) {
        return {
            person: null,
            error: isMissingRelation(error)
                ? 'Custody tables are not created in Supabase yet. Run supabase/migrations/20261219_create_custody_tables.sql first.'
                : error.message,
        };
    }

    return { person: data as CustodyPersonRow, error: null };
}

export async function updateCustodyPerson(
    userId: string,
    personId: string,
    input: CustodyPersonInput
): Promise<{ error: string | null }> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
        return { error: 'Full Name is required.' };
    }

    const { error } = await supabase
        .from('custody_people')
        .update({
            name: trimmedName,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || null,
            updated_at: new Date().toISOString(),
        })
        .eq('id', personId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function setCustodyPersonArchived(
    userId: string,
    personId: string,
    isArchived: boolean
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('custody_people')
        .update({
            is_archived: isArchived,
            updated_at: new Date().toISOString(),
        })
        .eq('id', personId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function receiveCustodyMoney(
    input: ReceiveCustodyMoneyInput
): Promise<{
    duplicate: boolean;
    holding: CustodyHoldingRow | null;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: false,
            error: 'Amount must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_receive_money', {
        p_person_id: input.personId,
        p_amount: amount,
        p_received_date: input.receivedDate,
        p_storage_location: input.storageLocation,
        p_account_id: input.accountId || null,
        p_purpose: input.purpose?.trim() || null,
        p_expected_return_date: input.expectedReturnDate || null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Custody RPC functions are missing in Supabase. Run supabase/migrations/20261219_create_custody_tables.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        holding?: CustodyHoldingRow;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        holding: payload?.holding ?? null,
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function returnCustodyMoney(
    input: ReturnCustodyMoneyInput
): Promise<{
    duplicate: boolean;
    holding: CustodyHoldingRow | null;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: false,
            error: 'Return amount must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_return_money', {
        p_person_id: input.personId,
        p_holding_id: input.holdingId,
        p_amount: amount,
        p_return_date: input.returnDate,
        p_storage_location: input.storageLocation,
        p_account_id: input.accountId || null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Custody RPC functions are missing in Supabase. Run supabase/migrations/20261219_create_custody_tables.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        holding?: CustodyHoldingRow;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        holding: payload?.holding ?? null,
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function transferCustodyFunds(
    input: TransferCustodyFundsInput
): Promise<{
    duplicate: boolean;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            transaction: null,
            tablesMissing: false,
            error: 'Transfer amount must be greater than zero.',
        };
    }

    const rpcName =
        input.direction === 'cash_to_bank'
            ? 'custody_transfer_cash_to_bank'
            : 'custody_transfer_bank_to_cash';

    const params =
        input.direction === 'cash_to_bank'
            ? {
                  p_amount: amount,
                  p_transfer_date: input.transferDate,
                  p_holding_id: input.holdingId || null,
                  p_bank_account_id: input.targetAccountId || null,
                  p_notes: input.notes?.trim() || null,
                  p_idempotency_key: input.idempotencyKey,
              }
            : {
                  p_amount: amount,
                  p_transfer_date: input.transferDate,
                  p_holding_id: input.holdingId || null,
                  p_cash_account_id: input.targetAccountId || null,
                  p_notes: input.notes?.trim() || null,
                  p_idempotency_key: input.idempotencyKey,
              };

    const { data, error } = await supabase.rpc(rpcName, params);

    if (error) {
        return {
            duplicate: false,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Custody transfer RPCs are missing in Supabase. Run supabase/migrations/20261219_create_custody_tables.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function reverseCustodyTransaction(
    transactionId: string,
    reason: string,
    idempotencyKey: string
): Promise<{
    duplicate: boolean;
    transaction: CustodyTransactionRow | null;
    error: string | null;
}> {
    const { data, error } = await supabase.rpc('custody_reverse_transaction', {
        p_transaction_id: transactionId,
        p_reason: reason.trim() || null,
        p_reversal_date: new Date().toISOString().slice(0, 10),
        p_idempotency_key: idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            transaction: null,
            error: isMissingRelation(error)
                ? 'Custody reversal RPC is missing in Supabase. Run supabase/migrations/20261219_create_custody_tables.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        transaction: payload?.transaction ?? null,
        error: null,
    };
}
