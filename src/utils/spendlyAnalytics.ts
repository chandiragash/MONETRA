import {
    getPaymentMethodLabel,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
} from '../services/spendlyService';
import { formatCurrency } from './financialCalculations';

export type SpendlyTrendPeriod = '7d' | '30d' | '6m' | '12m' | 'custom';

export interface SpendlySummaryMetrics {
    totalExpenses: number;
    todaysExpenses: number;
    thisWeekExpenses: number;
    thisMonthExpenses: number;
    previousMonthExpenses: number;
    averageDailySpending: number;
    highestSpendingCategory: string;
    highestExpense: ExpenseRecord | null;
}

export interface CategoryBreakdownItem {
    category: string;
    amount: number;
    percentage: number;
    count: number;
    color: string;
}

export interface PaymentMethodStat {
    method: string;
    label: string;
    amount: number;
    count: number;
    percentage: number;
}

export interface SpendlyInsight {
    id: string;
    tone: 'positive' | 'warning' | 'info';
    text: string;
}

function toIso(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function computeSpendlySummary(expenses: ExpenseRecord[]): SpendlySummaryMetrics {
    const now = new Date();
    const todayIso = toIso(now);
    const currentMonth = todayIso.slice(0, 7);

    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevMonthDate.getFullYear()}-${String(
        prevMonthDate.getMonth() + 1
    ).padStart(2, '0')}`;

    const weekStartDate = new Date(now);
    weekStartDate.setDate(now.getDate() - now.getDay());
    const weekStartIso = toIso(weekStartDate);

    let totalExpenses = 0;
    let todaysExpenses = 0;
    let thisWeekExpenses = 0;
    let thisMonthExpenses = 0;
    let previousMonthExpenses = 0;
    let highestExpense: ExpenseRecord | null = null;

    const categoryTotals = new Map<string, number>();

    for (const exp of expenses) {
        const amt = Number(exp.amount || 0);
        const dateStr = (exp.transaction_date || '').slice(0, 10);

        totalExpenses += amt;
        if (dateStr === todayIso) todaysExpenses += amt;
        if (dateStr >= weekStartIso && dateStr <= todayIso) thisWeekExpenses += amt;
        if (dateStr.startsWith(currentMonth)) thisMonthExpenses += amt;
        if (dateStr.startsWith(prevMonth)) previousMonthExpenses += amt;

        if (!highestExpense || amt > Number(highestExpense.amount)) {
            highestExpense = exp;
        }

        categoryTotals.set(
            exp.category || 'Other',
            (categoryTotals.get(exp.category || 'Other') ?? 0) + amt
        );
    }

    const dayOfMonth = Math.max(1, now.getDate());
    const averageDailySpending = Math.round(thisMonthExpenses / dayOfMonth);

    let highestSpendingCategory = 'None';
    let highestCatAmt = 0;
    for (const [cat, amt] of categoryTotals.entries()) {
        if (amt > highestCatAmt) {
            highestCatAmt = amt;
            highestSpendingCategory = cat;
        }
    }

    return {
        totalExpenses,
        todaysExpenses,
        thisWeekExpenses,
        thisMonthExpenses,
        previousMonthExpenses,
        averageDailySpending,
        highestSpendingCategory,
        highestExpense,
    };
}

export function computeCategoryAnalytics(
    expenses: ExpenseRecord[],
    categories: ExpenseCategoryRecord[]
): CategoryBreakdownItem[] {
    const colorMap = new Map<string, string>();
    for (const cat of categories) {
        colorMap.set(cat.name, cat.color);
    }

    const totals = new Map<string, { amount: number; count: number }>();
    let grandTotal = 0;

    for (const exp of expenses) {
        const amt = Number(exp.amount || 0);
        const key = exp.category || 'Other';
        const prev = totals.get(key) ?? { amount: 0, count: 0 };
        totals.set(key, { amount: prev.amount + amt, count: prev.count + 1 });
        grandTotal += amt;
    }

    return Array.from(totals.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([category, info]) => ({
            category,
            amount: info.amount,
            count: info.count,
            percentage: grandTotal > 0 ? Math.round((info.amount / grandTotal) * 100) : 0,
            color: colorMap.get(category) ?? '#176F88',
        }));
}

export function computePaymentMethodAnalytics(
    expenses: ExpenseRecord[]
): PaymentMethodStat[] {
    const map = new Map<string, { amount: number; count: number }>();
    let total = 0;

    for (const exp of expenses) {
        const amt = Number(exp.amount || 0);
        const key = exp.payment_method || 'other';
        const prev = map.get(key) ?? { amount: 0, count: 0 };
        map.set(key, { amount: prev.amount + amt, count: prev.count + 1 });
        total += amt;
    }

    return Array.from(map.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([method, info]) => ({
            method,
            label: getPaymentMethodLabel(method),
            amount: info.amount,
            count: info.count,
            percentage: total > 0 ? Math.round((info.amount / total) * 100) : 0,
        }));
}

export function computeSpendlyTrend(
    expenses: ExpenseRecord[],
    period: SpendlyTrendPeriod,
    customStart?: string,
    customEnd?: string
): { label: string; fullLabel: string; amount: number; pct: number }[] {
    const now = new Date();
    const buckets: { key: string; label: string; fullLabel: string; amount: number }[] = [];

    if (period === '7d') {
        for (let i = 6; i >= 0; i--) {
            const d = new Date(now.getTime() - i * 86400000);
            const iso = toIso(d);
            buckets.push({
                key: iso,
                label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
                fullLabel: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                amount: 0,
            });
        }
        for (const exp of expenses) {
            const b = buckets.find((x) => x.key === exp.transaction_date.slice(0, 10));
            if (b) b.amount += Number(exp.amount || 0);
        }
    } else if (period === '30d') {
        for (let i = 5; i >= 0; i--) {
            const end = new Date(now.getTime() - i * 5 * 86400000);
            const start = new Date(end.getTime() - 4 * 86400000);
            const startIso = toIso(start);
            const endIso = toIso(end);
            const amount = expenses
                .filter((e) => e.transaction_date >= startIso && e.transaction_date <= endIso)
                .reduce((s, e) => s + Number(e.amount || 0), 0);

            buckets.push({
                key: endIso,
                label: end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                fullLabel: `${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`,
                amount,
            });
        }
    } else if (period === '6m' || period === '12m') {
        const count = period === '6m' ? 6 : 12;
        for (let i = count - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const amount = expenses
                .filter((e) => e.transaction_date.startsWith(ym))
                .reduce((s, e) => s + Number(e.amount || 0), 0);

            buckets.push({
                key: ym,
                label: d.toLocaleDateString('en-IN', { month: 'short' }),
                fullLabel: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
                amount,
            });
        }
    } else {
        // Custom range: group by date if <= 14 days, else by month
        const startStr = customStart || toIso(new Date(now.getTime() - 6 * 86400000));
        const endStr = customEnd || toIso(now);
        const ranged = expenses
            .filter((e) => e.transaction_date >= startStr && e.transaction_date <= endStr)
            .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));

        const byDate = new Map<string, number>();
        for (const e of ranged) {
            const k = e.transaction_date.slice(0, 10);
            byDate.set(k, (byDate.get(k) ?? 0) + Number(e.amount || 0));
        }

        for (const [k, amt] of Array.from(byDate.entries()).slice(-12)) {
            const d = new Date(k);
            buckets.push({
                key: k,
                label: Number.isNaN(d.getTime())
                    ? k
                    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                fullLabel: k,
                amount: amt,
            });
        }
    }

    const max = Math.max(1, ...buckets.map((b) => b.amount));
    return buckets.map((b) => ({
        label: b.label,
        fullLabel: b.fullLabel,
        amount: b.amount,
        pct: b.amount > 0 ? Math.max(8, Math.round((b.amount / max) * 100)) : 0,
    }));
}

export function computeSpendlyInsights(
    expenses: ExpenseRecord[],
    summary: SpendlySummaryMetrics,
    categories: CategoryBreakdownItem[]
): SpendlyInsight[] {
    if (expenses.length === 0) return [];

    const insights: SpendlyInsight[] = [];

    if (summary.previousMonthExpenses > 0 && summary.thisMonthExpenses > 0) {
        const diff = summary.thisMonthExpenses - summary.previousMonthExpenses;
        const pct = Math.round((Math.abs(diff) / summary.previousMonthExpenses) * 100);
        if (diff > 0) {
            insights.push({
                id: 'ins-mom-up',
                tone: 'warning',
                text: `Spending increased by ${pct}% (${formatCurrency(diff)}) compared to last month.`,
            });
        } else if (diff < 0) {
            insights.push({
                id: 'ins-mom-down',
                tone: 'positive',
                text: `Spending decreased by ${pct}% (${formatCurrency(Math.abs(diff))}) compared to last month.`,
            });
        }
    }

    if (categories.length > 0) {
        const top = categories[0];
        insights.push({
            id: 'ins-top-cat',
            tone: 'info',
            text: `Highest expense category is ${top.category} at ${formatCurrency(top.amount)} (${top.percentage}% of total).`,
        });
    }

    // Highest spending day
    const byDay = new Map<string, number>();
    for (const e of expenses) {
        const d = e.transaction_date.slice(0, 10);
        byDay.set(d, (byDay.get(d) ?? 0) + Number(e.amount || 0));
    }
    let topDay = '';
    let topDayAmt = 0;
    for (const [d, amt] of byDay.entries()) {
        if (amt > topDayAmt) {
            topDay = d;
            topDayAmt = amt;
        }
    }
    if (topDay) {
        insights.push({
            id: 'ins-top-day',
            tone: 'info',
            text: `Highest spending day was ${topDay} with ${formatCurrency(topDayAmt)} recorded.`,
        });
    }

    insights.push({
        id: 'ins-avg-daily',
        tone: 'info',
        text: `Average daily spending this month is ${formatCurrency(summary.averageDailySpending)}.`,
    });

    return insights;
}

export function exportExpensesToCsv(expenses: ExpenseRecord[]): void {
    const header = ['Title', 'Category', 'Amount', 'Date', 'Payment Method', 'Description'];
    const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;

    const rows = expenses.map((e) =>
        [
            escapeCell(e.title),
            escapeCell(e.category),
            String(e.amount),
            e.transaction_date.slice(0, 10),
            escapeCell(getPaymentMethodLabel(e.payment_method)),
            escapeCell(e.description || ''),
        ].join(',')
    );

    const csvContent = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `monetra-spendly-expenses-${toIso(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
