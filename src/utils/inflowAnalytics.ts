import {
    getInflowMethodLabel,
    type IncomeRecord,
} from '../services/inflowService';
import type { LendingRepaymentRow } from '../services/lendlyService';
import type { TransactionRecord } from './financialCalculations';

export interface InflowSummaryMetrics {
    totalEarnedIncome: number;
    incomeThisMonth: number;
    incomeToday: number;
    incomeThisWeek: number;
    incomeThisYear: number;
    averageMonthlyIncome: number;
    borrowedReceived: number;
    lendingRepaymentsReceived: number;
    highestIncomeMonth: { label: string; amount: number } | null;
    lowestIncomeMonth: { label: string; amount: number } | null;
    incomeGrowthPct: number | null;
}

export interface IncomeSourceSlice {
    category: string;
    amount: number;
    percentage: number;
    count: number;
    color: string;
}

const SOURCE_COLORS = [
    '#059669',
    '#176F88',
    '#101827',
    '#0D9488',
    '#2563EB',
    '#D97706',
    '#64748B',
];

function toIso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
    ).padStart(2, '0')}`;
}

export function computeInflowSummary(
    incomes: IncomeRecord[],
    otherTransactions: TransactionRecord[],
    lendingRepayments: LendingRepaymentRow[]
): InflowSummaryMetrics {
    const now = new Date();
    const todayIso = toIso(now);
    const currentMonth = todayIso.slice(0, 7);
    const currentYear = todayIso.slice(0, 4);

    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevMonthDate.getFullYear()}-${String(
        prevMonthDate.getMonth() + 1
    ).padStart(2, '0')}`;

    const weekStartDate = new Date(now);
    weekStartDate.setDate(now.getDate() - now.getDay());
    const weekStartIso = toIso(weekStartDate);

    let totalEarnedIncome = 0;
    let incomeThisMonth = 0;
    let prevMonthIncome = 0;
    let incomeToday = 0;
    let incomeThisWeek = 0;
    let incomeThisYear = 0;

    const monthMap = new Map<string, number>();

    for (const inc of incomes) {
        const amt = Number(inc.amount || 0);
        const dateStr = (inc.transaction_date || '').slice(0, 10);
        const ym = dateStr.slice(0, 7);

        totalEarnedIncome += amt;
        if (dateStr === todayIso) incomeToday += amt;
        if (dateStr >= weekStartIso && dateStr <= todayIso) incomeThisWeek += amt;
        if (ym === currentMonth) incomeThisMonth += amt;
        if (ym === prevMonth) prevMonthIncome += amt;
        if (dateStr.startsWith(currentYear)) incomeThisYear += amt;

        if (ym) {
            monthMap.set(ym, (monthMap.get(ym) ?? 0) + amt);
        }
    }

    const monthEntries = Array.from(monthMap.entries()).map(([ym, amount]) => {
        const [y, m] = ym.split('-').map(Number);
        const label = new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-IN', {
            month: 'short',
            year: 'numeric',
        });
        return { label, amount };
    });

    const averageMonthlyIncome =
        monthEntries.length > 0 ? Math.round(totalEarnedIncome / monthEntries.length) : 0;

    let highestIncomeMonth: { label: string; amount: number } | null = null;
    let lowestIncomeMonth: { label: string; amount: number } | null = null;

    for (const entry of monthEntries) {
        if (!highestIncomeMonth || entry.amount > highestIncomeMonth.amount) {
            highestIncomeMonth = entry;
        }
        if (!lowestIncomeMonth || entry.amount < lowestIncomeMonth.amount) {
            lowestIncomeMonth = entry;
        }
    }

    const incomeGrowthPct =
        prevMonthIncome > 0
            ? Math.round(((incomeThisMonth - prevMonthIncome) / prevMonthIncome) * 100)
            : null;

    // Separate Borrowed Money & Lending Repayments (never counted as earned income)
    const borrowedReceived = otherTransactions
        .filter((t) => t.type === 'borrowing')
        .reduce((s, t) => s + Number(t.amount || 0), 0);

    const repaymentsFromLendly = lendingRepayments.reduce(
        (s, r) => s + Number(r.amount || 0),
        0
    );
    const repaymentsFromTx = otherTransactions
        .filter((t) => t.type === 'lending_repayment')
        .reduce((s, t) => s + Number(t.amount || 0), 0);

    const lendingRepaymentsReceived =
        repaymentsFromLendly > 0 ? repaymentsFromLendly : repaymentsFromTx;

    return {
        totalEarnedIncome,
        incomeThisMonth,
        incomeToday,
        incomeThisWeek,
        incomeThisYear,
        averageMonthlyIncome,
        borrowedReceived,
        lendingRepaymentsReceived,
        highestIncomeMonth,
        lowestIncomeMonth,
        incomeGrowthPct,
    };
}

export function computeIncomeSourceBreakdown(incomes: IncomeRecord[]): IncomeSourceSlice[] {
    const map = new Map<string, { amount: number; count: number }>();
    let total = 0;

    for (const inc of incomes) {
        const amt = Number(inc.amount || 0);
        const key = inc.category || 'Other Income';
        const prev = map.get(key) ?? { amount: 0, count: 0 };
        map.set(key, { amount: prev.amount + amt, count: prev.count + 1 });
        total += amt;
    }

    return Array.from(map.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([category, info], idx) => ({
            category,
            amount: info.amount,
            count: info.count,
            percentage: total > 0 ? Math.round((info.amount / total) * 100) : 0,
            color: SOURCE_COLORS[idx % SOURCE_COLORS.length],
        }));
}

export function computeIncomePaymentBreakdown(
    incomes: IncomeRecord[]
): { method: string; label: string; amount: number; count: number; percentage: number }[] {
    const map = new Map<string, { amount: number; count: number }>();
    let total = 0;

    for (const inc of incomes) {
        const amt = Number(inc.amount || 0);
        const key = inc.payment_method || 'other';
        const prev = map.get(key) ?? { amount: 0, count: 0 };
        map.set(key, { amount: prev.amount + amt, count: prev.count + 1 });
        total += amt;
    }

    return Array.from(map.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([method, info]) => ({
            method,
            label: getInflowMethodLabel(method),
            amount: info.amount,
            count: info.count,
            percentage: total > 0 ? Math.round((info.amount / total) * 100) : 0,
        }));
}

export function computeIncomeMonthlyTrend(
    incomes: IncomeRecord[],
    monthsCount = 6
): { label: string; fullLabel: string; amount: number; pct: number }[] {
    const now = new Date();
    const buckets: { ym: string; label: string; fullLabel: string; amount: number }[] = [];

    for (let i = monthsCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        buckets.push({
            ym,
            label: d.toLocaleDateString('en-IN', { month: 'short' }),
            fullLabel: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
            amount: 0,
        });
    }

    for (const inc of incomes) {
        const b = buckets.find((x) => inc.transaction_date.startsWith(x.ym));
        if (b) b.amount += Number(inc.amount || 0);
    }

    const max = Math.max(1, ...buckets.map((b) => b.amount));
    return buckets.map((b) => ({
        label: b.label,
        fullLabel: b.fullLabel,
        amount: b.amount,
        pct: b.amount > 0 ? Math.max(8, Math.round((b.amount / max) * 100)) : 0,
    }));
}

export function exportIncomeToCsv(incomes: IncomeRecord[]): void {
    const header = ['Title', 'Category', 'Amount', 'Date', 'Payment Method', 'Account', 'Notes'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;

    const rows = incomes.map((i) =>
        [
            esc(i.title),
            esc(i.category),
            String(i.amount),
            i.transaction_date.slice(0, 10),
            esc(getInflowMethodLabel(i.payment_method)),
            i.account_type ? i.account_type.toUpperCase() : 'NONE',
            esc(i.description || ''),
        ].join(',')
    );

    const blob = new Blob([[header.join(','), ...rows].join('\n')], {
        type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `monetra-inflow-income-${toIso(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
