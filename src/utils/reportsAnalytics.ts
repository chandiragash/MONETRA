import type { LendingRecordRow } from '../services/lendlyService';
import type { UnifiedReportTransaction } from '../services/reportsService';

export type CashflowGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface ReportsOverviewMetrics {
    totalIncome: number;
    totalExpenses: number;
    netCashFlow: number;
    totalSavings: number;
    moneyLent: number;
    moneyBorrowed: number;
    outstandingLending: number;
    outstandingBorrowing: number;
    highestIncomeMonth: { label: string; amount: number } | null;
    highestSpendingMonth: { label: string; amount: number } | null;
    averageMonthlyIncome: number;
    averageMonthlyExpenses: number;
    mostUsedExpenseCategory: string;
    expenseByCategory: {
        category: string;
        amount: number;
        percentage: number;
        color: string;
    }[];
}

const CHART_COLORS = [
    '#176F88',
    '#DC5252',
    '#059669',
    '#D97706',
    '#2563EB',
    '#7C3AED',
    '#64748B',
];

function formatMonthLabel(ym: string): string {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
    });
}

export function computeReportsOverview(
    rows: UnifiedReportTransaction[],
    lendingRecords: LendingRecordRow[]
): ReportsOverviewMetrics {
    let totalIncome = 0;
    let totalExpenses = 0;
    let savingsContrib = 0;
    let savingsWithdraw = 0;
    let moneyLentTx = 0;
    let moneyBorrowed = 0;
    let borrowingRepaid = 0;
    let lendingRepaidTx = 0;

    const incMonthMap = new Map<string, number>();
    const expMonthMap = new Map<string, number>();
    const catMap = new Map<string, number>();

    for (const r of rows) {
        const ym = r.date.slice(0, 7);
        switch (r.transactionType) {
            case 'Income':
                totalIncome += r.amount;
                if (ym) incMonthMap.set(ym, (incMonthMap.get(ym) ?? 0) + r.amount);
                break;
            case 'Expense':
                totalExpenses += r.amount;
                if (ym) expMonthMap.set(ym, (expMonthMap.get(ym) ?? 0) + r.amount);
                catMap.set(r.category, (catMap.get(r.category) ?? 0) + r.amount);
                break;
            case 'Savings Contribution':
                savingsContrib += r.amount;
                break;
            case 'Savings Withdrawal':
                savingsWithdraw += r.amount;
                break;
            case 'Lending':
                moneyLentTx += r.amount;
                break;
            case 'Lending Repayment':
                lendingRepaidTx += r.amount;
                break;
            case 'Borrowing':
                moneyBorrowed += r.amount;
                break;
            case 'Borrowing Repayment':
                borrowingRepaid += r.amount;
                break;
            default:
                break;
        }
    }

    const totalLentFromRecords = lendingRecords.reduce(
        (s, l) => s + Number(l.amount_lent || 0),
        0
    );
    const totalRepaidFromRecords = lendingRecords.reduce(
        (s, l) => s + Number(l.amount_repaid || 0),
        0
    );

    const moneyLent = totalLentFromRecords > 0 ? totalLentFromRecords : moneyLentTx;
    const totalRepaid =
        totalRepaidFromRecords > 0 ? totalRepaidFromRecords : lendingRepaidTx;
    const outstandingLending = Math.max(0, moneyLent - totalRepaid);
    const outstandingBorrowing = Math.max(0, moneyBorrowed - borrowingRepaid);

    let highestIncomeMonth: { label: string; amount: number } | null = null;
    for (const [ym, amt] of incMonthMap.entries()) {
        if (!highestIncomeMonth || amt > highestIncomeMonth.amount) {
            highestIncomeMonth = { label: formatMonthLabel(ym), amount: amt };
        }
    }

    let highestSpendingMonth: { label: string; amount: number } | null = null;
    for (const [ym, amt] of expMonthMap.entries()) {
        if (!highestSpendingMonth || amt > highestSpendingMonth.amount) {
            highestSpendingMonth = { label: formatMonthLabel(ym), amount: amt };
        }
    }

    const averageMonthlyIncome =
        incMonthMap.size > 0 ? Math.round(totalIncome / incMonthMap.size) : 0;
    const averageMonthlyExpenses =
        expMonthMap.size > 0 ? Math.round(totalExpenses / expMonthMap.size) : 0;

    const expenseByCategory = Array.from(catMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount], idx) => ({
            category,
            amount,
            percentage:
                totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
            color: CHART_COLORS[idx % CHART_COLORS.length],
        }));

    return {
        totalIncome,
        totalExpenses,
        netCashFlow: totalIncome - totalExpenses,
        totalSavings: Math.max(0, savingsContrib - savingsWithdraw),
        moneyLent,
        moneyBorrowed,
        outstandingLending,
        outstandingBorrowing,
        highestIncomeMonth,
        highestSpendingMonth,
        averageMonthlyIncome,
        averageMonthlyExpenses,
        mostUsedExpenseCategory:
            expenseByCategory.length > 0 ? expenseByCategory[0].category : 'None',
        expenseByCategory,
    };
}

export function computeCashflowTrend(
    rows: UnifiedReportTransaction[],
    granularity: CashflowGranularity
): { label: string; income: number; expense: number; net: number; incPct: number; expPct: number }[] {
    const now = new Date();
    const buckets: { key: string; label: string; income: number; expense: number }[] = [];

    if (granularity === 'daily') {
        for (let i = 6; i >= 0; i--) {
            const d = new Date(now.getTime() - i * 86400000);
            const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
                d.getDate()
            ).padStart(2, '0')}`;
            buckets.push({
                key: iso,
                label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                income: 0,
                expense: 0,
            });
        }
        for (const r of rows) {
            const b = buckets.find((x) => x.key === r.date);
            if (!b) continue;
            if (r.transactionType === 'Income') b.income += r.amount;
            else if (r.transactionType === 'Expense') b.expense += r.amount;
        }
    } else if (granularity === 'weekly') {
        for (let i = 5; i >= 0; i--) {
            const end = new Date(now.getTime() - i * 7 * 86400000);
            const start = new Date(end.getTime() - 6 * 86400000);
            const startIso = start.toISOString().slice(0, 10);
            const endIso = end.toISOString().slice(0, 10);
            let income = 0;
            let expense = 0;
            for (const r of rows) {
                if (r.date < startIso || r.date > endIso) continue;
                if (r.transactionType === 'Income') income += r.amount;
                else if (r.transactionType === 'Expense') expense += r.amount;
            }
            buckets.push({
                key: endIso,
                label: end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                income,
                expense,
            });
        }
    } else if (granularity === 'monthly') {
        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            buckets.push({
                key: ym,
                label: d.toLocaleDateString('en-IN', { month: 'short' }),
                income: 0,
                expense: 0,
            });
        }
        for (const r of rows) {
            const b = buckets.find((x) => r.date.startsWith(x.key));
            if (!b) continue;
            if (r.transactionType === 'Income') b.income += r.amount;
            else if (r.transactionType === 'Expense') b.expense += r.amount;
        }
    } else {
        for (let i = 3; i >= 0; i--) {
            const yr = String(now.getFullYear() - i);
            buckets.push({ key: yr, label: yr, income: 0, expense: 0 });
        }
        for (const r of rows) {
            const b = buckets.find((x) => r.date.startsWith(x.key));
            if (!b) continue;
            if (r.transactionType === 'Income') b.income += r.amount;
            else if (r.transactionType === 'Expense') b.expense += r.amount;
        }
    }

    const max = Math.max(1, ...buckets.map((b) => Math.max(b.income, b.expense)));
    return buckets.map((b) => ({
        label: b.label,
        income: b.income,
        expense: b.expense,
        net: b.income - b.expense,
        incPct: b.income > 0 ? Math.max(6, Math.round((b.income / max) * 100)) : 0,
        expPct: b.expense > 0 ? Math.max(6, Math.round((b.expense / max) * 100)) : 0,
    }));
}

export function safePctChange(current: number, previous: number): string | null {
    if (previous <= 0) return null;
    const pct = Math.round(((current - previous) / previous) * 100);
    return `${pct >= 0 ? '+' : ''}${pct}%`;
}

export function computeMonthlyReport(
    rows: UnifiedReportTransaction[],
    year: number,
    month: number
) {
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    const prevDate = new Date(year, month - 2, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(
        2,
        '0'
    )}`;

    const summarize = (prefix: string) => {
        const scoped = rows.filter((r) => r.date.startsWith(prefix));
        let income = 0;
        let expenses = 0;
        let savingsContrib = 0;
        let savingsWithdraw = 0;
        let lending = 0;
        let borrowing = 0;

        const expCats = new Map<string, number>();
        const incCats = new Map<string, number>();
        const methods = new Map<string, number>();

        for (const r of scoped) {
            if (r.transactionType === 'Income') {
                income += r.amount;
                incCats.set(r.category, (incCats.get(r.category) ?? 0) + r.amount);
            } else if (r.transactionType === 'Expense') {
                expenses += r.amount;
                expCats.set(r.category, (expCats.get(r.category) ?? 0) + r.amount);
            } else if (r.transactionType === 'Savings Contribution') {
                savingsContrib += r.amount;
            } else if (r.transactionType === 'Savings Withdrawal') {
                savingsWithdraw += r.amount;
            } else if (r.transactionType === 'Lending') {
                lending += r.amount;
            } else if (r.transactionType === 'Borrowing') {
                borrowing += r.amount;
            }
            methods.set(r.paymentMethod, (methods.get(r.paymentMethod) ?? 0) + r.amount);
        }

        return {
            scoped,
            income,
            expenses,
            netCashFlow: income - expenses,
            savingsContrib,
            savingsWithdraw,
            lending,
            borrowing,
            expCats,
            incCats,
            methods,
        };
    };

    const current = summarize(ym);
    const previous = summarize(prevYm);

    return {
        ym,
        prevYm,
        current,
        previous,
        incomePct: safePctChange(current.income, previous.income),
        expensePct: safePctChange(current.expenses, previous.expenses),
        savingsPct: safePctChange(current.savingsContrib, previous.savingsContrib),
    };
}

export function computeYearlyReport(rows: UnifiedReportTransaction[], year: number) {
    const prefix = String(year);
    const months = Array.from({ length: 12 }).map((_, idx) => {
        const m = String(idx + 1).padStart(2, '0');
        const label = new Date(year, idx, 1).toLocaleDateString('en-IN', { month: 'short' });
        return { ym: `${prefix}-${m}`, label, income: 0, expense: 0, savings: 0 };
    });

    let annualIncome = 0;
    let annualExpenses = 0;
    let savingsContrib = 0;
    let savingsWithdraw = 0;

    const expCats = new Map<string, number>();
    const incCats = new Map<string, number>();

    for (const r of rows) {
        if (!r.date.startsWith(prefix)) continue;
        const mBucket = months.find((m) => r.date.startsWith(m.ym));
        if (r.transactionType === 'Income') {
            annualIncome += r.amount;
            if (mBucket) mBucket.income += r.amount;
            incCats.set(r.category, (incCats.get(r.category) ?? 0) + r.amount);
        } else if (r.transactionType === 'Expense') {
            annualExpenses += r.amount;
            if (mBucket) mBucket.expense += r.amount;
            expCats.set(r.category, (expCats.get(r.category) ?? 0) + r.amount);
        } else if (r.transactionType === 'Savings Contribution') {
            savingsContrib += r.amount;
            if (mBucket) mBucket.savings += r.amount;
        } else if (r.transactionType === 'Savings Withdrawal') {
            savingsWithdraw += r.amount;
        }
    }

    let highestIncomeMonth: { label: string; amount: number } | null = null;
    let highestExpenseMonth: { label: string; amount: number } | null = null;

    for (const m of months) {
        if (m.income > 0 && (!highestIncomeMonth || m.income > highestIncomeMonth.amount)) {
            highestIncomeMonth = { label: m.label, amount: m.income };
        }
        if (m.expense > 0 && (!highestExpenseMonth || m.expense > highestExpenseMonth.amount)) {
            highestExpenseMonth = { label: m.label, amount: m.expense };
        }
    }

    return {
        months,
        annualIncome,
        annualExpenses,
        netAnnualCashFlow: annualIncome - annualExpenses,
        savingsContrib,
        savingsWithdraw,
        highestIncomeMonth,
        highestExpenseMonth,
        topExpenseCategories: Array.from(expCats.entries()).sort((a, b) => b[1] - a[1]),
        incomeSources: Array.from(incCats.entries()).sort((a, b) => b[1] - a[1]),
    };
}

export function exportUnifiedToCsv(
    rows: UnifiedReportTransaction[],
    filenamePrefix = 'monetra-report'
): void {
    const header = [
        'Date',
        'Title',
        'Source Module',
        'Transaction Type',
        'Category',
        'Amount',
        'Account',
        'Payment Method',
        'Status',
    ];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;

    const lines = rows.map((r) =>
        [
            r.date,
            esc(r.title),
            r.sourceModule,
            r.transactionType,
            esc(r.category),
            String(r.amount),
            r.account,
            esc(r.paymentMethod),
            r.status,
        ].join(',')
    );

    const blob = new Blob([[header.join(','), ...lines].join('\n')], {
        type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
