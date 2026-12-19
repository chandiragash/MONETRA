import { supabase } from './supabase';
import { adjustUserAccountBalance } from './accountService';
import type { AccountKind, AccountRecord } from '../utils/financialCalculations';

export type PaymentMethodId =
    | 'cash'
    | 'upi'
    | 'debit_card'
    | 'credit_card'
    | 'bank_transfer'
    | 'other';

export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';

export interface ExpenseDeductionGoalItem {
    goal_id: string;
    goal_name: string;
    previous_saved: number;
    deducted: number;
    remaining_saved: number;
}

export interface ExpenseDeductionBreakdown {
    mode?: string;
    available_before?: number;
    savings_before?: number;
    available_deducted: number;
    savings_deducted: number;
    remaining_available?: number;
    remaining_savings?: number;
    account_deductions?: { bank?: number; cash?: number };
    goals?: ExpenseDeductionGoalItem[];
}

export interface ExpenseRecord {
    id: string;
    user_id: string;
    title: string;
    category: string;
    amount: number;
    type: 'expense';
    payment_method: PaymentMethodId | string;
    account_type: AccountKind | null;
    transaction_date: string;
    description: string | null;
    receipt_path: string | null;
    recurring_id: string | null;
    available_deducted?: number | null;
    savings_deducted?: number | null;
    deduction_breakdown?: ExpenseDeductionBreakdown | null;
    funding_source?: 'personal' | 'borrowed' | string;
    custody_loan_id?: string | null;
    created_at?: string;
}

export interface SpendlyBorrowedLoanOption {
    id: string;
    person_id: string;
    lender_name: string;
    principal_amount: number;
    amount_spent: number;
    repaid_amount: number;
    storage_location: AccountKind;
    borrowed_date: string;
    purpose: string | null;
}

export interface ExpenseCategoryRecord {
    id: string;
    user_id: string;
    name: string;
    icon: string;
    color: string;
    is_disabled: boolean;
    is_default: boolean;
}

export interface RecurringExpenseRecord {
    id: string;
    user_id: string;
    title: string;
    category: string;
    expected_amount: number;
    frequency: RecurringFrequency;
    payment_method: PaymentMethodId | string;
    start_date: string;
    next_due_date: string;
    end_date: string | null;
    is_active: boolean;
    reminder_enabled: boolean;
    auto_record: boolean;
    last_recorded_date: string | null;
}

export interface ExpenseInput {
    title: string;
    amount: number;
    category: string;
    transaction_date: string;
    payment_method: PaymentMethodId;
    account_type: AccountKind | null;
    description?: string;
    receipt_path?: string | null;
    recurring_id?: string | null;
    funding_source?: 'personal' | 'borrowed';
    custody_loan_id?: string | null;
}

export interface RecurringInput {
    title: string;
    category: string;
    expected_amount: number;
    frequency: RecurringFrequency;
    payment_method: PaymentMethodId;
    start_date: string;
    next_due_date: string;
    end_date?: string | null;
    reminder_enabled: boolean;
    auto_record: boolean;
}

export const PAYMENT_METHOD_OPTIONS: {
    id: PaymentMethodId;
    label: string;
    defaultAccount: AccountKind | null;
}[] = [
    { id: 'cash', label: 'Cash', defaultAccount: 'cash' },
    { id: 'upi', label: 'UPI', defaultAccount: 'bank' },
    { id: 'debit_card', label: 'Debit Card', defaultAccount: 'bank' },
    { id: 'credit_card', label: 'Credit Card', defaultAccount: null },
    { id: 'bank_transfer', label: 'Bank Transfer', defaultAccount: 'bank' },
    { id: 'other', label: 'Other', defaultAccount: null },
];

export const DEFAULT_EXPENSE_CATEGORIES: {
    name: string;
    icon: string;
    color: string;
}[] = [
    { name: 'Food & Dining', icon: 'utensils', color: '#176F88' },
    { name: 'Groceries', icon: 'shopping-basket', color: '#059669' },
    { name: 'Transportation', icon: 'bus', color: '#2563EB' },
    { name: 'Travel', icon: 'plane', color: '#0D9488' },
    { name: 'Shopping', icon: 'shopping-bag', color: '#7C3AED' },
    { name: 'Education', icon: 'graduation-cap', color: '#4F46E5' },
    { name: 'Bills & Utilities', icon: 'zap', color: '#D97706' },
    { name: 'Rent', icon: 'home', color: '#101827' },
    { name: 'Healthcare', icon: 'heart-pulse', color: '#DC5252' },
    { name: 'Entertainment', icon: 'film', color: '#DB2777' },
    { name: 'Personal Care', icon: 'sparkles', color: '#0284C7' },
    { name: 'Other', icon: 'tag', color: '#64748B' },
];

const RECEIPT_BUCKET = 'spendly-receipts';
const ALLOWED_RECEIPT_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
]);
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB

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

export function getPaymentMethodLabel(method: string): string {
    return (
        PAYMENT_METHOD_OPTIONS.find((m) => m.id === method)?.label ??
        method.replace(/_/g, ' ')
    );
}

export async function fetchSpendlyData(userId: string): Promise<{
    expenses: ExpenseRecord[];
    categories: ExpenseCategoryRecord[];
    recurring: RecurringExpenseRecord[];
    accounts: AccountRecord[];
    borrowedLoans: SpendlyBorrowedLoanOption[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [txRes, catRes, recRes, accRes, loansRes, peopleRes] = await Promise.all([
        supabase
            .from('transactions')
            .select('*')
            .eq('user_id', userId)
            .eq('type', 'expense')
            .order('transaction_date', { ascending: false }),
        supabase
            .from('expense_categories')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: true }),
        supabase
            .from('recurring_expenses')
            .select('*')
            .eq('user_id', userId)
            .order('next_due_date', { ascending: true }),
        supabase.from('accounts').select('*').eq('user_id', userId),
        supabase
            .from('custody_loans')
            .select('*')
            .eq('user_id', userId)
            .neq('status', 'reversed')
            .order('borrowed_date', { ascending: false }),
        supabase.from('custody_people').select('id, name').eq('user_id', userId),
    ]);

    const missing =
        isMissingRelation(txRes.error) ||
        isMissingRelation(catRes.error) ||
        isMissingRelation(recRes.error) ||
        isMissingRelation(accRes.error);

    if (missing) {
        return {
            expenses: [],
            categories: DEFAULT_EXPENSE_CATEGORIES.map((c, idx) => ({
                id: `default-${idx}`,
                user_id: userId,
                name: c.name,
                icon: c.icon,
                color: c.color,
                is_disabled: false,
                is_default: true,
            })),
            recurring: [],
            accounts: [],
            borrowedLoans: [],
            tablesMissing: true,
            error: null,
        };
    }

    const firstError =
        txRes.error?.message ||
        catRes.error?.message ||
        recRes.error?.message ||
        accRes.error?.message ||
        null;

    let categories = (catRes.data as ExpenseCategoryRecord[]) ?? [];

    // Seed default categories once if user has none in DB
    if (!firstError && categories.length === 0) {
        const seedRows = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
            user_id: userId,
            name: c.name,
            icon: c.icon,
            color: c.color,
            is_disabled: false,
            is_default: true,
        }));
        const { data: seeded } = await supabase
            .from('expense_categories')
            .insert(seedRows)
            .select();
        if (seeded) {
            categories = seeded as ExpenseCategoryRecord[];
        }
    }

    const peopleMap = new Map<string, string>(
        (!isMissingRelation(peopleRes.error)
            ? ((peopleRes.data as { id: string; name: string }[]) ?? [])
            : []
        ).map((p) => [p.id, p.name])
    );

    const borrowedLoans: SpendlyBorrowedLoanOption[] = isMissingRelation(loansRes.error)
        ? []
        : (
              (loansRes.data as {
                  id: string;
                  person_id: string;
                  principal_amount: number;
                  amount_spent: number;
                  repaid_amount: number;
                  storage_location: AccountKind;
                  borrowed_date: string;
                  purpose: string | null;
              }[]) ?? []
          )
              .filter(
                  (l) =>
                      Number(l.principal_amount || 0) - Number(l.amount_spent || 0) > 0
              )
              .map((l) => ({
                  ...l,
                  lender_name: peopleMap.get(l.person_id) ?? 'Lender',
              }));

    return {
        expenses: (txRes.data as ExpenseRecord[]) ?? [],
        categories,
        recurring: (recRes.data as RecurringExpenseRecord[]) ?? [],
        accounts: (accRes.data as AccountRecord[]) ?? [],
        borrowedLoans,
        tablesMissing: false,
        error: firstError,
    };
}

function isMissingFunctionError(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42883' ||
        error.code === 'PGRST202' ||
        msg.includes('could not find the function') ||
        (msg.includes('function') && msg.includes('does not exist'))
    );
}

export interface CreateExpenseResult {
    expense: ExpenseRecord | null;
    availableDeducted: number;
    savingsDeducted: number;
    remainingAvailable: number;
    remainingSavings: number;
    breakdown: ExpenseDeductionBreakdown | null;
    duplicate: boolean;
    error: string | null;
}

export async function createExpense(
    userId: string,
    input: ExpenseInput,
    clientRequestId?: string
): Promise<CreateExpenseResult> {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
        'create_expense_with_savings_fallback',
        {
            p_title: input.title.trim(),
            p_category: input.category,
            p_amount: input.amount,
            p_payment_method: input.payment_method,
            p_account_type: input.account_type,
            p_transaction_date: input.transaction_date,
            p_description: input.description?.trim() || null,
            p_receipt_path: input.receipt_path ?? null,
            p_recurring_id: input.recurring_id ?? null,
            p_client_request_id: clientRequestId ?? null,
            p_funding_source: input.funding_source ?? 'personal',
            p_custody_loan_id: input.custody_loan_id ?? null,
        }
    );

    if (!rpcErr && rpcData) {
        const payload = rpcData as {
            duplicate?: boolean;
            expense?: ExpenseRecord;
            available_deducted?: number;
            savings_deducted?: number;
            remaining_available?: number;
            remaining_savings?: number;
            breakdown?: ExpenseDeductionBreakdown;
        };
        return {
            expense: payload.expense ?? null,
            availableDeducted: Number(payload.available_deducted ?? 0),
            savingsDeducted: Number(payload.savings_deducted ?? 0),
            remainingAvailable: Number(payload.remaining_available ?? 0),
            remainingSavings: Number(payload.remaining_savings ?? 0),
            breakdown: payload.breakdown ?? null,
            duplicate: Boolean(payload.duplicate),
            error: null,
        };
    }

    if (rpcErr && !isMissingFunctionError(rpcErr)) {
        return {
            expense: null,
            availableDeducted: 0,
            savingsDeducted: 0,
            remainingAvailable: 0,
            remainingSavings: 0,
            breakdown: null,
            duplicate: false,
            error: rpcErr.message,
        };
    }

    // Fallback when savings-fallback RPC migration hasn't been executed yet
    const { data, error } = await supabase
        .from('transactions')
        .insert({
            user_id: userId,
            title: input.title.trim(),
            category: input.category,
            amount: input.amount,
            type: 'expense',
            payment_method: input.payment_method,
            account_type: input.account_type,
            transaction_date: input.transaction_date,
            description: input.description?.trim() || null,
            receipt_path: input.receipt_path ?? null,
            recurring_id: input.recurring_id ?? null,
        })
        .select()
        .single();

    if (error) {
        return {
            expense: null,
            availableDeducted: 0,
            savingsDeducted: 0,
            remainingAvailable: 0,
            remainingSavings: 0,
            breakdown: null,
            duplicate: false,
            error: error.message,
        };
    }

    await adjustUserAccountBalance(userId, input.account_type, -input.amount);
    return {
        expense: data as ExpenseRecord,
        availableDeducted: input.account_type ? input.amount : 0,
        savingsDeducted: 0,
        remainingAvailable: 0,
        remainingSavings: 0,
        breakdown: null,
        duplicate: false,
        error: null,
    };
}

export async function updateExpense(
    userId: string,
    existing: ExpenseRecord,
    input: ExpenseInput
): Promise<{ expense: ExpenseRecord | null; error: string | null }> {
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

    if (error) {
        return { expense: null, error: error.message };
    }

    // Reverse old deduction and apply new deduction
    await adjustUserAccountBalance(userId, existing.account_type, Number(existing.amount));
    await adjustUserAccountBalance(userId, input.account_type, -input.amount);

    return { expense: data as ExpenseRecord, error: null };
}

export async function deleteExpense(
    userId: string,
    expense: ExpenseRecord
): Promise<{ error: string | null }> {
    const { error: rpcErr } = await supabase.rpc('delete_expense_with_restore', {
        p_expense_id: expense.id,
    });

    if (!rpcErr) {
        return { error: null };
    }

    if (!isMissingFunctionError(rpcErr)) {
        return { error: rpcErr.message };
    }

    const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', expense.id)
        .eq('user_id', userId);

    if (error) return { error: error.message };

    // Restore account balance
    await adjustUserAccountBalance(userId, expense.account_type, Number(expense.amount));
    return { error: null };
}

export async function createCategory(
    userId: string,
    input: { name: string; icon: string; color: string }
): Promise<{ category: ExpenseCategoryRecord | null; error: string | null }> {
    const { data, error } = await supabase
        .from('expense_categories')
        .insert({
            user_id: userId,
            name: input.name.trim(),
            icon: input.icon,
            color: input.color,
            is_disabled: false,
            is_default: false,
        })
        .select()
        .single();

    if (error) return { category: null, error: error.message };
    return { category: data as ExpenseCategoryRecord, error: null };
}

export async function updateCategory(
    userId: string,
    categoryId: string,
    oldName: string,
    updates: Partial<Pick<ExpenseCategoryRecord, 'name' | 'icon' | 'color' | 'is_disabled'>>
): Promise<{ category: ExpenseCategoryRecord | null; error: string | null }> {
    const { data, error } = await supabase
        .from('expense_categories')
        .update(updates)
        .eq('id', categoryId)
        .eq('user_id', userId)
        .select()
        .single();

    if (error) return { category: null, error: error.message };

    // Keep expense records synchronized if category was renamed
    if (updates.name && updates.name.trim() !== oldName) {
        await supabase
            .from('transactions')
            .update({ category: updates.name.trim() })
            .eq('user_id', userId)
            .eq('type', 'expense')
            .eq('category', oldName);
    }

    return { category: data as ExpenseCategoryRecord, error: null };
}

export async function deleteCategorySafe(
    userId: string,
    category: ExpenseCategoryRecord,
    reassignToName?: string
): Promise<{ error: string | null }> {
    const { count, error: countError } = await supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('type', 'expense')
        .eq('category', category.name);

    if (countError) return { error: countError.message };

    if ((count ?? 0) > 0) {
        if (!reassignToName || reassignToName === category.name) {
            return {
                error: `Cannot delete "${category.name}" because ${count} expense(s) use it. Please select a reassignment category first.`,
            };
        }
        const { error: reassignErr } = await supabase
            .from('transactions')
            .update({ category: reassignToName })
            .eq('user_id', userId)
            .eq('type', 'expense')
            .eq('category', category.name);
        if (reassignErr) return { error: reassignErr.message };
    }

    const { error: delErr } = await supabase
        .from('expense_categories')
        .delete()
        .eq('id', category.id)
        .eq('user_id', userId);

    return { error: delErr ? delErr.message : null };
}

export async function createRecurringExpense(
    userId: string,
    input: RecurringInput
): Promise<{ recurring: RecurringExpenseRecord | null; error: string | null }> {
    const { data, error } = await supabase
        .from('recurring_expenses')
        .insert({
            user_id: userId,
            title: input.title.trim(),
            category: input.category,
            expected_amount: input.expected_amount,
            frequency: input.frequency,
            payment_method: input.payment_method,
            start_date: input.start_date,
            next_due_date: input.next_due_date,
            end_date: input.end_date || null,
            is_active: true,
            reminder_enabled: input.reminder_enabled,
            auto_record: input.auto_record,
        })
        .select()
        .single();

    if (error) return { recurring: null, error: error.message };
    return { recurring: data as RecurringExpenseRecord, error: null };
}

export async function toggleRecurringActive(
    userId: string,
    recurringId: string,
    isActive: boolean
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('recurring_expenses')
        .update({ is_active: isActive })
        .eq('id', recurringId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function deleteRecurringExpense(
    userId: string,
    recurringId: string
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('recurring_expenses')
        .delete()
        .eq('id', recurringId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

function advanceDate(iso: string, frequency: RecurringFrequency): string {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, (m || 1) - 1, d || 1);
    if (frequency === 'weekly') {
        date.setDate(date.getDate() + 7);
    } else if (frequency === 'monthly') {
        date.setMonth(date.getMonth() + 1);
    } else {
        date.setFullYear(date.getFullYear() + 1);
    }
    const ny = date.getFullYear();
    const nm = String(date.getMonth() + 1).padStart(2, '0');
    const nd = String(date.getDate()).padStart(2, '0');
    return `${ny}-${nm}-${nd}`;
}

export async function recordRecurringExpenseNow(
    userId: string,
    rec: RecurringExpenseRecord
): Promise<{ expense: ExpenseRecord | null; nextDueDate: string | null; error: string | null }> {
    // Prevent duplicate generated transaction for the same schedule & due date
    const { count } = await supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('recurring_id', rec.id)
        .eq('transaction_date', rec.next_due_date);

    if ((count ?? 0) > 0) {
        return {
            expense: null,
            nextDueDate: null,
            error: `Expense for ${rec.next_due_date} is already recorded for "${rec.title}".`,
        };
    }

    const methodOpt = PAYMENT_METHOD_OPTIONS.find((m) => m.id === rec.payment_method);
    const { expense, error: createErr } = await createExpense(userId, {
        title: rec.title,
        amount: Number(rec.expected_amount),
        category: rec.category,
        transaction_date: rec.next_due_date,
        payment_method: (rec.payment_method as PaymentMethodId) || 'other',
        account_type: methodOpt?.defaultAccount ?? null,
        description: `Recorded from ${rec.frequency} recurring schedule`,
        recurring_id: rec.id,
    });

    if (createErr || !expense) {
        return { expense: null, nextDueDate: null, error: createErr || 'Failed to record.' };
    }

    const nextDue = advanceDate(rec.next_due_date, rec.frequency);
    const stillActive = rec.end_date ? nextDue <= rec.end_date : true;

    await supabase
        .from('recurring_expenses')
        .update({
            last_recorded_date: rec.next_due_date,
            next_due_date: nextDue,
            is_active: stillActive,
        })
        .eq('id', rec.id)
        .eq('user_id', userId);

    return { expense, nextDueDate: nextDue, error: null };
}

export async function uploadReceipt(
    userId: string,
    file: File
): Promise<{ path: string | null; error: string | null }> {
    if (!ALLOWED_RECEIPT_TYPES.has(file.type)) {
        return {
            path: null,
            error: 'Invalid file type. Allowed: JPG, PNG, WebP, or PDF.',
        };
    }
    if (file.size > MAX_RECEIPT_BYTES) {
        return {
            path: null,
            error: 'File size exceeds 5 MB limit.',
        };
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${userId}/${Date.now()}_${safeName}`;

    const { error } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .upload(storagePath, file, { upsert: false });

    if (error) {
        return { path: null, error: error.message };
    }
    return { path: storagePath, error: null };
}

export async function getReceiptSignedUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .createSignedUrl(path, 300);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
}
