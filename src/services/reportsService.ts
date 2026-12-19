import { supabase } from './supabase';
import {
    deriveLendingStatus,
    getStatusLabel,
    type LendingRecordRow,
    type LendingRepaymentRow,
} from './lendlyService';
import type { SavingsTransactionRow } from './saveoraService';
import type { CustodyPersonRow, CustodyTransactionRow } from './custodyService';
import type { TransactionRecord } from '../utils/financialCalculations';

export type SourceModule =
    | 'Spendly'
    | 'Inflow'
    | 'Lendly'
    | 'Borrowing'
    | 'Saveora'
    | 'Custody'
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
    | 'Custody Received'
    | 'Custody Returned'
    | 'Custody Transfer'
    | 'Custody Reversal'
    | 'Custody Adjustment'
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
    custodyPeople: CustodyPersonRow[];
    custodyTransactions: CustodyTransactionRow[];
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
    const [txRes, lendRes, repRes, savRes, cpRes, ctRes] = await Promise.all([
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
        supabase
            .from('custody_people')
            .select('*')
            .eq('user_id', userId),
        supabase
            .from('custody_transactions')
            .select('*')
            .eq('user_id', userId)
            .order('transaction_date', { ascending: false }),
    ]);

    const firstErr =
        (!isMissingRelation(txRes.error) ? txRes.error?.message : null) ||
        (!isMissingRelation(lendRes.error) ? lendRes.error?.message : null) ||
        (!isMissingRelation(repRes.error) ? repRes.error?.message : null) ||
        (!isMissingRelation(savRes.error) ? savRes.error?.message : null) ||
        (!isMissingRelation(cpRes.error) ? cpRes.error?.message : null) ||
        (!isMissingRelation(ctRes.error) ? ctRes.error?.message : null) ||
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
            custodyPeople: isMissingRelation(cpRes.error)
                ? []
                : ((cpRes.data as CustodyPersonRow[]) ?? []),
            custodyTransactions: isMissingRelation(ctRes.error)
                ? []
                : ((ctRes.data as CustodyTransactionRow[]) ?? []),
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

    // Add Custody transactions separately from earned income & ordinary expenses
    const custodyPeopleMap = new Map<string, string>(
        (raw.custodyPeople ?? []).map((p) => [p.id, p.name])
    );

    for (const ctx of raw.custodyTransactions ?? []) {
        const personName = ctx.person_id
            ? custodyPeopleMap.get(ctx.person_id) ?? null
            : null;
        let transactionType: UnifiedTxType;
        let title: string;
        switch (ctx.transaction_type) {
            case 'money_received':
                transactionType = 'Custody Received';
                title = personName ? `Custody from ${personName}` : 'Custody Money Received';
                break;
            case 'money_returned':
                transactionType = 'Custody Returned';
                title = personName ? `Returned Custody to ${personName}` : 'Custody Money Returned';
                break;
            case 'cash_to_bank':
                transactionType = 'Custody Transfer';
                title = 'Custody Transfer: Cash → Bank';
                break;
            case 'bank_to_cash':
                transactionType = 'Custody Transfer';
                title = 'Custody Transfer: Bank → Cash';
                break;
            case 'reversal':
                transactionType = 'Custody Reversal';
                title = personName ? `Custody Reversal (${personName})` : 'Custody Reversal';
                break;
            default:
                transactionType = 'Custody Adjustment';
                title = personName ? `Custody Adjustment (${personName})` : 'Custody Adjustment';
                break;
        }

        const acctDisplay =
            ctx.storage_location === 'cash_to_bank'
                ? 'CASH → BANK'
                : ctx.storage_location === 'bank_to_cash'
                  ? 'BANK → CASH'
                  : ctx.storage_location.toUpperCase();

        unified.push({
            id: `cs-${ctx.id}`,
            originalId: ctx.id,
            userId: ctx.user_id,
            date: (ctx.transaction_date || '').slice(0, 10),
            title,
            sourceModule: 'Custody',
            transactionType,
            category: 'Custody',
            amount: Number(ctx.amount || 0),
            account: acctDisplay,
            paymentMethod: ctx.storage_location.replace(/_/g, ' '),
            status: ctx.is_reversed ? 'Reversed' : 'Completed',
            description: ctx.notes ?? null,
            personName,
            openRoute: '/custody',
        });
    }

    return unified.sort((a, b) => b.date.localeCompare(a.date));
}
