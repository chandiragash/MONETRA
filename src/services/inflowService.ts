import { supabase } from './supabase';
import { adjustUserAccountBalance } from './accountService';
import type { AccountKind, AccountRecord, TransactionRecord } from '../utils/financialCalculations';
import type { LendingRepaymentRow } from './lendlyService';

export type InflowPaymentMethodId =
    | 'cash'
    | 'upi'
    | 'bank_transfer'
    | 'debit_card'
    | 'cheque'
    | 'other';

export type RecurringIncomeFrequency = 'weekly' | 'monthly' | 'yearly';

export interface IncomeCategoryRow {
    id: string;
    user_id: string;
    name: string;
    is_disabled: boolean;
    is_default: boolean;
    created_at?: string;
}

export interface RecurringIncomeRow {
    id: string;
    user_id: string;
    title: string;
    category: string;
    expected_amount: number;
    frequency: RecurringIncomeFrequency;
    payment_method: InflowPaymentMethodId | string;
    account_type: AccountKind | null;
    start_date: string;
    next_expected_date: string;
    end_date: string | null;
    is_active: boolean;
    reminder_enabled: boolean;
    last_confirmed_date: string | null;
    created_at?: string;
}

export interface IncomeRecord {
    id: string;
    user_id: string;
    title: string;
    category: string;
    amount: number;
    type: 'income';
    payment_method: InflowPaymentMethodId | string;
    account_type: AccountKind | null;
    transaction_date: string;
    description: string | null;
    receipt_path: string | null;
    recurring_id: string | null;
}

export interface IncomeInput {
    title: string;
    amount: number;
    category: string;
    transaction_date: string;
    payment_method: InflowPaymentMethodId;
    account_type: AccountKind | null;
    description?: string;
    receipt_path?: string | null;
    recurring_id?: string | null;
}

export interface OtherReceiptInput {
    title: string;
    receiptKind: 'borrowing' | 'Gift' | 'Refund' | 'Other Receipt';
    amount: number;
    transaction_date: string;
    payment_method: InflowPaymentMethodId;
    account_type: AccountKind | null;
    person_name?: string;
    description?: string;
}

export const INFLOW_PAYMENT_METHODS: {
    id: InflowPaymentMethodId;
    label: string;
    defaultAccount: AccountKind | null;
}[] = [
    { id: 'cash', label: 'Cash', defaultAccount: 'cash' },
    { id: 'upi', label: 'UPI', defaultAccount: 'bank' },
    { id: 'bank_transfer', label: 'Bank Transfer', defaultAccount: 'bank' },
    { id: 'debit_card', label: 'Debit Card', defaultAccount: 'bank' },
    { id: 'cheque', label: 'Cheque', defaultAccount: 'bank' },
    { id: 'other', label: 'Other', defaultAccount: null },
];

export const DEFAULT_INCOME_CATEGORIES: string[] = [
    'Salary',
    'Freelance',
    'Business Income',
    'Investment Returns',
    'Interest',
    'Rental Income',
    'Scholarship',
    'Commission',
    'Other Income',
];

const ATTACHMENT_BUCKET = 'inflow-attachments';
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_BYTES = 5 * 1024 * 1024;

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

export function getInflowMethodLabel(method: string): string {
    return (
        INFLOW_PAYMENT_METHODS.find((m) => m.id === method)?.label ??
        method.replace(/_/g, ' ')
    );
}

export async function fetchInflowData(userId: string): Promise<{
    incomes: IncomeRecord[];
    otherTransactions: TransactionRecord[];
    lendingRepayments: LendingRepaymentRow[];
    categories: IncomeCategoryRow[];
    recurring: RecurringIncomeRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [txRes, catRes, recRes, accRes, lendRepRes] = await Promise.all([
        supabase
            .from('transactions')
            .select('*')
            .eq('user_id', userId)
            .in('type', ['income', 'borrowing', 'lending_repayment', 'transfer'])
            .order('transaction_date', { ascending: false }),
        supabase
            .from('income_categories')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: true }),
        supabase
            .from('recurring_income')
            .select('*')
            .eq('user_id', userId)
            .order('next_expected_date', { ascending: true }),
        supabase.from('accounts').select('*').eq('user_id', userId),
        supabase
            .from('lending_repayments')
            .select('*')
            .eq('user_id', userId)
            .order('repayment_date', { ascending: false }),
    ]);

    const missing =
        isMissingRelation(txRes.error) ||
        isMissingRelation(catRes.error) ||
        isMissingRelation(recRes.error);

    if (missing) {
        return {
            incomes: [],
            otherTransactions: [],
            lendingRepayments: isMissingRelation(lendRepRes.error)
                ? []
                : ((lendRepRes.data as LendingRepaymentRow[]) ?? []),
            categories: DEFAULT_INCOME_CATEGORIES.map((name, idx) => ({
                id: `default-${idx}`,
                user_id: userId,
                name,
                is_disabled: false,
                is_default: true,
            })),
            recurring: [],
            accounts: isMissingRelation(accRes.error)
                ? []
                : ((accRes.data as AccountRecord[]) ?? []),
            tablesMissing: true,
            error: null,
        };
    }

    const firstError =
        txRes.error?.message ||
        catRes.error?.message ||
        recRes.error?.message ||
        null;

    let categories = (catRes.data as IncomeCategoryRow[]) ?? [];
    if (!firstError && categories.length === 0) {
        const seedRows = DEFAULT_INCOME_CATEGORIES.map((name) => ({
            user_id: userId,
            name,
            is_disabled: false,
            is_default: true,
        }));
        const { data: seeded } = await supabase
            .from('income_categories')
            .insert(seedRows)
            .select();
        if (seeded) {
            categories = seeded as IncomeCategoryRow[];
        }
    }

    const allTx = (txRes.data as (TransactionRecord & {
        account_type?: AccountKind | null;
        description?: string | null;
        receipt_path?: string | null;
        recurring_id?: string | null;
    })[]) ?? [];

    const incomes: IncomeRecord[] = allTx
        .filter((t) => t.type === 'income')
        .map((t) => ({
            id: t.id,
            user_id: t.user_id,
            title: t.title,
            category: t.category,
            amount: Number(t.amount),
            type: 'income',
            payment_method: t.payment_method,
            account_type: t.account_type ?? null,
            transaction_date: t.transaction_date,
            description: t.description ?? null,
            receipt_path: t.receipt_path ?? null,
            recurring_id: t.recurring_id ?? null,
        }));

    const otherTransactions = allTx.filter((t) => t.type !== 'income');

    return {
        incomes,
        otherTransactions,
        lendingRepayments: isMissingRelation(lendRepRes.error)
            ? []
            : ((lendRepRes.data as LendingRepaymentRow[]) ?? []),
        categories,
        recurring: (recRes.data as RecurringIncomeRow[]) ?? [],
        accounts: isMissingRelation(accRes.error)
            ? []
            : ((accRes.data as AccountRecord[]) ?? []),
        tablesMissing: false,
        error: firstError,
    };
}

export async function createIncome(
    userId: string,
    input: IncomeInput
): Promise<{ income: IncomeRecord | null; error: string | null }> {
    const { data, error } = await supabase
        .from('transactions')
        .insert({
            user_id: userId,
            title: input.title.trim(),
            category: input.category,
            amount: input.amount,
            type: 'income',
            payment_method: input.payment_method,
            account_type: input.account_type,
            transaction_date: input.transaction_date,
            description: input.description?.trim() || null,
            receipt_path: input.receipt_path ?? null,
            recurring_id: input.recurring_id ?? null,
        })
        .select()
        .single();

    if (error) return { income: null, error: error.message };

    await adjustUserAccountBalance(userId, input.account_type, input.amount);
    return { income: data as IncomeRecord, error: null };
}

export async function updateIncome(
    userId: string,
    existing: IncomeRecord,
    input: IncomeInput
): Promise<{ income: IncomeRecord | null; error: string | null }> {
    const { data, error } = await supabase
        .from('transactions')
        .update({
            title: input.title.trim(),
            category: input.category,
            amount: input.amount,
            payment_method: input.payment_method,
            account_type: input.account_type,
            transaction_date: input.transaction_date,
            description: input.description?.trim() || null,
            receipt_path:
                input.receipt_path !== undefined ? input.receipt_path : existing.receipt_path,
        })
        .eq('id', existing.id)
        .eq('user_id', userId)
        .select()
        .single();

    if (error) return { income: null, error: error.message };

    await adjustUserAccountBalance(userId, existing.account_type, -Number(existing.amount));
    await adjustUserAccountBalance(userId, input.account_type, input.amount);
    return { income: data as IncomeRecord, error: null };
}

export async function deleteIncome(
    userId: string,
    existing: IncomeRecord
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', existing.id)
        .eq('user_id', userId);

    if (error) return { error: error.message };

    await adjustUserAccountBalance(userId, existing.account_type, -Number(existing.amount));
    return { error: null };
}

export async function createOtherReceipt(
    userId: string,
    input: OtherReceiptInput
): Promise<{ error: string | null }> {
    const txType = input.receiptKind === 'borrowing' ? 'borrowing' : 'transfer';
    const cat = input.receiptKind === 'borrowing' ? 'Borrowing' : input.receiptKind;

    const { error } = await supabase.from('transactions').insert({
        user_id: userId,
        title: input.title.trim(),
        category: cat,
        amount: input.amount,
        type: txType,
        payment_method: input.payment_method,
        account_type: input.account_type,
        transaction_date: input.transaction_date,
        person_name: input.person_name?.trim() || null,
        description: input.description?.trim() || null,
    });

    if (error) return { error: error.message };

    await adjustUserAccountBalance(userId, input.account_type, input.amount);
    return { error: null };
}

export async function createIncomeCategory(
    userId: string,
    name: string
): Promise<{ category: IncomeCategoryRow | null; error: string | null }> {
    const { data, error } = await supabase
        .from('income_categories')
        .insert({
            user_id: userId,
            name: name.trim(),
            is_disabled: false,
            is_default: false,
        })
        .select()
        .single();

    if (error) return { category: null, error: error.message };
    return { category: data as IncomeCategoryRow, error: null };
}

export async function updateIncomeCategory(
    userId: string,
    categoryId: string,
    oldName: string,
    updates: Partial<Pick<IncomeCategoryRow, 'name' | 'is_disabled'>>
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('income_categories')
        .update(updates)
        .eq('id', categoryId)
        .eq('user_id', userId);

    if (error) return { error: error.message };

    if (updates.name && updates.name.trim() !== oldName) {
        await supabase
            .from('transactions')
            .update({ category: updates.name.trim() })
            .eq('user_id', userId)
            .eq('type', 'income')
            .eq('category', oldName);
    }

    return { error: null };
}

export async function deleteIncomeCategory(
    userId: string,
    categoryId: string
): Promise<{ error: string | null }> {
    if (categoryId.startsWith('default-')) {
        return { error: 'Run the Inflow database migration first.' };
    }

    const { error } = await supabase
        .from('income_categories')
        .delete()
        .eq('id', categoryId)
        .eq('user_id', userId);

    if (error) return { error: error.message };
    return { error: null };
}

export async function createRecurringIncome(
    userId: string,
    input: {
        title: string;
        category: string;
        expected_amount: number;
        frequency: RecurringIncomeFrequency;
        payment_method: InflowPaymentMethodId;
        account_type: AccountKind | null;
        start_date: string;
        end_date?: string | null;
        reminder_enabled: boolean;
    }
): Promise<{ schedule: RecurringIncomeRow | null; error: string | null }> {
    const { data, error } = await supabase
        .from('recurring_income')
        .insert({
            user_id: userId,
            title: input.title.trim(),
            category: input.category,
            expected_amount: input.expected_amount,
            frequency: input.frequency,
            payment_method: input.payment_method,
            account_type: input.account_type,
            start_date: input.start_date,
            next_expected_date: input.start_date,
            end_date: input.end_date || null,
            is_active: true,
            reminder_enabled: input.reminder_enabled,
        })
        .select()
        .single();

    if (error) return { schedule: null, error: error.message };
    return { schedule: data as RecurringIncomeRow, error: null };
}

function advanceDate(iso: string, frequency: RecurringIncomeFrequency): string {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, (m || 1) - 1, d || 1);
    if (frequency === 'weekly') date.setDate(date.getDate() + 7);
    else if (frequency === 'monthly') date.setMonth(date.getMonth() + 1);
    else date.setFullYear(date.getFullYear() + 1);

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
        date.getDate()
    ).padStart(2, '0')}`;
}

export async function confirmRecurringIncomeReceipt(
    userId: string,
    schedule: RecurringIncomeRow
): Promise<{ error: string | null }> {
    const { count } = await supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('recurring_id', schedule.id)
        .eq('transaction_date', schedule.next_expected_date);

    if ((count ?? 0) > 0) {
        return {
            error: `Receipt for ${schedule.next_expected_date} is already confirmed for "${schedule.title}".`,
        };
    }

    const { error: createErr } = await createIncome(userId, {
        title: schedule.title,
        amount: Number(schedule.expected_amount),
        category: schedule.category,
        transaction_date: schedule.next_expected_date,
        payment_method: (schedule.payment_method as InflowPaymentMethodId) || 'bank_transfer',
        account_type: schedule.account_type,
        description: `Confirmed ${schedule.frequency} recurring income`,
        recurring_id: schedule.id,
    });

    if (createErr) return { error: createErr };

    const nextDate = advanceDate(schedule.next_expected_date, schedule.frequency);
    const stillActive = schedule.end_date ? nextDate <= schedule.end_date : true;

    await supabase
        .from('recurring_income')
        .update({
            last_confirmed_date: schedule.next_expected_date,
            next_expected_date: nextDate,
            is_active: stillActive,
        })
        .eq('id', schedule.id)
        .eq('user_id', userId);

    return { error: null };
}

export async function deleteRecurringIncome(
    userId: string,
    scheduleId: string
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('recurring_income')
        .delete()
        .eq('id', scheduleId)
        .eq('user_id', userId);
    return { error: error ? error.message : null };
}

export async function uploadInflowAttachment(
    userId: string,
    file: File
): Promise<{ path: string | null; error: string | null }> {
    if (!ALLOWED_TYPES.has(file.type)) {
        return { path: null, error: 'Invalid file type. Allowed: JPG, PNG, WebP, PDF.' };
    }
    if (file.size > MAX_BYTES) {
        return { path: null, error: 'File size exceeds 5 MB limit.' };
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${userId}/${Date.now()}_${safeName}`;

    const { error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .upload(storagePath, file, { upsert: false });

    if (error) return { path: null, error: error.message };
    return { path: storagePath, error: null };
}

export async function getInflowAttachmentUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .createSignedUrl(path, 300);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
}
