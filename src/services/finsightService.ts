import { fetchCalendarEvents, type CalendarEventRow } from './calendarService';
import type {
    CustodyLoanRow,
    CustodyPersonRow,
    CustodyRepaymentRow,
    CustodyTransactionRow,
} from './custodyService';
import { fetchDashboardDataset } from './dashboardService';
import type { LendingRecordRow, LendingRepaymentRow } from './lendlyService';
import type { SavingsGoalRow, SavingsTransactionRow } from './saveoraService';
import type { ExpenseCategoryRecord } from './spendlyService';
import { supabase } from './supabase';
import type { DashboardDataset } from '../utils/financialCalculations';

export interface FinSightRawDataset {
    dashboard: DashboardDataset;
    lendingRecords: LendingRecordRow[];
    lendingRepayments: LendingRepaymentRow[];
    savingsGoals: SavingsGoalRow[];
    savingsTransactions: SavingsTransactionRow[];
    custodyPeople: CustodyPersonRow[];
    custodyLoans: CustodyLoanRow[];
    custodyRepayments: CustodyRepaymentRow[];
    custodyTransactions: CustodyTransactionRow[];
    expenseCategories: ExpenseCategoryRecord[];
    calendarEvents: CalendarEventRow[];
    monthlyBudgetLimit: number;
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

/**
 * Fetches all existing MONETRA records needed by FinSight strictly read-only.
 * Never creates duplicate records or mutates user balances.
 */
export async function fetchFinSightDataset(userId: string): Promise<{
    dataset: FinSightRawDataset;
    error: string | null;
}> {
    const [
        dashRes,
        lendRes,
        lendRepRes,
        savGoalsRes,
        savTxRes,
        cpRes,
        clRes,
        crRes,
        ctRes,
        catRes,
        calRes,
        userRes,
    ] = await Promise.all([
        fetchDashboardDataset(userId),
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
        supabase.from('custody_people').select('*').eq('user_id', userId),
        supabase.from('custody_loans').select('*').eq('user_id', userId),
        supabase
            .from('custody_repayments')
            .select('*')
            .eq('user_id', userId)
            .order('repayment_date', { ascending: false }),
        supabase
            .from('custody_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false }),
        supabase
            .from('expense_categories')
            .select('*')
            .eq('user_id', userId)
            .order('name', { ascending: true }),
        fetchCalendarEvents(userId),
        supabase.auth.getUser(),
    ]);

    const firstError =
        dashRes.error ||
        (!isMissingRelation(lendRes.error) ? lendRes.error?.message : null) ||
        (!isMissingRelation(lendRepRes.error) ? lendRepRes.error?.message : null) ||
        (!isMissingRelation(savGoalsRes.error) ? savGoalsRes.error?.message : null) ||
        (!isMissingRelation(savTxRes.error) ? savTxRes.error?.message : null) ||
        (!isMissingRelation(cpRes.error) ? cpRes.error?.message : null) ||
        (!isMissingRelation(clRes.error) ? clRes.error?.message : null) ||
        (!isMissingRelation(crRes.error) ? crRes.error?.message : null) ||
        (!isMissingRelation(ctRes.error) ? ctRes.error?.message : null) ||
        (!isMissingRelation(catRes.error) ? catRes.error?.message : null) ||
        calRes.error ||
        null;

    const meta = userRes.data.user?.user_metadata as Record<string, unknown> | undefined;
    const rawLimit = Number(meta?.monthly_expense_limit ?? 0);
    const monthlyBudgetLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 0;

    return {
        dataset: {
            dashboard: dashRes.dataset,
            lendingRecords: isMissingRelation(lendRes.error)
                ? []
                : ((lendRes.data as LendingRecordRow[]) ?? []),
            lendingRepayments: isMissingRelation(lendRepRes.error)
                ? []
                : ((lendRepRes.data as LendingRepaymentRow[]) ?? []),
            savingsGoals: isMissingRelation(savGoalsRes.error)
                ? []
                : ((savGoalsRes.data as SavingsGoalRow[]) ?? []),
            savingsTransactions: isMissingRelation(savTxRes.error)
                ? []
                : ((savTxRes.data as SavingsTransactionRow[]) ?? []),
            custodyPeople: isMissingRelation(cpRes.error)
                ? []
                : ((cpRes.data as CustodyPersonRow[]) ?? []),
            custodyLoans: isMissingRelation(clRes.error)
                ? []
                : ((clRes.data as CustodyLoanRow[]) ?? []),
            custodyRepayments: isMissingRelation(crRes.error)
                ? []
                : ((crRes.data as CustodyRepaymentRow[]) ?? []),
            custodyTransactions: isMissingRelation(ctRes.error)
                ? []
                : ((ctRes.data as CustodyTransactionRow[]) ?? []),
            expenseCategories: isMissingRelation(catRes.error)
                ? []
                : ((catRes.data as ExpenseCategoryRecord[]) ?? []),
            calendarEvents: calRes.events,
            monthlyBudgetLimit,
        },
        error: firstError,
    };
}
