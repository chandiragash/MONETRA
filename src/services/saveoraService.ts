import { supabase } from './supabase';
import type { AccountKind, AccountRecord } from '../utils/financialCalculations';

export type GoalStatus =
    | 'not_started'
    | 'in_progress'
    | 'completed'
    | 'paused'
    | 'cancelled';

export type GoalPriority = 'High' | 'Medium' | 'Low';

export type SaveoraPaymentMethodId =
    | 'cash'
    | 'upi'
    | 'bank_transfer'
    | 'debit_card'
    | 'other';

export interface SavingsGoalRow {
    id: string;
    user_id: string;
    goal_name: string;
    target_amount: number;
    saved_amount: number;
    target_date: string | null;
    category: string;
    priority: GoalPriority;
    description: string | null;
    icon: string | null;
    status: GoalStatus;
    completed: boolean;
    created_at: string;
    updated_at: string;
}

export interface SavingsTransactionRow {
    id: string;
    user_id: string;
    goal_id: string | null;
    goal_name: string;
    transaction_type: 'contribution' | 'withdrawal';
    amount: number;
    transaction_date: string;
    account_id: string | null;
    account_type: AccountKind | null;
    payment_method: SaveoraPaymentMethodId | string;
    notes: string | null;
    created_at: string;
}

export interface CreateGoalInput {
    goal_name: string;
    target_amount: number;
    initial_savings?: number;
    target_date?: string | null;
    category: string;
    priority: GoalPriority;
    description?: string;
    icon?: string;
    source_account?: AccountRecord | null;
}

export const GOAL_CATEGORIES: string[] = [
    'Emergency Fund',
    'Education',
    'Travel',
    'Vehicle',
    'House',
    'Gadgets',
    'Shopping',
    'Wedding',
    'Investment',
    'Other',
];

export const GOAL_ICON_OPTIONS: { id: string; label: string }[] = [
    { id: 'piggy-bank', label: 'Piggy Bank' },
    { id: 'shield', label: 'Emergency' },
    { id: 'graduation-cap', label: 'Education' },
    { id: 'plane', label: 'Travel' },
    { id: 'car', label: 'Vehicle' },
    { id: 'home', label: 'House' },
    { id: 'smartphone', label: 'Gadgets' },
    { id: 'shopping-bag', label: 'Shopping' },
    { id: 'heart', label: 'Wedding' },
    { id: 'trending-up', label: 'Investment' },
];

export const SAVEORA_PAYMENT_METHODS: {
    id: SaveoraPaymentMethodId;
    label: string;
    defaultAccount: AccountKind | null;
}[] = [
    { id: 'cash', label: 'Cash', defaultAccount: 'cash' },
    { id: 'upi', label: 'UPI', defaultAccount: 'bank' },
    { id: 'bank_transfer', label: 'Bank Transfer', defaultAccount: 'bank' },
    { id: 'debit_card', label: 'Debit Card', defaultAccount: 'bank' },
    { id: 'other', label: 'Other', defaultAccount: null },
];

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

export function getSaveoraMethodLabel(method: string): string {
    return (
        SAVEORA_PAYMENT_METHODS.find((m) => m.id === method)?.label ??
        method.replace(/_/g, ' ')
    );
}

export function getGoalStatusLabel(status: GoalStatus): string {
    switch (status) {
        case 'not_started':
            return 'Not Started';
        case 'in_progress':
            return 'In Progress';
        case 'completed':
            return 'Completed';
        case 'paused':
            return 'Paused';
        case 'cancelled':
            return 'Cancelled';
    }
}

export function computeGoalCurrentSavings(
    goal: SavingsGoalRow,
    transactions: SavingsTransactionRow[]
): number {
    const goalTx = transactions.filter((t) => t.goal_id === goal.id);
    if (goalTx.length === 0) return Number(goal.saved_amount || 0);

    const net = goalTx.reduce((sum, tx) => {
        const amt = Number(tx.amount || 0);
        return tx.transaction_type === 'contribution' ? sum + amt : sum - amt;
    }, 0);

    return Math.max(0, net);
}

export async function fetchSaveoraData(userId: string): Promise<{
    goals: SavingsGoalRow[];
    transactions: SavingsTransactionRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [goalsRes, txRes, accRes] = await Promise.all([
        supabase
            .from('savings_goals')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false }),
        supabase
            .from('savings_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false }),
        supabase.from('accounts').select('*').eq('user_id', userId),
    ]);

    const missing = isMissingRelation(goalsRes.error) || isMissingRelation(txRes.error);
    if (missing) {
        return {
            goals: [],
            transactions: [],
            accounts: isMissingRelation(accRes.error)
                ? []
                : ((accRes.data as AccountRecord[]) ?? []),
            tablesMissing: true,
            error: null,
        };
    }

    const firstError = goalsRes.error?.message || txRes.error?.message || null;
    return {
        goals: (goalsRes.data as SavingsGoalRow[]) ?? [],
        transactions: (txRes.data as SavingsTransactionRow[]) ?? [],
        accounts: isMissingRelation(accRes.error)
            ? []
            : ((accRes.data as AccountRecord[]) ?? []),
        tablesMissing: false,
        error: firstError,
    };
}

export async function createSavingsGoal(
    userId: string,
    input: CreateGoalInput
): Promise<{ goal: SavingsGoalRow | null; error: string | null }> {
    const initial = Number(input.initial_savings || 0);
    const target = Number(input.target_amount);
    const isCompleted = initial >= target;
    const status: GoalStatus = isCompleted
        ? 'completed'
        : initial > 0
          ? 'in_progress'
          : 'not_started';

    const { data, error } = await supabase
        .from('savings_goals')
        .insert({
            user_id: userId,
            goal_name: input.goal_name.trim(),
            target_amount: target,
            saved_amount: initial,
            target_date: input.target_date || null,
            category: input.category,
            priority: input.priority,
            description: input.description?.trim() || null,
            icon: input.icon || 'piggy-bank',
            status,
            completed: isCompleted,
        })
        .select()
        .single();

    if (error || !data) {
        return { goal: null, error: error?.message || 'Unable to create goal.' };
    }

    const goal = data as SavingsGoalRow;

    if (initial > 0) {
        const todayIso = new Date().toISOString().slice(0, 10);
        await supabase.from('savings_transactions').insert({
            user_id: userId,
            goal_id: goal.id,
            goal_name: goal.goal_name,
            transaction_type: 'contribution',
            amount: initial,
            transaction_date: todayIso,
            account_id: input.source_account?.id ?? null,
            account_type: input.source_account?.account_type ?? null,
            payment_method:
                input.source_account?.account_type === 'cash' ? 'cash' : 'bank_transfer',
            notes: 'Initial savings contribution',
        });

        await supabase.from('transactions').insert({
            user_id: userId,
            title: `Saved for ${goal.goal_name}`,
            category: 'Savings',
            amount: initial,
            type: 'savings_allocation',
            payment_method:
                input.source_account?.account_type === 'cash' ? 'cash' : 'bank_transfer',
            account_type: input.source_account?.account_type ?? null,
            transaction_date: todayIso,
            description: 'Initial goal savings allocation',
        });
    }

    return { goal, error: null };
}

export async function updateSavingsGoal(
    userId: string,
    goalId: string,
    updates: Partial<
        Pick<
            SavingsGoalRow,
            | 'goal_name'
            | 'target_amount'
            | 'target_date'
            | 'category'
            | 'priority'
            | 'description'
            | 'icon'
            | 'status'
            | 'completed'
        >
    >
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('savings_goals')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', goalId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function deleteSavingsGoal(
    userId: string,
    goalId: string
): Promise<{ error: string | null }> {
    // Historical savings_transactions remain preserved via ON DELETE SET NULL
    const { error } = await supabase
        .from('savings_goals')
        .delete()
        .eq('id', goalId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function recordSavingsTransfer(
    userId: string,
    input: {
        goal: SavingsGoalRow;
        currentSaved: number;
        transaction_type: 'contribution' | 'withdrawal';
        amount: number;
        transaction_date: string;
        account: AccountRecord | null;
        payment_method: SaveoraPaymentMethodId;
        notes?: string;
    }
): Promise<{ error: string | null }> {
    if (input.amount <= 0) {
        return { error: 'Amount must be greater than zero.' };
    }

    if (input.transaction_type === 'contribution') {
        if (input.goal.status === 'paused' || input.goal.status === 'cancelled') {
            return {
                error: `Cannot add savings to a ${getGoalStatusLabel(input.goal.status).toLowerCase()} goal.`,
            };
        }
    } else if (input.amount > input.currentSaved) {
        return {
            error: `Withdrawal cannot exceed available goal savings (₹${input.currentSaved.toLocaleString('en-IN')}).`,
        };
    }

    const { error: txErr } = await supabase.from('savings_transactions').insert({
        user_id: userId,
        goal_id: input.goal.id,
        goal_name: input.goal.goal_name,
        transaction_type: input.transaction_type,
        amount: input.amount,
        transaction_date: input.transaction_date,
        account_id: input.account?.id ?? null,
        account_type: input.account?.account_type ?? null,
        payment_method: input.payment_method,
        notes: input.notes?.trim() || null,
    });

    if (txErr) return { error: txErr.message };

    const nextSaved =
        input.transaction_type === 'contribution'
            ? input.currentSaved + input.amount
            : Math.max(0, input.currentSaved - input.amount);

    const target = Number(input.goal.target_amount);
    const completed = nextSaved >= target;
    let nextStatus: GoalStatus;
    if (completed) {
        nextStatus = 'completed';
    } else if (nextSaved > 0) {
        nextStatus = 'in_progress';
    } else {
        nextStatus = 'not_started';
    }

    await supabase
        .from('savings_goals')
        .update({
            saved_amount: nextSaved,
            completed,
            status: nextStatus,
            updated_at: new Date().toISOString(),
        })
        .eq('id', input.goal.id)
        .eq('user_id', userId);

    // Log allocation/withdrawal in shared transactions (does NOT change Total Money)
    await supabase.from('transactions').insert({
        user_id: userId,
        title:
            input.transaction_type === 'contribution'
                ? `Saved for ${input.goal.goal_name}`
                : `Withdrew from ${input.goal.goal_name}`,
        category: 'Savings',
        amount: input.amount,
        type:
            input.transaction_type === 'contribution'
                ? 'savings_allocation'
                : 'savings_withdrawal',
        payment_method: input.payment_method,
        account_type: input.account?.account_type ?? null,
        transaction_date: input.transaction_date,
        description: input.notes?.trim() || null,
    });

    return { error: null };
}
