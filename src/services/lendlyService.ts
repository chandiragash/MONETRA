import { supabase } from './supabase';
import { adjustUserAccountBalance } from './accountService';
import type { AccountKind, AccountRecord } from '../utils/financialCalculations';
import type { PaymentMethodId } from './spendlyService';

export type LendingStatus =
    | 'active'
    | 'partially_paid'
    | 'fully_paid'
    | 'overdue'
    | 'cancelled';

export interface LendingPersonRow {
    id: string;
    user_id: string;
    name: string;
    phone: string | null;
    email: string | null;
    notes: string | null;
    created_at?: string;
}

export interface LendingRecordRow {
    id: string;
    user_id: string;
    person_id: string | null;
    borrower_name: string;
    amount_lent: number;
    amount_repaid: number;
    lending_date: string;
    expected_return_date: string | null;
    interest_rate: number | null;
    payment_method: PaymentMethodId | string;
    account_type: AccountKind | null;
    notes: string | null;
    status: LendingStatus;
    created_at?: string;
}

export interface LendingRepaymentRow {
    id: string;
    user_id: string;
    lending_id: string;
    borrower_name: string;
    amount: number;
    repayment_date: string;
    payment_method: PaymentMethodId | string;
    account_type: AccountKind | null;
    notes: string | null;
    created_at?: string;
}

export interface LendingRecordInput {
    person_id: string | null;
    borrower_name: string;
    amount_lent: number;
    lending_date: string;
    expected_return_date?: string | null;
    interest_rate?: number | null;
    payment_method: PaymentMethodId;
    account_type: AccountKind | null;
    notes?: string;
}

export interface RepaymentInput {
    lending: LendingRecordRow;
    amount: number;
    repayment_date: string;
    payment_method: PaymentMethodId;
    account_type: AccountKind | null;
    notes?: string;
}

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
    );
}

export function deriveLendingStatus(record: LendingRecordRow): LendingStatus {
    if (record.status === 'cancelled') return 'cancelled';
    const lent = Number(record.amount_lent || 0);
    const repaid = Number(record.amount_repaid || 0);
    const outstanding = Math.max(0, lent - repaid);

    if (outstanding <= 0) return 'fully_paid';

    const todayIso = new Date().toISOString().slice(0, 10);
    if (record.expected_return_date && record.expected_return_date < todayIso) {
        return 'overdue';
    }

    if (repaid > 0) return 'partially_paid';
    return 'active';
}

export function getStatusLabel(status: LendingStatus): string {
    switch (status) {
        case 'active':
            return 'Active';
        case 'partially_paid':
            return 'Partially Paid';
        case 'fully_paid':
            return 'Fully Paid';
        case 'overdue':
            return 'Overdue';
        case 'cancelled':
            return 'Cancelled';
    }
}

export async function fetchLendlyData(userId: string): Promise<{
    people: LendingPersonRow[];
    records: LendingRecordRow[];
    repayments: LendingRepaymentRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [peopleRes, recordsRes, repayRes, accRes] = await Promise.all([
        supabase
            .from('lending_people')
            .select('*')
            .eq('user_id', userId)
            .order('name', { ascending: true }),
        supabase
            .from('lending_records')
            .select('*')
            .eq('user_id', userId)
            .order('lending_date', { ascending: false }),
        supabase
            .from('lending_repayments')
            .select('*')
            .eq('user_id', userId)
            .order('repayment_date', { ascending: false }),
        supabase.from('accounts').select('*').eq('user_id', userId),
    ]);

    const missing =
        isMissingRelation(peopleRes.error) ||
        isMissingRelation(recordsRes.error) ||
        isMissingRelation(repayRes.error);

    if (missing) {
        return {
            people: [],
            records: [],
            repayments: [],
            accounts: (accRes.data as AccountRecord[]) ?? [],
            tablesMissing: true,
            error: null,
        };
    }

    const firstError =
        peopleRes.error?.message ||
        recordsRes.error?.message ||
        repayRes.error?.message ||
        null;

    return {
        people: (peopleRes.data as LendingPersonRow[]) ?? [],
        records: (recordsRes.data as LendingRecordRow[]) ?? [],
        repayments: (repayRes.data as LendingRepaymentRow[]) ?? [],
        accounts: (accRes.data as AccountRecord[]) ?? [],
        tablesMissing: false,
        error: firstError,
    };
}

export async function createLendingPerson(
    userId: string,
    input: { name: string; phone?: string; email?: string; notes?: string }
): Promise<{ person: LendingPersonRow | null; error: string | null }> {
    const { data, error } = await supabase
        .from('lending_people')
        .insert({
            user_id: userId,
            name: input.name.trim(),
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            notes: input.notes?.trim() || null,
        })
        .select()
        .single();

    if (error) return { person: null, error: error.message };
    return { person: data as LendingPersonRow, error: null };
}

export async function updateLendingPerson(
    userId: string,
    personId: string,
    oldName: string,
    input: { name: string; phone?: string; email?: string; notes?: string }
): Promise<{ person: LendingPersonRow | null; error: string | null }> {
    const nextName = input.name.trim();
    const { data, error } = await supabase
        .from('lending_people')
        .update({
            name: nextName,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            notes: input.notes?.trim() || null,
        })
        .eq('id', personId)
        .eq('user_id', userId)
        .select()
        .single();

    if (error) return { person: null, error: error.message };

    if (nextName !== oldName) {
        await supabase
            .from('lending_records')
            .update({ borrower_name: nextName })
            .eq('user_id', userId)
            .eq('person_id', personId);
    }

    return { person: data as LendingPersonRow, error: null };
}

export async function createLendingRecord(
    userId: string,
    input: LendingRecordInput
): Promise<{ record: LendingRecordRow | null; error: string | null }> {
    const todayIso = new Date().toISOString().slice(0, 10);
    const initialStatus: LendingStatus =
        input.expected_return_date && input.expected_return_date < todayIso
            ? 'overdue'
            : 'active';

    const { data, error } = await supabase
        .from('lending_records')
        .insert({
            user_id: userId,
            person_id: input.person_id,
            borrower_name: input.borrower_name.trim(),
            amount_lent: input.amount_lent,
            amount_repaid: 0,
            lending_date: input.lending_date,
            expected_return_date: input.expected_return_date || null,
            interest_rate: input.interest_rate ?? null,
            payment_method: input.payment_method,
            account_type: input.account_type,
            notes: input.notes?.trim() || null,
            status: initialStatus,
        })
        .select()
        .single();

    if (error) return { record: null, error: error.message };

    // Deduct lent amount from selected Cash/Bank account (NOT treated as an expense)
    await adjustUserAccountBalance(userId, input.account_type, -input.amount_lent);

    // Log into transactions if table exists (type='lending')
    await supabase.from('transactions').insert({
        user_id: userId,
        title: `Lent to ${input.borrower_name.trim()}`,
        category: 'Lending',
        amount: input.amount_lent,
        type: 'lending',
        payment_method: input.payment_method,
        account_type: input.account_type,
        transaction_date: input.lending_date,
        person_name: input.borrower_name.trim(),
        description: input.notes?.trim() || null,
    });

    return { record: data as LendingRecordRow, error: null };
}

export async function updateLendingRecord(
    userId: string,
    existing: LendingRecordRow,
    input: LendingRecordInput
): Promise<{ record: LendingRecordRow | null; error: string | null }> {
    if (input.amount_lent < Number(existing.amount_repaid)) {
        return {
            record: null,
            error: `Amount lent cannot be less than already repaid amount (${existing.amount_repaid}).`,
        };
    }

    const nextStatus = deriveLendingStatus({
        ...existing,
        amount_lent: input.amount_lent,
        expected_return_date: input.expected_return_date || null,
    });

    const { data, error } = await supabase
        .from('lending_records')
        .update({
            person_id: input.person_id,
            borrower_name: input.borrower_name.trim(),
            amount_lent: input.amount_lent,
            lending_date: input.lending_date,
            expected_return_date: input.expected_return_date || null,
            interest_rate: input.interest_rate ?? null,
            payment_method: input.payment_method,
            account_type: input.account_type,
            notes: input.notes?.trim() || null,
            status: nextStatus,
        })
        .eq('id', existing.id)
        .eq('user_id', userId)
        .select()
        .single();

    if (error) return { record: null, error: error.message };

    if (existing.status !== 'cancelled') {
        await adjustUserAccountBalance(userId, existing.account_type, Number(existing.amount_lent));
        await adjustUserAccountBalance(userId, input.account_type, -input.amount_lent);
    }

    return { record: data as LendingRecordRow, error: null };
}

export async function cancelLendingRecord(
    userId: string,
    existing: LendingRecordRow
): Promise<{ error: string | null }> {
    if (existing.status === 'cancelled') return { error: null };
    const outstanding = Math.max(
        0,
        Number(existing.amount_lent) - Number(existing.amount_repaid)
    );

    const { error } = await supabase
        .from('lending_records')
        .update({ status: 'cancelled' })
        .eq('id', existing.id)
        .eq('user_id', userId);

    if (error) return { error: error.message };

    // Restore remaining unreturned balance if cancelled
    if (outstanding > 0) {
        await adjustUserAccountBalance(userId, existing.account_type, outstanding);
    }
    return { error: null };
}

export async function deleteLendingRecord(
    userId: string,
    existing: LendingRecordRow
): Promise<{ error: string | null }> {
    const outstanding =
        existing.status === 'cancelled'
            ? 0
            : Math.max(0, Number(existing.amount_lent) - Number(existing.amount_repaid));

    const { error } = await supabase
        .from('lending_records')
        .delete()
        .eq('id', existing.id)
        .eq('user_id', userId);

    if (error) return { error: error.message };

    if (outstanding > 0) {
        await adjustUserAccountBalance(userId, existing.account_type, outstanding);
    }
    return { error: null };
}

export async function recordLendingRepayment(
    userId: string,
    input: RepaymentInput
): Promise<{ repayment: LendingRepaymentRow | null; error: string | null }> {
    const lent = Number(input.lending.amount_lent);
    const repaid = Number(input.lending.amount_repaid);
    const outstanding = Math.max(0, lent - repaid);

    if (input.amount <= 0) {
        return { repayment: null, error: 'Repayment amount must be greater than zero.' };
    }
    if (input.amount > outstanding) {
        return {
            repayment: null,
            error: `Repayment cannot exceed outstanding amount (₹${outstanding.toLocaleString('en-IN')}).`,
        };
    }

    const { data: repData, error: repErr } = await supabase
        .from('lending_repayments')
        .insert({
            user_id: userId,
            lending_id: input.lending.id,
            borrower_name: input.lending.borrower_name,
            amount: input.amount,
            repayment_date: input.repayment_date,
            payment_method: input.payment_method,
            account_type: input.account_type,
            notes: input.notes?.trim() || null,
        })
        .select()
        .single();

    if (repErr) return { repayment: null, error: repErr.message };

    const nextRepaid = repaid + input.amount;
    const nextStatus = deriveLendingStatus({
        ...input.lending,
        amount_repaid: nextRepaid,
    });

    await supabase
        .from('lending_records')
        .update({ amount_repaid: nextRepaid, status: nextStatus })
        .eq('id', input.lending.id)
        .eq('user_id', userId);

    // Restore cash/bank balance (NOT counted as earned income)
    await adjustUserAccountBalance(userId, input.account_type, input.amount);

    await supabase.from('transactions').insert({
        user_id: userId,
        title: `Repayment from ${input.lending.borrower_name}`,
        category: 'Repayment',
        amount: input.amount,
        type: 'lending_repayment',
        payment_method: input.payment_method,
        account_type: input.account_type,
        transaction_date: input.repayment_date,
        person_name: input.lending.borrower_name,
        description: input.notes?.trim() || null,
    });

    return { repayment: repData as LendingRepaymentRow, error: null };
}
