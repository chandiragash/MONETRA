import { supabase } from './supabase';
import {
    deriveLendingStatus,
    getStatusLabel,
    type LendingRecordRow,
    type LendingRepaymentRow,
} from './lendlyService';
import type { SavingsTransactionRow } from './saveoraService';
import type { TransactionRecord } from '../utils/financialCalculations';

export type SourceModule =
    | 'Spendly'
    | 'Inflow'
    | 'Lendly'
    | 'Borrowing'
    | 'Saveora'
    | 'Account Converter';

export type UnifiedTxType =
    | 'Income'
    | 'Expense'
    | 'Lending'
    | 'Borrowing'
    | 'Lending Repayment'
    | 'Borrowing Repayment'
    | 'Savings Contribution'
    | 'Savings Withdrawal'
    | 'Internal Transfer'
    | 'Other Receipts';

export interface UnifiedReportTransaction {
    id: string;
    originalId: string;
    userId: string;
    date: string;
    title: string;
    sourceModule: SourceModule;
    transactionType: UnifiedTxType;
    category: string;
    amount: number;
    account: string;
    paymentMethod: string;
    status: string;
    description: string | null;
    personName: string | null;
    openRoute: string;
    availableDeducted?: number | null;
    savingsDeducted?: number | null;
}

export interface ReportsRawData {
    transactions: (TransactionRecord & {
        account_type?: string | null;
        description?: string | null;
        due_date?: string | null;
    })[];
    lendingRecords: LendingRecordRow[];
    lendingRepayments: LendingRepaymentRow[];
    savingsTransactions: SavingsTransactionRow[];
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

export async function fetchReportsRawData(userId: string): Promise<{
    data: ReportsRawData;
    error: string | null;
}> {
    const [txRes, lendRes, repRes, savRes] = await Promise.all([
        supabase
            .from('transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false }),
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
            .from('savings_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false }),
    ]);

    const firstErr =
        (!isMissingRelation(txRes.error) ? txRes.error?.message : null) ||
        (!isMissingRelation(lendRes.error) ? lendRes.error?.message : null) ||
        (!isMissingRelation(repRes.error) ? repRes.error?.message : null) ||
        (!isMissingRelation(savRes.error) ? savRes.error?.message : null) ||
        null;

    return {
        data: {
            transactions: isMissingRelation(txRes.error)
                ? []
                : ((txRes.data as ReportsRawData['transactions']) ?? []),
            lendingRecords: isMissingRelation(lendRes.error)
                ? []
                : ((lendRes.data as LendingRecordRow[]) ?? []),
            lendingRepayments: isMissingRelation(repRes.error)
                ? []
                : ((repRes.data as LendingRepaymentRow[]) ?? []),
            savingsTransactions: isMissingRelation(savRes.error)
                ? []
                : ((savRes.data as SavingsTransactionRow[]) ?? []),
        },
        error: firstErr,
    };
}

export function buildUnifiedTransactions(
    raw: ReportsRawData
): UnifiedReportTransaction[] {
    const unified: UnifiedReportTransaction[] = [];

    // Map transactions (excluding savings_allocation/withdrawal if savings_transactions exists to avoid duplicates)
    const hasSaveoraRows = raw.savingsTransactions.length > 0;

    for (const tx of raw.transactions) {
        if (
            hasSaveoraRows &&
            (tx.type === 'savings_allocation' || tx.type === 'savings_withdrawal')
        ) {
            continue;
        }

        let sourceModule: SourceModule;
        let transactionType: UnifiedTxType;
        let openRoute: string;

        switch (tx.type) {
            case 'income':
                sourceModule = 'Inflow';
                transactionType = 'Income';
                openRoute = '/inflow';
                break;
            case 'expense':
                sourceModule = 'Spendly';
                transactionType = 'Expense';
                openRoute = '/spendly';
                break;
            case 'lending':
                sourceModule = 'Lendly';
                transactionType = 'Lending';
                openRoute = '/lendly';
                break;
            case 'lending_repayment':
                sourceModule = 'Lendly';
                transactionType = 'Lending Repayment';
                openRoute = '/lendly';
                break;
            case 'borrowing':
                sourceModule = 'Borrowing';
                transactionType = 'Borrowing';
                openRoute = '/inflow';
                break;
            case 'borrowing_repayment':
                sourceModule = 'Borrowing';
                transactionType = 'Borrowing Repayment';
                openRoute = '/inflow';
                break;
            case 'savings_allocation':
                sourceModule = 'Saveora';
                transactionType = 'Savings Contribution';
                openRoute = '/saveora';
                break;
            case 'savings_withdrawal':
                sourceModule = 'Saveora';
                transactionType = 'Savings Withdrawal';
                openRoute = '/saveora';
                break;
            case 'transfer':
                sourceModule = 'Account Converter';
                transactionType = 'Internal Transfer';
                openRoute = '/convert';
                break;
            default:
                sourceModule = 'Inflow';
                transactionType = 'Other Receipts';
                openRoute = '/inflow';
                break;
        }

        unified.push({
            id: `tx-${tx.id}`,
            originalId: tx.id,
            userId: tx.user_id,
            date: (tx.transaction_date || '').slice(0, 10),
            title: tx.title,
            sourceModule,
            transactionType,
            category: tx.category || 'Other',
            amount: Number(tx.amount || 0),
            account: (tx.account_type || tx.payment_method || 'none').toUpperCase(),
            paymentMethod: (tx.payment_method || 'other').replace(/_/g, ' '),
            status: 'Completed',
            description: tx.description ?? null,
            personName: tx.person_name ?? null,
            openRoute,
            availableDeducted: tx.available_deducted ?? null,
            savingsDeducted: tx.savings_deducted ?? null,
        });
    }

    // Add Saveora transactions directly from savings_transactions
    for (const stx of raw.savingsTransactions) {
        unified.push({
            id: `sv-${stx.id}`,
            originalId: stx.id,
            userId: stx.user_id,
            date: (stx.transaction_date || '').slice(0, 10),
            title: stx.goal_name,
            sourceModule: 'Saveora',
            transactionType:
                stx.transaction_type === 'contribution'
                    ? 'Savings Contribution'
                    : 'Savings Withdrawal',
            category: 'Savings',
            amount: Number(stx.amount || 0),
            account: (stx.account_type || 'RESERVE').toUpperCase(),
            paymentMethod: (stx.payment_method || 'other').replace(/_/g, ' '),
            status: 'Completed',
            description: stx.notes ?? null,
            personName: null,
            openRoute: '/saveora',
        });
    }

    // Include Lendly statuses if lending_records has entries not in transactions
    const txLendingCount = raw.transactions.filter((t) => t.type === 'lending').length;
    if (txLendingCount === 0 && raw.lendingRecords.length > 0) {
        for (const lr of raw.lendingRecords) {
            const st = deriveLendingStatus(lr);
            unified.push({
                id: `ln-${lr.id}`,
                originalId: lr.id,
                userId: lr.user_id,
                date: (lr.lending_date || '').slice(0, 10),
                title: `Lent to ${lr.borrower_name}`,
                sourceModule: 'Lendly',
                transactionType: 'Lending',
                category: 'Lending',
                amount: Number(lr.amount_lent || 0),
                account: (lr.account_type || 'NONE').toUpperCase(),
                paymentMethod: (lr.payment_method || 'other').replace(/_/g, ' '),
                status: getStatusLabel(st),
                description: lr.notes ?? null,
                personName: lr.borrower_name,
                openRoute: '/lendly',
            });
        }
    }

    return unified.sort((a, b) => b.date.localeCompare(a.date));
}
