import type { FinSightRawDataset } from '../services/finsightService';
import { deriveLendingStatus } from '../services/lendlyService';
import { DEFAULT_EXPENSE_CATEGORIES } from '../services/spendlyService';
import {
    computeFinancialSummary,
    type TransactionRecord,
} from './financialCalculations';

export type FinSightDatePreset =
    | 'this_week'
    | 'this_month'
    | 'last_month'
    | 'last_3_months'
    | 'last_6_months'
    | 'this_year'
    | 'custom';

export type FinSightComparisonMode =
    | 'current_vs_prev_month'
    | 'custom_months'
    | 'current_vs_prev_year';

export type FinSightCategoryInsightTone = 'positive' | 'info' | 'warning' | 'critical';

export interface DateRangeResult {
    startDate: string;
    endDate: string;
    label: string;
    isValid: boolean;
    error: string | null;
}

export interface MonthlyCashFlowBucket {
    ym: string;
    label: string;
    earnedIncome: number;
    expenses: number;
    netCashFlow: number;
    savingsContributions: number;
    savingsWithdrawals: number;
    netSavingsFlow: number;
}

export interface FinSightCategorySlice {
    category: string;
    amount: number;
    percentage: number;
    txCount: number;
    color: string;
    prevPeriodAmount: number;
    changePct: number | null;
}

export interface FinSightActivityItem {
    id: string;
    date: string;
    title: string;
    category: string;
    classification: string;
    moduleName: string;
    amount: number;
    direction: 'in' | 'out' | 'neutral';
    route: string;
}

export interface FinSightOverviewMetrics {
    totalEarnedIncome: number;
    totalExpenses: number;
    netCashFlow: number;
    totalSavingsBalance: number;
    periodSavingsContributions: number;
    periodSavingsWithdrawals: number;
    moneyLentOutstanding: number;
    moneyBorrowedOutstanding: number;
    custodyHeldTotal: number;
    custodyCashHeld: number;
    custodyBankHeld: number;
    cashBalance: number;
    bankBalance: number;
    availableToSpend: number;
    netPersonalMoney: number;
    monthlySeries: MonthlyCashFlowBucket[];
    rangeIncomeVsExpenseSeries: {
        label: string;
        earnedIncome: number;
        expenses: number;
        net: number;
    }[];
    categoryDistribution: FinSightCategorySlice[];
    recentActivity: FinSightActivityItem[];
    performanceSummary: {
        highestIncomeMonth: { label: string; amount: number } | null;
        highestExpenseMonth: { label: string; amount: number } | null;
        bestNetCashFlowMonth: { label: string; amount: number } | null;
        savingsRatePct: number | null;
        expenseToIncomeRatioPct: number | null;
        averageMonthlyIncome: number;
        averageMonthlyExpenses: number;
    };
}

export interface FinSightSpendingAnalysis {
    hasEnoughData: boolean;
    totalSpent: number;
    transactionCount: number;
    daysInSpan: number;
    activeSpendDays: number;
    averageDailySpend: number;
    averagePerActiveDay: number;
    averageMonthlySpend: number;
    highestCategory: FinSightCategorySlice | null;
    lowestActiveCategory: FinSightCategorySlice | null;
    allCategories: FinSightCategorySlice[];
    monthlyCategoryTrends: {
        ym: string;
        label: string;
        total: number;
        topCategories: { category: string; amount: number; color: string }[];
    }[];
    weekendVsWeekday: {
        weekendTotal: number;
        weekendTxCount: number;
        weekendAvgTx: number;
        weekdayTotal: number;
        weekdayTxCount: number;
        weekdayAvgTx: number;
        weekendSharePct: number;
    };
    highestSpendingDays: {
        date: string;
        amount: number;
        txCount: number;
        topCategory: string;
    }[];
    observations: string[];
}

export interface PeriodComparisonMetric {
    key: string;
    label: string;
    current: number;
    previous: number;
    difference: number;
    pctChange: number | null;
    trend: 'up' | 'down' | 'flat';
    invertGood?: boolean;
}

export interface FinSightComparisonResult {
    mode: FinSightComparisonMode;
    currentLabel: string;
    previousLabel: string;
    hasData: boolean;
    metrics: PeriodComparisonMetric[];
    categoryComparisons: {
        category: string;
        current: number;
        previous: number;
        difference: number;
        pctChange: number | null;
        trend: 'up' | 'down' | 'flat';
    }[];
    summaryBullets: string[];
}

export interface FinSightSmartInsight {
    id: string;
    category: 'Expense' | 'Savings' | 'Income' | 'Loan & Borrowing' | 'Financial Alert';
    severity: FinSightCategoryInsightTone;
    title: string;
    explanation: string;
    metricText: string;
    period: string;
    route: string;
    routeLabel: string;
}

export interface HealthDimensionScore {
    key: 'savings' | 'expense' | 'budget' | 'debt' | 'emergency';
    label: string;
    score: number;
    maxScore: number;
    formula: string;
    explanation: string;
    suggestion: string;
}

export interface FinSightHealthScoreResult {
    status: 'ready' | 'insufficient_data';
    overallScore: number | null;
    bandLabel: string;
    dimensions: HealthDimensionScore[];
    history: {
        ym: string;
        label: string;
        score: number;
    }[];
    topSuggestions: string[];
    disclaimer: string;
    insufficientReason: string | null;
}

export interface FinSightPredictionResult {
    hasSufficientHistory: boolean;
    monthsAnalyzed: number;
    confidenceLabel: 'Low' | 'Moderate' | 'High';
    confidenceNote: string;
    methodExplanation: string;
    projectedNextMonthExpenses: number | null;
    expenseRangeLow: number | null;
    expenseRangeHigh: number | null;
    projectedExpectedSavings: number | null;
    projectedNextMonthIncome: number | null;
    spendingTrendDirection: 'Increasing' | 'Decreasing' | 'Stable' | 'Insufficient Data';
    spendingTrendPct: number | null;
    cashShortageRisk: {
        level: 'Low' | 'Moderate' | 'Elevated' | 'Insufficient Data';
        projectedOutflows30d: number;
        availableBuffer: number;
        explanation: string;
    };
    goalPredictions: {
        goalId: string;
        goalName: string;
        savedAmount: number;
        targetAmount: number;
        remainingAmount: number;
        estimatedMonths: number | null;
        estimatedDateLabel: string;
        note: string;
    }[];
}

export interface FinSightAiContextSnapshot {
    generatedAt: string;
    balances: {
        cashBalance: number;
        bankBalance: number;
        totalMoney: number;
        reservedSavings: number;
        availableToSpend: number;
        netPersonalMoney: number;
        moneyHeldForOthersSeparate: number;
    };
    thisMonth: {
        month: string;
        earnedIncome: number;
        expenses: number;
        netCashFlow: number;
        savingsContributions: number;
        monthlyBudgetLimit: number;
    };
    lastMonth: {
        month: string;
        earnedIncome: number;
        expenses: number;
        netCashFlow: number;
        savingsContributions: number;
    };
    thisYear: {
        year: string;
        earnedIncome: number;
        expenses: number;
        savingsContributions: number;
        savingsWithdrawals: number;
    };
    lendingAndBorrowing: {
        moneyOthersOweYou: number;
        activeBorrowersCount: number;
        moneyYouOweBorrowed: number;
        activeLoansCount: number;
        borrowedFundsSpent: number;
        overdueLoansOrReturnsCount: number;
    };
    topExpenseCategoriesThisMonth: { category: string; amount: number; percentage: number }[];
    topExpenseCategoriesAllTime: { category: string; amount: number; percentage: number }[];
    monthlyHistoryLast6Months: {
        month: string;
        earnedIncome: number;
        expenses: number;
        savingsContributions: number;
    }[];
    savingsGoals: {
        name: string;
        category: string;
        saved: number;
        target: number;
        progressPct: number;
    }[];
    healthScore: {
        status: 'ready' | 'insufficient_data';
        score: number | null;
        bandLabel: string;
    };
    predictions: {
        hasSufficientHistory: boolean;
        projectedNextMonthExpenses: number | null;
        projectedExpectedSavings: number | null;
        cashShortageRiskLevel: string;
    };
    suggestedSafeMonthlySavings: number;
}

const CHART_PALETTE = [
    '#176F88',
    '#0D9488',
    '#101827',
    '#3B82F6',
    '#D97706',
    '#DC5252',
    '#6366F1',
    '#059669',
    '#8B5CF6',
    '#EC4899',
    '#14B8A6',
    '#64748B',
];

export function toLocalIsoDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function getMonthEndIso(year: number, monthIndex0: number): string {
    const lastDay = new Date(year, monthIndex0 + 1, 0);
    return toLocalIsoDate(lastDay);
}

export function formatMonthShortLabel(ym: string): string {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

export function formatMonthLongLabel(ym: string): string {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/**
 * Safe percentage change calculator: ((current - previous) / previous) * 100.
 * Never returns Infinity or NaN; returns null when previous <= 0.
 */
export function safePercentChange(current: number, previous: number): number | null {
    if (!Number.isFinite(previous) || !Number.isFinite(current) || previous <= 0) {
        return null;
    }
    const raw = ((current - previous) / previous) * 100;
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 10) / 10;
}

export function getPresetDateRange(
    preset: FinSightDatePreset,
    customStart?: string,
    customEnd?: string,
    referenceDate: Date = new Date()
): DateRangeResult {
    const y = referenceDate.getFullYear();
    const m = referenceDate.getMonth();
    const todayIso = toLocalIsoDate(referenceDate);

    switch (preset) {
        case 'this_week': {
            const dow = referenceDate.getDay(); // 0=Sun..6=Sat
            const diffToMonday = dow === 0 ? 6 : dow - 1;
            const start = new Date(referenceDate);
            start.setDate(referenceDate.getDate() - diffToMonday);
            return {
                startDate: toLocalIsoDate(start),
                endDate: todayIso,
                label: 'This Week',
                isValid: true,
                error: null,
            };
        }
        case 'this_month': {
            const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
            return {
                startDate: `${ym}-01`,
                endDate: getMonthEndIso(y, m),
                label: formatMonthLongLabel(ym),
                isValid: true,
                error: null,
            };
        }
        case 'last_month': {
            const prev = new Date(y, m - 1, 1);
            const py = prev.getFullYear();
            const pm = prev.getMonth();
            const ym = `${py}-${String(pm + 1).padStart(2, '0')}`;
            return {
                startDate: `${ym}-01`,
                endDate: getMonthEndIso(py, pm),
                label: formatMonthLongLabel(ym),
                isValid: true,
                error: null,
            };
        }
        case 'last_3_months': {
            const start = new Date(y, m - 2, 1);
            return {
                startDate: toLocalIsoDate(start),
                endDate: getMonthEndIso(y, m),
                label: 'Last 3 Months',
                isValid: true,
                error: null,
            };
        }
        case 'last_6_months': {
            const start = new Date(y, m - 5, 1);
            return {
                startDate: toLocalIsoDate(start),
                endDate: getMonthEndIso(y, m),
                label: 'Last 6 Months',
                isValid: true,
                error: null,
            };
        }
        case 'this_year': {
            return {
                startDate: `${y}-01-01`,
                endDate: `${y}-12-31`,
                label: `Year ${y}`,
                isValid: true,
                error: null,
            };
        }
        case 'custom': {
            const start = (customStart || '').trim();
            const end = (customEnd || '').trim();
            if (!start || !end) {
                return {
                    startDate: `${y}-${String(m + 1).padStart(2, '0')}-01`,
                    endDate: todayIso,
                    label: 'Custom Range',
                    isValid: false,
                    error: 'Select both a start date and an end date.',
                };
            }
            if (start > end) {
                return {
                    startDate: start,
                    endDate: end,
                    label: 'Invalid Range',
                    isValid: false,
                    error: 'Start date cannot be after end date.',
                };
            }
            return {
                startDate: start,
                endDate: end,
                label: `${start} → ${end}`,
                isValid: true,
                error: null,
            };
        }
    }
}

function inRange(dateStr: string | undefined | null, start: string, end: string): boolean {
    const clean = (dateStr || '').slice(0, 10);
    return clean >= start && clean <= end;
}

function computeSavingsFlows(
    data: FinSightRawDataset
): { contributionsByMonth: Map<string, number>; withdrawalsByMonth: Map<string, number>; rows: { date: string; type: 'contribution' | 'withdrawal'; amount: number; goalName: string; id: string }[] } {
    const contributionsByMonth = new Map<string, number>();
    const withdrawalsByMonth = new Map<string, number>();
    const rows: {
        date: string;
        type: 'contribution' | 'withdrawal';
        amount: number;
        goalName: string;
        id: string;
    }[] = [];

    if (data.savingsTransactions.length > 0) {
        for (const st of data.savingsTransactions) {
            const date = (st.transaction_date || '').slice(0, 10);
            const ym = date.slice(0, 7);
            const amt = Number(st.amount || 0);
            rows.push({
                id: `sv-${st.id}`,
                date,
                type: st.transaction_type,
                amount: amt,
                goalName: st.goal_name,
            });
            if (st.transaction_type === 'contribution') {
                contributionsByMonth.set(ym, (contributionsByMonth.get(ym) ?? 0) + amt);
            } else {
                withdrawalsByMonth.set(ym, (withdrawalsByMonth.get(ym) ?? 0) + amt);
            }
        }
    } else {
        for (const tx of data.dashboard.transactions) {
            if (tx.type !== 'savings_allocation' && tx.type !== 'savings_withdrawal') continue;
            const date = (tx.transaction_date || '').slice(0, 10);
            const ym = date.slice(0, 7);
            const amt = Number(tx.amount || 0);
            const kind = tx.type === 'savings_allocation' ? 'contribution' : 'withdrawal';
            rows.push({
                id: `tx-${tx.id}`,
                date,
                type: kind,
                amount: amt,
                goalName: tx.title || 'Savings Goal',
            });
            if (kind === 'contribution') {
                contributionsByMonth.set(ym, (contributionsByMonth.get(ym) ?? 0) + amt);
            } else {
                withdrawalsByMonth.set(ym, (withdrawalsByMonth.get(ym) ?? 0) + amt);
            }
        }
    }

    return { contributionsByMonth, withdrawalsByMonth, rows };
}

function getLegacyBorrowingOutstanding(transactions: TransactionRecord[]): number {
    let borrowed = 0;
    let repaid = 0;
    for (const tx of transactions) {
        if (tx.type === 'borrowing') borrowed += Number(tx.amount || 0);
        else if (tx.type === 'borrowing_repayment') repaid += Number(tx.amount || 0);
    }
    return Math.max(0, borrowed - repaid);
}

function buildMonthlySeries(
    data: FinSightRawDataset,
    monthCount: number,
    referenceDate: Date = new Date()
): MonthlyCashFlowBucket[] {
    const { contributionsByMonth, withdrawalsByMonth } = computeSavingsFlows(data);
    const buckets: MonthlyCashFlowBucket[] = [];

    for (let i = monthCount - 1; i >= 0; i--) {
        const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        buckets.push({
            ym,
            label: formatMonthShortLabel(ym),
            earnedIncome: 0,
            expenses: 0,
            netCashFlow: 0,
            savingsContributions: contributionsByMonth.get(ym) ?? 0,
            savingsWithdrawals: withdrawalsByMonth.get(ym) ?? 0,
            netSavingsFlow:
                (contributionsByMonth.get(ym) ?? 0) - (withdrawalsByMonth.get(ym) ?? 0),
        });
    }

    const bucketMap = new Map(buckets.map((b) => [b.ym, b]));
    for (const tx of data.dashboard.transactions) {
        const ym = (tx.transaction_date || '').slice(0, 7);
        const b = bucketMap.get(ym);
        if (!b) continue;
        const amt = Number(tx.amount || 0);
        if (tx.type === 'income') {
            b.earnedIncome += amt;
        } else if (tx.type === 'expense') {
            b.expenses += amt;
        }
    }

    for (const b of buckets) {
        b.netCashFlow = b.earnedIncome - b.expenses;
    }

    return buckets;
}

export function getAllAvailableMonths(data: FinSightRawDataset): string[] {
    const months = new Set<string>();
    const now = new Date();
    for (let i = 0; i < 12; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    for (const tx of data.dashboard.transactions) {
        const ym = (tx.transaction_date || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) months.add(ym);
    }
    for (const st of data.savingsTransactions) {
        const ym = (st.transaction_date || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) months.add(ym);
    }
    for (const cl of data.custodyLoans) {
        const ym = (cl.borrowed_date || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) months.add(ym);
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
}

function getPreviousPeriodRange(startDate: string, endDate: string): { start: string; end: string } {
    const s = new Date(`${startDate}T00:00:00`);
    const e = new Date(`${endDate}T00:00:00`);
    const diffDays = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
    const prevEnd = new Date(s.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - (diffDays - 1) * 86400000);
    return { start: toLocalIsoDate(prevStart), end: toLocalIsoDate(prevEnd) };
}

export function computeFinSightOverview(
    data: FinSightRawDataset,
    range: DateRangeResult,
    referenceDate: Date = new Date()
): FinSightOverviewMetrics {
    const dashSummary = computeFinancialSummary(data.dashboard);
    const savingsFlows = computeSavingsFlows(data);

    let totalEarnedIncome = 0;
    let totalExpenses = 0;
    const categoryMap = new Map<string, { amount: number; txCount: number }>();

    for (const tx of data.dashboard.transactions) {
        if (!inRange(tx.transaction_date, range.startDate, range.endDate)) continue;
        const amt = Number(tx.amount || 0);
        if (tx.type === 'income') {
            totalEarnedIncome += amt;
        } else if (tx.type === 'expense') {
            totalExpenses += amt;
            const cat = tx.category || 'Other';
            const prev = categoryMap.get(cat) ?? { amount: 0, txCount: 0 };
            categoryMap.set(cat, { amount: prev.amount + amt, txCount: prev.txCount + 1 });
        }
    }

    const prevRange = getPreviousPeriodRange(range.startDate, range.endDate);
    const prevCategoryMap = new Map<string, number>();
    for (const tx of data.dashboard.transactions) {
        if (tx.type !== 'expense') continue;
        if (!inRange(tx.transaction_date, prevRange.start, prevRange.end)) continue;
        const cat = tx.category || 'Other';
        prevCategoryMap.set(cat, (prevCategoryMap.get(cat) ?? 0) + Number(tx.amount || 0));
    }

    let periodSavingsContributions = 0;
    let periodSavingsWithdrawals = 0;
    for (const row of savingsFlows.rows) {
        if (!inRange(row.date, range.startDate, range.endDate)) continue;
        if (row.type === 'contribution') periodSavingsContributions += row.amount;
        else periodSavingsWithdrawals += row.amount;
    }

    const categoryDistribution: FinSightCategorySlice[] = Array.from(categoryMap.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([category, info], idx) => {
            const prevAmt = prevCategoryMap.get(category) ?? 0;
            return {
                category,
                amount: info.amount,
                percentage:
                    totalExpenses > 0 ? Math.round((info.amount / totalExpenses) * 1000) / 10 : 0,
                txCount: info.txCount,
                color: CHART_PALETTE[idx % CHART_PALETTE.length],
                prevPeriodAmount: prevAmt,
                changePct: safePercentChange(info.amount, prevAmt),
            };
        });

    const monthlySeries = buildMonthlySeries(data, 6, referenceDate);

    // Build adapted buckets for Income vs Expense chart within the selected date range
    const startObj = new Date(`${range.startDate}T00:00:00`);
    const endObj = new Date(`${range.endDate}T00:00:00`);
    const spanDays = Math.max(1, Math.round((endObj.getTime() - startObj.getTime()) / 86400000) + 1);

    const rangeIncomeVsExpenseSeries: {
        label: string;
        earnedIncome: number;
        expenses: number;
        net: number;
    }[] = [];

    if (spanDays <= 14) {
        for (let i = 0; i < spanDays; i++) {
            const d = new Date(startObj.getTime() + i * 86400000);
            const iso = toLocalIsoDate(d);
            let inc = 0;
            let exp = 0;
            for (const tx of data.dashboard.transactions) {
                if ((tx.transaction_date || '').slice(0, 10) !== iso) continue;
                if (tx.type === 'income') inc += Number(tx.amount || 0);
                else if (tx.type === 'expense') exp += Number(tx.amount || 0);
            }
            rangeIncomeVsExpenseSeries.push({
                label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                earnedIncome: inc,
                expenses: exp,
                net: inc - exp,
            });
        }
    } else if (spanDays <= 45) {
        const weekCount = Math.ceil(spanDays / 7);
        for (let w = 0; w < weekCount; w++) {
            const wStart = new Date(startObj.getTime() + w * 7 * 86400000);
            const wEnd = new Date(
                Math.min(endObj.getTime(), wStart.getTime() + 6 * 86400000)
            );
            const sIso = toLocalIsoDate(wStart);
            const eIso = toLocalIsoDate(wEnd);
            let inc = 0;
            let exp = 0;
            for (const tx of data.dashboard.transactions) {
                if (!inRange(tx.transaction_date, sIso, eIso)) continue;
                if (tx.type === 'income') inc += Number(tx.amount || 0);
                else if (tx.type === 'expense') exp += Number(tx.amount || 0);
            }
            rangeIncomeVsExpenseSeries.push({
                label: `${wStart.getDate()} ${wStart.toLocaleDateString('en-IN', { month: 'short' })}`,
                earnedIncome: inc,
                expenses: exp,
                net: inc - exp,
            });
        }
    } else {
        const cursor = new Date(startObj.getFullYear(), startObj.getMonth(), 1);
        const endLimit = new Date(endObj.getFullYear(), endObj.getMonth(), 1);
        while (cursor <= endLimit && rangeIncomeVsExpenseSeries.length < 12) {
            const ym = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
            let inc = 0;
            let exp = 0;
            for (const tx of data.dashboard.transactions) {
                if (!inRange(tx.transaction_date, range.startDate, range.endDate)) continue;
                if (!(tx.transaction_date || '').startsWith(ym)) continue;
                if (tx.type === 'income') inc += Number(tx.amount || 0);
                else if (tx.type === 'expense') exp += Number(tx.amount || 0);
            }
            rangeIncomeVsExpenseSeries.push({
                label: formatMonthShortLabel(ym),
                earnedIncome: inc,
                expenses: exp,
                net: inc - exp,
            });
            cursor.setMonth(cursor.getMonth() + 1);
        }
    }

    // Recent financial activity across modules without double-counting
    const custodyPeopleMap = new Map(data.custodyPeople.map((p) => [p.id, p.name]));
    const hasSavingsRows = data.savingsTransactions.length > 0;
    const hasInterestInTx = data.dashboard.transactions.some(
        (t) => t.type === 'expense' && t.category === 'Interest Payment'
    );
    const activity: FinSightActivityItem[] = [];

    for (const tx of data.dashboard.transactions) {
        if (!inRange(tx.transaction_date, range.startDate, range.endDate)) continue;
        if (hasSavingsRows && (tx.type === 'savings_allocation' || tx.type === 'savings_withdrawal')) {
            continue;
        }
        let classification = 'Other';
        let moduleName = 'MONETRA';
        let route = '/dashboard';
        let direction: 'in' | 'out' | 'neutral' = 'neutral';

        switch (tx.type) {
            case 'income':
                classification = 'Earned Income';
                moduleName = 'Inflow';
                route = '/inflow';
                direction = 'in';
                break;
            case 'expense':
                classification = tx.funding_source === 'borrowed' ? 'Borrowed Spending' : 'Expense';
                moduleName = tx.category === 'Interest Payment' ? 'Custody' : 'Spendly';
                route = tx.category === 'Interest Payment' ? '/custody' : '/spendly';
                direction = 'out';
                break;
            case 'lending':
                classification = 'Lending';
                moduleName = 'Lendly';
                route = '/lendly';
                direction = 'out';
                break;
            case 'lending_repayment':
                classification = 'Lending Repayment';
                moduleName = 'Lendly';
                route = '/lendly';
                direction = 'in';
                break;
            case 'borrowing':
                classification = 'Borrowed Principal';
                moduleName = 'Inflow';
                route = '/inflow';
                direction = 'in';
                break;
            case 'borrowing_repayment':
                classification = 'Loan Repayment';
                moduleName = 'Inflow';
                route = '/inflow';
                direction = 'out';
                break;
            case 'savings_allocation':
                classification = 'Savings Contribution';
                moduleName = 'Saveora';
                route = '/saveora';
                direction = 'neutral';
                break;
            case 'savings_withdrawal':
                classification = 'Savings Withdrawal';
                moduleName = 'Saveora';
                route = '/saveora';
                direction = 'neutral';
                break;
            case 'transfer':
                classification = 'Internal Conversion';
                moduleName = 'Account ↔ Cash';
                route = '/convert';
                direction = 'neutral';
                break;
        }

        activity.push({
            id: `tx-${tx.id}`,
            date: (tx.transaction_date || '').slice(0, 10),
            title: tx.title,
            category: tx.category || 'Other',
            classification,
            moduleName,
            amount: Number(tx.amount || 0),
            direction,
            route,
        });
    }

    for (const st of data.savingsTransactions) {
        if (!inRange(st.transaction_date, range.startDate, range.endDate)) continue;
        activity.push({
            id: `sv-${st.id}`,
            date: (st.transaction_date || '').slice(0, 10),
            title: st.goal_name,
            category: 'Savings',
            classification:
                st.transaction_type === 'contribution'
                    ? 'Savings Contribution'
                    : 'Savings Withdrawal',
            moduleName: 'Saveora',
            amount: Number(st.amount || 0),
            direction: 'neutral',
            route: '/saveora',
        });
    }

    for (const ct of data.custodyTransactions) {
        if (!inRange(ct.transaction_date, range.startDate, range.endDate)) continue;
        if (ct.transaction_type === 'borrowed_spending' || ct.is_reversed) continue;
        if (ct.transaction_type === 'interest_payment' && hasInterestInTx) continue;
        const pName = ct.person_id ? custodyPeopleMap.get(ct.person_id) ?? 'Person' : 'Person';

        let classification: string;
        let title: string;
        let direction: 'in' | 'out' | 'neutral' = 'neutral';
        switch (ct.transaction_type) {
            case 'money_received':
                classification = 'Safekeeping Received';
                title = `Held for ${pName}`;
                break;
            case 'money_returned':
                classification = 'Safekeeping Returned';
                title = `Returned to ${pName}`;
                break;
            case 'money_borrowed':
                classification = 'Money Borrowed';
                title = `Borrowed from ${pName}`;
                direction = 'in';
                break;
            case 'loan_repayment':
                classification = 'Loan Repaid';
                title = `Loan Repaid to ${pName}`;
                direction = 'out';
                break;
            case 'interest_payment':
                classification = 'Interest Expense';
                title = `Interest to ${pName}`;
                direction = 'out';
                break;
            case 'cash_to_bank':
            case 'bank_to_cash':
                classification = 'Custody Transfer';
                title = `Custody ${ct.transaction_type === 'cash_to_bank' ? 'Cash → Bank' : 'Bank → Cash'}`;
                break;
            default:
                continue;
        }

        activity.push({
            id: `cs-${ct.id}`,
            date: (ct.transaction_date || '').slice(0, 10),
            title,
            category: 'Custody',
            classification,
            moduleName: 'Custody',
            amount: Number(ct.amount || 0),
            direction,
            route: '/custody',
        });
    }

    activity.sort((a, b) => b.date.localeCompare(a.date));

    // All-time monthly performance aggregation
    const allMonthStats = new Map<string, { income: number; expense: number }>();
    for (const tx of data.dashboard.transactions) {
        if (tx.type !== 'income' && tx.type !== 'expense') continue;
        const ym = (tx.transaction_date || '').slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(ym)) continue;
        const cur = allMonthStats.get(ym) ?? { income: 0, expense: 0 };
        if (tx.type === 'income') cur.income += Number(tx.amount || 0);
        else cur.expense += Number(tx.amount || 0);
        allMonthStats.set(ym, cur);
    }

    let highestIncomeMonth: { label: string; amount: number } | null = null;
    let highestExpenseMonth: { label: string; amount: number } | null = null;
    let bestNetCashFlowMonth: { label: string; amount: number } | null = null;

    let incomeSumAllMonths = 0;
    let incomeMonthsCount = 0;
    let expenseSumAllMonths = 0;
    let expenseMonthsCount = 0;

    for (const [ym, st] of allMonthStats.entries()) {
        if (st.income > 0) {
            incomeSumAllMonths += st.income;
            incomeMonthsCount++;
            if (!highestIncomeMonth || st.income > highestIncomeMonth.amount) {
                highestIncomeMonth = { label: formatMonthLongLabel(ym), amount: st.income };
            }
        }
        if (st.expense > 0) {
            expenseSumAllMonths += st.expense;
            expenseMonthsCount++;
            if (!highestExpenseMonth || st.expense > highestExpenseMonth.amount) {
                highestExpenseMonth = { label: formatMonthLongLabel(ym), amount: st.expense };
            }
        }
        const net = st.income - st.expense;
        if (st.income > 0 || st.expense > 0) {
            if (!bestNetCashFlowMonth || net > bestNetCashFlowMonth.amount) {
                bestNetCashFlowMonth = { label: formatMonthLongLabel(ym), amount: net };
            }
        }
    }

    const legacyBorrowingOutstanding = getLegacyBorrowingOutstanding(data.dashboard.transactions);
    const totalBorrowedCombined =
        dashSummary.totalBorrowedOutstanding + legacyBorrowingOutstanding;

    const savingsRatePct =
        totalEarnedIncome > 0
            ? Math.round((periodSavingsContributions / totalEarnedIncome) * 1000) / 10
            : null;
    const expenseToIncomeRatioPct =
        totalEarnedIncome > 0
            ? Math.round((totalExpenses / totalEarnedIncome) * 1000) / 10
            : null;

    return {
        totalEarnedIncome,
        totalExpenses,
        netCashFlow: totalEarnedIncome - totalExpenses,
        totalSavingsBalance: dashSummary.reservedSavings,
        periodSavingsContributions,
        periodSavingsWithdrawals,
        moneyLentOutstanding: dashSummary.totalPendingLending,
        moneyBorrowedOutstanding: totalBorrowedCombined,
        custodyHeldTotal: dashSummary.totalCustodyLiability,
        custodyCashHeld: dashSummary.custodyCashHeld,
        custodyBankHeld: dashSummary.custodyBankHeld,
        cashBalance: dashSummary.cashBalance,
        bankBalance: dashSummary.bankBalance,
        availableToSpend: dashSummary.availableToSpend,
        netPersonalMoney: dashSummary.netPersonalMoney - legacyBorrowingOutstanding,
        monthlySeries,
        rangeIncomeVsExpenseSeries,
        categoryDistribution,
        recentActivity: activity,
        performanceSummary: {
            highestIncomeMonth,
            highestExpenseMonth,
            bestNetCashFlowMonth,
            savingsRatePct,
            expenseToIncomeRatioPct,
            averageMonthlyIncome:
                incomeMonthsCount > 0 ? Math.round(incomeSumAllMonths / incomeMonthsCount) : 0,
            averageMonthlyExpenses:
                expenseMonthsCount > 0 ? Math.round(expenseSumAllMonths / expenseMonthsCount) : 0,
        },
    };
}

export function computeSpendingAnalysis(
    data: FinSightRawDataset,
    range: DateRangeResult,
    referenceDate: Date = new Date()
): FinSightSpendingAnalysis {
    const expensesInRange = data.dashboard.transactions.filter(
        (tx) =>
            tx.type === 'expense' &&
            inRange(tx.transaction_date, range.startDate, range.endDate)
    );

    const prevRange = getPreviousPeriodRange(range.startDate, range.endDate);
    const prevExpenses = data.dashboard.transactions.filter(
        (tx) =>
            tx.type === 'expense' &&
            inRange(tx.transaction_date, prevRange.start, prevRange.end)
    );

    const knownCategories = new Set<string>(
        DEFAULT_EXPENSE_CATEGORIES.map((c) => c.name)
    );
    for (const c of data.expenseCategories) {
        if (!c.is_disabled && c.name.trim()) knownCategories.add(c.name.trim());
    }
    for (const e of expensesInRange) {
        if (e.category?.trim()) knownCategories.add(e.category.trim());
    }

    const catTotals = new Map<string, { amount: number; count: number }>();
    for (const name of knownCategories) {
        catTotals.set(name, { amount: 0, count: 0 });
    }

    const dayTotals = new Map<
        string,
        { amount: number; count: number; cats: Map<string, number> }
    >();

    let weekendTotal = 0;
    let weekendTxCount = 0;
    let weekdayTotal = 0;
    let weekdayTxCount = 0;
    let totalSpent = 0;

    for (const tx of expensesInRange) {
        const amt = Number(tx.amount || 0);
        const cat = tx.category?.trim() || 'Other';
        const dStr = (tx.transaction_date || '').slice(0, 10);

        totalSpent += amt;
        const curCat = catTotals.get(cat) ?? { amount: 0, count: 0 };
        catTotals.set(cat, { amount: curCat.amount + amt, count: curCat.count + 1 });

        const dayEntry = dayTotals.get(dStr) ?? {
            amount: 0,
            count: 0,
            cats: new Map<string, number>(),
        };
        dayEntry.amount += amt;
        dayEntry.count += 1;
        dayEntry.cats.set(cat, (dayEntry.cats.get(cat) ?? 0) + amt);
        dayTotals.set(dStr, dayEntry);

        const [yy, mm, dd] = dStr.split('-').map(Number);
        if (yy && mm && dd) {
            const dow = new Date(yy, mm - 1, dd).getDay();
            if (dow === 0 || dow === 6) {
                weekendTotal += amt;
                weekendTxCount += 1;
            } else {
                weekdayTotal += amt;
                weekdayTxCount += 1;
            }
        }
    }

    const prevCatTotals = new Map<string, number>();
    let prevTotalSpent = 0;
    for (const tx of prevExpenses) {
        const amt = Number(tx.amount || 0);
        const cat = tx.category?.trim() || 'Other';
        prevTotalSpent += amt;
        prevCatTotals.set(cat, (prevCatTotals.get(cat) ?? 0) + amt);
    }

    const allCategories: FinSightCategorySlice[] = Array.from(catTotals.entries())
        .sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]))
        .map(([category, info], idx) => {
            const prevAmt = prevCatTotals.get(category) ?? 0;
            return {
                category,
                amount: info.amount,
                percentage:
                    totalSpent > 0 ? Math.round((info.amount / totalSpent) * 1000) / 10 : 0,
                txCount: info.count,
                color: CHART_PALETTE[idx % CHART_PALETTE.length],
                prevPeriodAmount: prevAmt,
                changePct: safePercentChange(info.amount, prevAmt),
            };
        });

    const activeCategories = allCategories.filter((c) => c.amount > 0);
    const highestCategory = activeCategories[0] ?? null;
    const lowestActiveCategory =
        activeCategories.length > 0 ? activeCategories[activeCategories.length - 1] : null;

    const sDate = new Date(`${range.startDate}T00:00:00`);
    const eDate = new Date(`${range.endDate}T00:00:00`);
    const cappedEnd = eDate > referenceDate ? referenceDate : eDate;
    const daysInSpan = Math.max(
        1,
        Math.round((cappedEnd.getTime() - sDate.getTime()) / 86400000) + 1
    );
    const activeSpendDays = dayTotals.size;

    const monthKeysInExpenses = new Set(
        expensesInRange.map((tx) => (tx.transaction_date || '').slice(0, 7)).filter(Boolean)
    );
    const monthsWithSpend = Math.max(1, monthKeysInExpenses.size);

    // Monthly category trends (last 4 months including current)
    const monthlyCategoryTrends: FinSightSpendingAnalysis['monthlyCategoryTrends'] = [];
    for (let i = 3; i >= 0; i--) {
        const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const mMap = new Map<string, number>();
        let mTotal = 0;
        for (const tx of data.dashboard.transactions) {
            if (tx.type !== 'expense') continue;
            if (!(tx.transaction_date || '').startsWith(ym)) continue;
            const cat = tx.category?.trim() || 'Other';
            const amt = Number(tx.amount || 0);
            mTotal += amt;
            mMap.set(cat, (mMap.get(cat) ?? 0) + amt);
        }
        const sortedCats = Array.from(mMap.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([cat, amt]) => ({
                category: cat,
                amount: amt,
                color:
                    allCategories.find((x) => x.category === cat)?.color ?? CHART_PALETTE[0],
            }));
        monthlyCategoryTrends.push({
            ym,
            label: formatMonthShortLabel(ym),
            total: mTotal,
            topCategories: sortedCats,
        });
    }

    const highestSpendingDays = Array.from(dayTotals.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .slice(0, 5)
        .map(([date, info]) => {
            const topCat =
                Array.from(info.cats.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Other';
            return {
                date,
                amount: info.amount,
                txCount: info.count,
                topCategory: topCat,
            };
        });

    const observations: string[] = [];
    const hasEnoughData = expensesInRange.length >= 2 && totalSpent > 0;
    if (hasEnoughData && highestCategory) {
        observations.push(
            `${highestCategory.category} is your highest expense category at ${highestCategory.percentage}% of period spending (${highestCategory.txCount} transaction${highestCategory.txCount === 1 ? '' : 's'}).`
        );

        const overallPct = safePercentChange(totalSpent, prevTotalSpent);
        if (overallPct !== null && Math.abs(overallPct) >= 5) {
            observations.push(
                overallPct > 0
                    ? `Total spending rose by ${overallPct}% compared with the previous equivalent period.`
                    : `Total spending fell by ${Math.abs(overallPct)}% compared with the previous equivalent period.`
            );
        }

        const biggestJump = allCategories
            .filter((c) => c.changePct !== null && c.changePct > 15 && c.amount > 0)
            .sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))[0];
        if (biggestJump && biggestJump.changePct !== null) {
            observations.push(
                `${biggestJump.category} increased the most (+${biggestJump.changePct}% vs prior period).`
            );
        }

        if (weekendTotal > 0 && weekdayTotal > 0) {
            const weekendAvg = weekendTotal / Math.max(1, weekendTxCount);
            const weekdayAvg = weekdayTotal / Math.max(1, weekdayTxCount);
            if (weekendAvg > weekdayAvg * 1.15) {
                observations.push(
                    `Weekend transactions average higher ticket sizes than weekday spending.`
                );
            } else {
                observations.push(
                    `Most of your spending (${Math.round((weekdayTotal / totalSpent) * 100)}%) occurs on weekdays.`
                );
            }
        }
    }

    return {
        hasEnoughData,
        totalSpent,
        transactionCount: expensesInRange.length,
        daysInSpan,
        activeSpendDays,
        averageDailySpend: totalSpent / daysInSpan,
        averagePerActiveDay: activeSpendDays > 0 ? totalSpent / activeSpendDays : 0,
        averageMonthlySpend: expensesInRange.length > 0 ? totalSpent / monthsWithSpend : 0,
        highestCategory,
        lowestActiveCategory,
        allCategories,
        monthlyCategoryTrends,
        weekendVsWeekday: {
            weekendTotal,
            weekendTxCount,
            weekendAvgTx: weekendTxCount > 0 ? weekendTotal / weekendTxCount : 0,
            weekdayTotal,
            weekdayTxCount,
            weekdayAvgTx: weekdayTxCount > 0 ? weekdayTotal / weekdayTxCount : 0,
            weekendSharePct: totalSpent > 0 ? Math.round((weekendTotal / totalSpent) * 100) : 0,
        },
        highestSpendingDays,
        observations,
    };
}

function aggregatePeriodPrefix(data: FinSightRawDataset, prefix: string) {
    let earnedIncome = 0;
    let totalExpenses = 0;
    let savingsContributions = 0;
    let lendingActivity = 0;
    let borrowingActivity = 0;
    const categoryTotals = new Map<string, number>();

    for (const tx of data.dashboard.transactions) {
        if (!(tx.transaction_date || '').startsWith(prefix)) continue;
        const amt = Number(tx.amount || 0);
        if (tx.type === 'income') earnedIncome += amt;
        else if (tx.type === 'expense') {
            totalExpenses += amt;
            const cat = tx.category?.trim() || 'Other';
            categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + amt);
        } else if (tx.type === 'lending' || tx.type === 'lending_repayment') {
            lendingActivity += amt;
        } else if (tx.type === 'borrowing' || tx.type === 'borrowing_repayment') {
            borrowingActivity += amt;
        }
    }

    if (data.savingsTransactions.length > 0) {
        for (const st of data.savingsTransactions) {
            if (!(st.transaction_date || '').startsWith(prefix)) continue;
            if (st.transaction_type === 'contribution') {
                savingsContributions += Number(st.amount || 0);
            }
        }
    } else {
        for (const tx of data.dashboard.transactions) {
            if (!(tx.transaction_date || '').startsWith(prefix)) continue;
            if (tx.type === 'savings_allocation') {
                savingsContributions += Number(tx.amount || 0);
            }
        }
    }

    if (data.lendingRecords.length > 0 && lendingActivity === 0) {
        for (const lr of data.lendingRecords) {
            if ((lr.lending_date || '').startsWith(prefix) && lr.status !== 'cancelled') {
                lendingActivity += Number(lr.amount_lent || 0);
            }
        }
    }

    for (const ct of data.custodyTransactions) {
        if (ct.is_reversed || !(ct.transaction_date || '').startsWith(prefix)) continue;
        if (ct.transaction_type === 'money_borrowed' || ct.transaction_type === 'loan_repayment') {
            borrowingActivity += Number(ct.amount || 0);
        }
    }

    return {
        earnedIncome,
        totalExpenses,
        netCashFlow: earnedIncome - totalExpenses,
        savingsContributions,
        lendingActivity,
        borrowingActivity,
        categoryTotals,
    };
}

export function computePeriodComparison(
    data: FinSightRawDataset,
    mode: FinSightComparisonMode,
    periodA: string,
    periodB: string,
    referenceDate: Date = new Date()
): FinSightComparisonResult {
    const curY = referenceDate.getFullYear();
    const curM = referenceDate.getMonth();
    const currentYm = `${curY}-${String(curM + 1).padStart(2, '0')}`;
    const prevDate = new Date(curY, curM - 1, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    let currentPrefix = currentYm;
    let previousPrefix = prevYm;
    let currentLabel = formatMonthLongLabel(currentYm);
    let previousLabel = formatMonthLongLabel(prevYm);

    if (mode === 'custom_months') {
        currentPrefix = periodA || currentYm;
        previousPrefix = periodB || prevYm;
        currentLabel = formatMonthLongLabel(currentPrefix);
        previousLabel = formatMonthLongLabel(previousPrefix);
    } else if (mode === 'current_vs_prev_year') {
        currentPrefix = String(curY);
        previousPrefix = String(curY - 1);
        currentLabel = `Year ${curY}`;
        previousLabel = `Year ${curY - 1}`;
    }

    const cur = aggregatePeriodPrefix(data, currentPrefix);
    const prev = aggregatePeriodPrefix(data, previousPrefix);

    const buildMetric = (
        key: string,
        label: string,
        current: number,
        previous: number,
        invertGood = false
    ): PeriodComparisonMetric => {
        const diff = current - previous;
        return {
            key,
            label,
            current,
            previous,
            difference: diff,
            pctChange: safePercentChange(current, previous),
            trend: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat',
            invertGood,
        };
    };

    const metrics: PeriodComparisonMetric[] = [
        buildMetric('income', 'Earned Income', cur.earnedIncome, prev.earnedIncome),
        buildMetric('expenses', 'Total Expenses', cur.totalExpenses, prev.totalExpenses, true),
        buildMetric('net', 'Net Cash Flow', cur.netCashFlow, prev.netCashFlow),
        buildMetric(
            'savings',
            'Savings Contributions',
            cur.savingsContributions,
            prev.savingsContributions
        ),
        buildMetric('lending', 'Lending Activity', cur.lendingActivity, prev.lendingActivity),
        buildMetric(
            'borrowing',
            'Borrowing & Repayment',
            cur.borrowingActivity,
            prev.borrowingActivity,
            true
        ),
    ];

    const catKeys = new Set([
        ...cur.categoryTotals.keys(),
        ...prev.categoryTotals.keys(),
    ]);
    const categoryComparisons = Array.from(catKeys)
        .map((cat) => {
            const cVal = cur.categoryTotals.get(cat) ?? 0;
            const pVal = prev.categoryTotals.get(cat) ?? 0;
            const diff = cVal - pVal;
            return {
                category: cat,
                current: cVal,
                previous: pVal,
                difference: diff,
                pctChange: safePercentChange(cVal, pVal),
                trend: diff > 0 ? ('up' as const) : diff < 0 ? ('down' as const) : ('flat' as const),
            };
        })
        .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous));

    const hasData =
        cur.earnedIncome > 0 ||
        cur.totalExpenses > 0 ||
        cur.savingsContributions > 0 ||
        prev.earnedIncome > 0 ||
        prev.totalExpenses > 0 ||
        prev.savingsContributions > 0;

    const summaryBullets: string[] = [];
    if (hasData) {
        const expMetric = metrics[1];
        if (expMetric.pctChange !== null) {
            summaryBullets.push(
                expMetric.difference > 0
                    ? `Expenses increased by ${expMetric.pctChange}% in ${currentLabel} vs ${previousLabel}.`
                    : expMetric.difference < 0
                      ? `Expenses decreased by ${Math.abs(expMetric.pctChange)}% in ${currentLabel} vs ${previousLabel}.`
                      : `Expenses remained unchanged between ${currentLabel} and ${previousLabel}.`
            );
        } else if (expMetric.current > 0 && expMetric.previous === 0) {
            summaryBullets.push(
                `Expenses appeared in ${currentLabel} with no recorded expenses in ${previousLabel} (percentage change not applicable from zero baseline).`
            );
        }

        const incMetric = metrics[0];
        if (incMetric.pctChange !== null) {
            summaryBullets.push(
                incMetric.difference >= 0
                    ? `Earned income grew by ${incMetric.pctChange}% in ${currentLabel}.`
                    : `Earned income dipped by ${Math.abs(incMetric.pctChange)}% vs ${previousLabel}.`
            );
        }
    }

    return {
        mode,
        currentLabel,
        previousLabel,
        hasData,
        metrics,
        categoryComparisons,
        summaryBullets,
    };
}

export function computeSmartInsights(
    data: FinSightRawDataset,
    referenceDate: Date = new Date()
): FinSightSmartInsight[] {
    const insights: FinSightSmartInsight[] = [];
    const todayIso = toLocalIsoDate(referenceDate);
    const curY = referenceDate.getFullYear();
    const curM = referenceDate.getMonth();
    const currentYm = `${curY}-${String(curM + 1).padStart(2, '0')}`;
    const prevDate = new Date(curY, curM - 1, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const curLabel = formatMonthLongLabel(currentYm);
    const prevLabel = formatMonthLongLabel(prevYm);

    const cur = aggregatePeriodPrefix(data, currentYm);
    const prev = aggregatePeriodPrefix(data, prevYm);
    const summary = computeFinancialSummary(data.dashboard);

    // 1. Alert: Expenses exceed earned income
    if (cur.earnedIncome > 0 && cur.totalExpenses > cur.earnedIncome) {
        const deficit = cur.totalExpenses - cur.earnedIncome;
        insights.push({
            id: 'alert-overspend-income',
            category: 'Financial Alert',
            severity: 'critical',
            title: 'Expenses exceed earned income this month',
            explanation: `Your recorded Spendly expenses in ${curLabel} exceed your earned Inflow income by this deficit.`,
            metricText: `-${Math.round(deficit).toLocaleString('en-IN')}`,
            period: curLabel,
            route: '/spendly',
            routeLabel: 'Review Spendly',
        });
    }

    // 2. Alert: Budget Limit check
    if (data.monthlyBudgetLimit > 0 && cur.totalExpenses > 0) {
        const usagePct = Math.round((cur.totalExpenses / data.monthlyBudgetLimit) * 100);
        if (cur.totalExpenses > data.monthlyBudgetLimit) {
            insights.push({
                id: 'alert-over-budget',
                category: 'Financial Alert',
                severity: 'critical',
                title: 'Monthly expense budget exceeded',
                explanation: `Spending reached ${usagePct}% of your configured monthly budget limit.`,
                metricText: `${usagePct}% of budget`,
                period: curLabel,
                route: '/spendly',
                routeLabel: 'Adjust Budget',
            });
        } else if (usagePct >= 85) {
            insights.push({
                id: 'alert-near-budget',
                category: 'Financial Alert',
                severity: 'warning',
                title: 'Approaching monthly budget limit',
                explanation: `You have used ${usagePct}% of your configured monthly expense budget.`,
                metricText: `${usagePct}% used`,
                period: curLabel,
                route: '/spendly',
                routeLabel: 'Track Budget',
            });
        }
    }

    // 3. Expense Insights: highest category & notable MoM shifts
    const curCats = Array.from(cur.categoryTotals.entries()).sort((a, b) => b[1] - a[1]);
    if (curCats.length > 0 && cur.totalExpenses > 0) {
        const [topCat, topAmt] = curCats[0];
        const share = Math.round((topAmt / cur.totalExpenses) * 100);
        insights.push({
            id: 'exp-top-category',
            category: 'Expense',
            severity: share >= 45 ? 'warning' : 'info',
            title: `${topCat} is your top spending category`,
            explanation: `${topCat} accounts for ${share}% of all Spendly expenses recorded in ${curLabel}.`,
            metricText: `${share}% share`,
            period: curLabel,
            route: '/spendly',
            routeLabel: 'Open Spendly',
        });

        for (const [cat, curAmt] of curCats.slice(0, 5)) {
            const prevAmt = prev.categoryTotals.get(cat) ?? 0;
            const pct = safePercentChange(curAmt, prevAmt);
            if (pct !== null && pct >= 20 && curAmt >= 200) {
                insights.push({
                    id: `exp-spike-${cat}`,
                    category: 'Expense',
                    severity: 'warning',
                    title: `${cat} expenses increased by ${pct}%`,
                    explanation: `Spending on ${cat} rose noticeably compared with ${prevLabel}.`,
                    metricText: `+${pct}%`,
                    period: `${curLabel} vs ${prevLabel}`,
                    route: '/spendly',
                    routeLabel: 'Inspect Category',
                });
                break;
            }
            if (pct !== null && pct <= -15 && prevAmt >= 200) {
                insights.push({
                    id: `exp-drop-${cat}`,
                    category: 'Expense',
                    severity: 'positive',
                    title: `${cat} expenses decreased by ${Math.abs(pct)}%`,
                    explanation: `Great discipline: ${cat} spend dropped compared with ${prevLabel}.`,
                    metricText: `${pct}%`,
                    period: `${curLabel} vs ${prevLabel}`,
                    route: '/spendly',
                    routeLabel: 'View Spendly',
                });
                break;
            }
        }
    }

    // 4. Average daily spend vs last month
    if (cur.totalExpenses > 0 && prev.totalExpenses > 0) {
        const curDaily = cur.totalExpenses / Math.max(1, referenceDate.getDate());
        const prevDaysInMonth = new Date(curY, curM, 0).getDate();
        const prevDaily = prev.totalExpenses / Math.max(1, prevDaysInMonth);
        const dailyPct = safePercentChange(curDaily, prevDaily);
        if (dailyPct !== null && Math.abs(dailyPct) >= 12) {
            insights.push({
                id: 'exp-daily-pace',
                category: 'Expense',
                severity: dailyPct > 0 ? 'warning' : 'positive',
                title:
                    dailyPct > 0
                        ? `Daily spending pace is up ${dailyPct}%`
                        : `Daily spending pace is down ${Math.abs(dailyPct)}%`,
                explanation: `Your average daily expense rate this month vs ${prevLabel}'s daily average.`,
                metricText: `${dailyPct >= 0 ? '+' : ''}${dailyPct}% / day`,
                period: curLabel,
                route: '/spendly',
                routeLabel: 'Open Spendly',
            });
        }
    }

    // 5. Savings Insights
    const savPct = safePercentChange(cur.savingsContributions, prev.savingsContributions);
    if (savPct !== null && cur.savingsContributions > 0) {
        insights.push({
            id: 'sav-mom',
            category: 'Savings',
            severity: savPct >= 0 ? 'positive' : 'warning',
            title:
                savPct >= 0
                    ? 'Savings contributions improved this month'
                    : 'Savings contributions dipped vs last month',
            explanation: `Contributions to Saveora goals changed from ${prevLabel} to ${curLabel}.`,
            metricText: `${savPct >= 0 ? '+' : ''}${savPct}%`,
            period: `${curLabel} vs ${prevLabel}`,
            route: '/saveora',
            routeLabel: 'Open Saveora',
        });
    } else if (cur.savingsContributions > 0) {
        insights.push({
            id: 'sav-active',
            category: 'Savings',
            severity: 'positive',
            title: 'Active savings momentum this month',
            explanation: `You added funds to your Saveora goals during ${curLabel}.`,
            metricText: `+${Math.round(cur.savingsContributions).toLocaleString('en-IN')}`,
            period: curLabel,
            route: '/saveora',
            routeLabel: 'View Goals',
        });
    }

    for (const goal of data.savingsGoals) {
        if (goal.status === 'cancelled' || goal.completed || goal.status === 'completed') continue;
        const target = Number(goal.target_amount || 0);
        const saved = Number(goal.saved_amount || 0);
        if (target <= 0) continue;
        const pct = Math.round((saved / target) * 100);
        if (pct >= 75 && pct < 100) {
            insights.push({
                id: `sav-near-${goal.id}`,
                category: 'Savings',
                severity: 'positive',
                title: `Goal "${goal.goal_name}" is ${pct}% funded`,
                explanation: `Only ${Math.round(target - saved).toLocaleString('en-IN')} remaining to reach your target.`,
                metricText: `${pct}% complete`,
                period: goal.target_date ? `Target ${goal.target_date}` : 'Active Goal',
                route: '/saveora',
                routeLabel: 'Top Up Goal',
            });
            break;
        }
    }

    // 6. Income Insights
    const incPct = safePercentChange(cur.earnedIncome, prev.earnedIncome);
    if (incPct !== null && Math.abs(incPct) >= 5) {
        insights.push({
            id: 'inc-mom',
            category: 'Income',
            severity: incPct >= 0 ? 'positive' : 'info',
            title:
                incPct >= 0
                    ? `Earned income grew by ${incPct}%`
                    : `Earned income is ${Math.abs(incPct)}% lower than ${prevLabel}`,
            explanation: `Based purely on Inflow earned income (excluding borrowed money and loan repayments).`,
            metricText: `${incPct >= 0 ? '+' : ''}${incPct}%`,
            period: `${curLabel} vs ${prevLabel}`,
            route: '/inflow',
            routeLabel: 'Open Inflow',
        });
    } else if (cur.earnedIncome > 0) {
        const series = buildMonthlySeries(data, 3, referenceDate).filter((m) => m.earnedIncome > 0);
        if (series.length >= 3) {
            const avg = series.reduce((s, m) => s + m.earnedIncome, 0) / series.length;
            const maxDev = Math.max(...series.map((m) => Math.abs(m.earnedIncome - avg) / Math.max(1, avg)));
            if (maxDev <= 0.15) {
                insights.push({
                    id: 'inc-stable',
                    category: 'Income',
                    severity: 'positive',
                    title: 'Earned income has remained steady',
                    explanation: `Earned income over the last 3 active months stayed within 15% of your monthly average.`,
                    metricText: 'Stable 3M',
                    period: 'Last 3 Months',
                    route: '/inflow',
                    routeLabel: 'Open Inflow',
                });
            }
        }
    }

    // 7. Loan, Lending & Repayment Due Date Insights
    const legacyBorrowed = getLegacyBorrowingOutstanding(data.dashboard.transactions);
    const totalBorrowedOut = summary.totalBorrowedOutstanding + legacyBorrowed;
    if (totalBorrowedOut > 0) {
        insights.push({
            id: 'loan-outstanding',
            category: 'Loan & Borrowing',
            severity: 'info',
            title: 'Active borrowed money balance',
            explanation: `You currently owe borrowed funds tracked outside earned income. Repayments reduce this liability.`,
            metricText: `${Math.round(totalBorrowedOut).toLocaleString('en-IN')} owed`,
            period: 'Current Balance',
            route: '/custody',
            routeLabel: 'Manage Loans',
        });
    }

    const repaidThisMonth = data.custodyRepayments
        .filter((r) => !r.is_reversed && (r.repayment_date || '').startsWith(currentYm))
        .reduce((s, r) => s + Number(r.principal_paid || 0), 0);
    if (repaidThisMonth > 0) {
        insights.push({
            id: 'loan-repaid-progress',
            category: 'Loan & Borrowing',
            severity: 'positive',
            title: 'Outstanding debt reduced this month',
            explanation: `You repaid borrowed principal during ${curLabel}, lowering your debt obligation.`,
            metricText: `-${Math.round(repaidThisMonth).toLocaleString('en-IN')} debt`,
            period: curLabel,
            route: '/custody',
            routeLabel: 'Loan History',
        });
    }

    const soonCutoff = toLocalIsoDate(new Date(referenceDate.getTime() + 14 * 86400000));
    const approachingLoan = data.custodyLoans.find(
        (l) =>
            l.status !== 'reversed' &&
            l.status !== 'fully_repaid' &&
            Number(l.principal_amount) - Number(l.repaid_amount) > 0 &&
            l.expected_repayment_date &&
            l.expected_repayment_date <= soonCutoff
    );
    if (approachingLoan && approachingLoan.expected_repayment_date) {
        const overdue = approachingLoan.expected_repayment_date < todayIso;
        insights.push({
            id: `loan-due-${approachingLoan.id}`,
            category: 'Financial Alert',
            severity: overdue ? 'critical' : 'warning',
            title: overdue ? 'Overdue loan repayment date' : 'Loan repayment due soon',
            explanation: `${approachingLoan.purpose || 'Borrowed loan'} has an expected repayment date of ${approachingLoan.expected_repayment_date}.`,
            metricText: `${Math.round(
                Number(approachingLoan.principal_amount) - Number(approachingLoan.repaid_amount)
            ).toLocaleString('en-IN')} due`,
            period: approachingLoan.expected_repayment_date,
            route: '/custody',
            routeLabel: 'Repay Loan',
        });
    }

    const approachingLending = data.lendingRecords.find((lr) => {
        const rem = Number(lr.amount_lent || 0) - Number(lr.amount_repaid || 0);
        const st = deriveLendingStatus(lr);
        return (
            rem > 0 &&
            st !== 'cancelled' &&
            lr.expected_return_date &&
            lr.expected_return_date <= soonCutoff
        );
    });
    if (approachingLending && approachingLending.expected_return_date) {
        insights.push({
            id: `lend-due-${approachingLending.id}`,
            category: 'Loan & Borrowing',
            severity: approachingLending.expected_return_date < todayIso ? 'warning' : 'info',
            title: `Lending return due from ${approachingLending.borrower_name}`,
            explanation: `Expected collection date is ${approachingLending.expected_return_date}.`,
            metricText: `${Math.round(
                Number(approachingLending.amount_lent) - Number(approachingLending.amount_repaid)
            ).toLocaleString('en-IN')} pending`,
            period: approachingLending.expected_return_date,
            route: '/lendly',
            routeLabel: 'Open Lendly',
        });
    }

    return insights;
}

function scoreMonthDimensions(
    data: FinSightRawDataset,
    ym: string,
    summary: ReturnType<typeof computeFinancialSummary>
): { hasData: boolean; total: number; dimensions: HealthDimensionScore[] } {
    const mData = aggregatePeriodPrefix(data, ym);
    const hasActivity =
        mData.earnedIncome > 0 || mData.totalExpenses > 0 || mData.savingsContributions > 0;
    if (!hasActivity) {
        return { hasData: false, total: 0, dimensions: [] };
    }

    // 1. Savings Behaviour (0-20)
    let savingsPts: number;
    let savingsFormula = 'Min(20, round((Monthly Savings Contributions / Earned Income) × 100))';
    let savingsExplain: string;
    if (mData.earnedIncome > 0) {
        const rate = (mData.savingsContributions / mData.earnedIncome) * 100;
        savingsPts = Math.max(0, Math.min(20, Math.round(rate)));
        savingsExplain = `Saved ${Math.round(rate * 10) / 10}% of your ${formatMonthLongLabel(ym)} earned income (target benchmark: 20%+ for full points).`;
    } else if (mData.savingsContributions > 0) {
        savingsPts = 14;
        savingsFormula = 'Active goal contributions without earned income in period';
        savingsExplain = 'You added funds to savings goals even with zero earned income recorded this month.';
    } else if (summary.reservedSavings > 0) {
        savingsPts = 8;
        savingsFormula = 'Existing savings reserve present, zero new contributions this month';
        savingsExplain = 'You hold existing savings reserves, though no new contributions were recorded this month.';
    } else {
        savingsPts = 0;
        savingsExplain = 'No savings contributions recorded against earned income in this period.';
    }

    // 2. Expense Management (0-20)
    let expensePts: number;
    const expenseFormula = 'Tiered score from (Expenses / Earned Income) ratio';
    let expenseExplain: string;
    if (mData.earnedIncome > 0) {
        const ratio = (mData.totalExpenses / mData.earnedIncome) * 100;
        if (ratio <= 55) expensePts = 20;
        else if (ratio <= 70) expensePts = 17;
        else if (ratio <= 85) expensePts = 13;
        else if (ratio <= 100) expensePts = 8;
        else expensePts = 3;
        expenseExplain = `Spendly expenses used ${Math.round(ratio)}% of your earned income.`;
    } else if (mData.totalExpenses === 0) {
        expensePts = 16;
        expenseExplain = 'Zero expenses recorded this period.';
    } else {
        expensePts = 6;
        expenseExplain = 'Expenses were recorded without earned income in the same month.';
    }

    // 3. Budget Management (0-20)
    let budgetPts = 12;
    let budgetFormula = 'Tiered score from (Monthly Expenses / Monthly Budget Limit)';
    let budgetExplain: string;
    if (data.monthlyBudgetLimit > 0) {
        const bRatio = (mData.totalExpenses / data.monthlyBudgetLimit) * 100;
        if (bRatio <= 85) budgetPts = 20;
        else if (bRatio <= 100) budgetPts = 15;
        else if (bRatio <= 115) budgetPts = 9;
        else budgetPts = 3;
        budgetExplain = `Expenses reached ${Math.round(bRatio)}% of your configured monthly budget limit.`;
    } else {
        budgetFormula = 'Neutral 12/20 until a Monthly Expense Limit is configured';
        budgetExplain = 'No monthly expense budget limit is configured yet in Spendly or Settings.';
    }

    // 4. Debt Management (0-20)
    const legacyBorrowed = getLegacyBorrowingOutstanding(data.dashboard.transactions);
    const totalBorrowedOut = summary.totalBorrowedOutstanding + legacyBorrowed;
    let debtPts = 20;
    const debtFormula = '20 pts with zero borrowed debt; scaled by debt-to-cash coverage';
    let debtExplain = 'Zero outstanding borrowed debt recorded.';
    if (totalBorrowedOut > 0) {
        const coverageRatio = summary.totalMoney / Math.max(1, totalBorrowedOut);
        if (coverageRatio >= 2) debtPts = 16;
        else if (coverageRatio >= 1) debtPts = 12;
        else if (coverageRatio >= 0.5) debtPts = 7;
        else debtPts = 4;
        debtExplain = `Personal Cash & Bank covers ${Math.round(coverageRatio * 100)}% of your outstanding borrowed principal.`;
    }

    // 5. Emergency Savings (0-20)
    const emergencyGoalSaved = data.savingsGoals
        .filter((g) => g.status !== 'cancelled' && g.category === 'Emergency Fund')
        .reduce((s, g) => s + Number(g.saved_amount || 0), 0);
    const safetyBuffer = emergencyGoalSaved > 0 ? emergencyGoalSaved : summary.reservedSavings;
    const avgMonthlyExp = buildMonthlySeries(data, 6)
        .filter((b) => b.expenses > 0)
        .reduce((acc, b, _, arr) => acc + b.expenses / arr.length, 0);

    let emergencyPts: number;
    const emergencyFormula = 'Months of expense runway covered by Emergency / Reserved Savings (6+ mo = 20)';
    let emergencyExplain: string;
    if (safetyBuffer <= 0) {
        emergencyPts = 0;
        emergencyExplain = 'No emergency or reserved savings buffer recorded yet.';
    } else if (avgMonthlyExp <= 0) {
        emergencyPts = 14;
        emergencyExplain = 'You hold reserved savings; add monthly expense history to size runway accurately.';
    } else {
        const runwayMonths = safetyBuffer / avgMonthlyExp;
        if (runwayMonths >= 6) emergencyPts = 20;
        else if (runwayMonths >= 3) emergencyPts = 15;
        else if (runwayMonths >= 1) emergencyPts = 10;
        else emergencyPts = 5;
        emergencyExplain = `Current savings reserve covers approximately ${Math.round(runwayMonths * 10) / 10} month(s) of average spending.`;
    }

    const dimensions: HealthDimensionScore[] = [
        {
            key: 'savings',
            label: 'Savings Behaviour',
            score: savingsPts,
            maxScore: 20,
            formula: savingsFormula,
            explanation: savingsExplain,
            suggestion:
                savingsPts < 15
                    ? 'Aim to allocate 15–20% of earned income toward Saveora goals.'
                    : 'Keep maintaining steady monthly savings allocations.',
        },
        {
            key: 'expense',
            label: 'Expense Management',
            score: expensePts,
            maxScore: 20,
            formula: expenseFormula,
            explanation: expenseExplain,
            suggestion:
                expensePts < 14
                    ? 'Trim top discretionary categories so expenses stay comfortably under 75% of earned income.'
                    : 'Your spending stays well within earned income.',
        },
        {
            key: 'budget',
            label: 'Budget Management',
            score: budgetPts,
            maxScore: 20,
            formula: budgetFormula,
            explanation: budgetExplain,
            suggestion:
                data.monthlyBudgetLimit <= 0
                    ? 'Set a monthly expense limit in Spendly or Settings for exact budget tracking.'
                    : budgetPts < 15
                      ? 'Review recurring or high-frequency expenses to stay under your budget ceiling.'
                      : 'Expenses remain within your configured monthly limit.',
        },
        {
            key: 'debt',
            label: 'Debt Management',
            score: debtPts,
            maxScore: 20,
            formula: debtFormula,
            explanation: debtExplain,
            suggestion:
                debtPts < 15
                    ? 'Prioritize principal repayments on active loans before adding new fixed commitments.'
                    : 'Debt exposure is cleanly controlled.',
        },
        {
            key: 'emergency',
            label: 'Emergency Savings',
            score: emergencyPts,
            maxScore: 20,
            formula: emergencyFormula,
            explanation: emergencyExplain,
            suggestion:
                emergencyPts < 15
                    ? 'Build an Emergency Fund goal targeting at least 3 to 6 months of average expenses.'
                    : 'Strong emergency reserve buffer relative to your spending pace.',
        },
    ];

    const total = dimensions.reduce((s, d) => s + d.score, 0);
    return { hasData: true, total, dimensions };
}

export function computeFinancialHealthScore(
    data: FinSightRawDataset,
    referenceDate: Date = new Date()
): FinSightHealthScoreResult {
    const disclaimer =
        'Informational financial wellness indicator computed solely from your MONETRA balances and recorded transactions. It is not a credit score and does not guarantee financial stability.';

    const summary = computeFinancialSummary(data.dashboard);
    const totalRecordsCount =
        data.dashboard.transactions.length + data.savingsTransactions.length;

    const currentYm = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
    const latestEval = scoreMonthDimensions(data, currentYm, summary);

    // Fallback to overall dataset if current month happens to have zero rows yet, provided >= 2 records exist historically
    let activeEval = latestEval;
    if (!activeEval.hasData && totalRecordsCount >= 2) {
        const activeMonths = buildMonthlySeries(data, 6, referenceDate).filter(
            (b) => b.earnedIncome > 0 || b.expenses > 0 || b.savingsContributions > 0
        );
        const mostRecent = activeMonths[activeMonths.length - 1];
        if (mostRecent) {
            activeEval = scoreMonthDimensions(data, mostRecent.ym, summary);
        }
    }

    if (totalRecordsCount < 2 || !activeEval.hasData) {
        return {
            status: 'insufficient_data',
            overallScore: null,
            bandLabel: 'Not enough data',
            dimensions: [],
            history: [],
            topSuggestions: [
                'Record at least a few earned income entries, expenses, or savings contributions to unlock your Financial Health Score.',
            ],
            disclaimer,
            insufficientReason:
                'Not enough data: MONETRA requires at least two recorded financial transactions across income, expenses, or savings to calculate a meaningful score.',
        };
    }

    const monthlyHistory: FinSightHealthScoreResult['history'] = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const scored = scoreMonthDimensions(data, ym, summary);
        if (scored.hasData) {
            monthlyHistory.push({
                ym,
                label: formatMonthShortLabel(ym),
                score: scored.total,
            });
        }
    }

    const score = activeEval.total;
    const bandLabel =
        score >= 80
            ? 'Healthy'
            : score >= 60
              ? 'Moderate'
              : score >= 40
                ? 'Developing'
                : 'Needs Attention';

    const topSuggestions = [...activeEval.dimensions]
        .sort((a, b) => a.score - b.score)
        .slice(0, 3)
        .map((d) => `${d.label}: ${d.suggestion}`);

    return {
        status: 'ready',
        overallScore: score,
        bandLabel,
        dimensions: activeEval.dimensions,
        history: monthlyHistory.length >= 2 ? monthlyHistory : [],
        topSuggestions,
        disclaimer,
        insufficientReason: null,
    };
}

export function computeFinancialPredictions(
    data: FinSightRawDataset,
    referenceDate: Date = new Date()
): FinSightPredictionResult {
    const summary = computeFinancialSummary(data.dashboard);
    const series = buildMonthlySeries(data, 6, referenceDate);
    const activeExpenseMonths = series.filter((m) => m.expenses > 0 || m.earnedIncome > 0);
    const monthsAnalyzed = activeExpenseMonths.length;

    const methodExplanation =
        'Uses weighted moving average across up to your last 3 active months (50% latest active month, 30% prior, 20% earliest; or equal average for 2 months) paired with upcoming 30-day obligations. Predictions are statistical estimates, not guaranteed outcomes.';

    if (monthsAnalyzed < 2) {
        return {
            hasSufficientHistory: false,
            monthsAnalyzed,
            confidenceLabel: 'Low',
            confidenceNote:
                'At least 2 months of recorded transaction history are required before forecasting trends.',
            methodExplanation,
            projectedNextMonthExpenses: null,
            expenseRangeLow: null,
            expenseRangeHigh: null,
            projectedExpectedSavings: null,
            projectedNextMonthIncome: null,
            spendingTrendDirection: 'Insufficient Data',
            spendingTrendPct: null,
            cashShortageRisk: {
                level: 'Insufficient Data',
                projectedOutflows30d: 0,
                availableBuffer: summary.availableToSpend,
                explanation: 'Record at least 2 months of income and expenses to project cash flow shortages.',
            },
            goalPredictions: [],
        };
    }

    const recent3 = activeExpenseMonths.slice(-3);
    const weights =
        recent3.length === 3 ? [0.2, 0.3, 0.5] : recent3.length === 2 ? [0.4, 0.6] : [1];

    const projectedNextMonthExpenses = Math.round(
        recent3.reduce((acc, m, idx) => acc + m.expenses * weights[idx], 0)
    );
    const projectedNextMonthIncome = Math.round(
        recent3.reduce((acc, m, idx) => acc + m.earnedIncome * weights[idx], 0)
    );

    const expValues = recent3.map((m) => m.expenses);
    const expMean = expValues.reduce((a, b) => a + b, 0) / expValues.length;
    const expVariance =
        expValues.reduce((a, v) => a + Math.pow(v - expMean, 2), 0) / expValues.length;
    const expStdDev = Math.round(Math.sqrt(expVariance));
    const expenseRangeLow = Math.max(0, projectedNextMonthExpenses - expStdDev);
    const expenseRangeHigh = projectedNextMonthExpenses + expStdDev;

    const avgNetSavingsFlow =
        recent3.reduce((acc, m, idx) => acc + m.netSavingsFlow * weights[idx], 0);
    const projectedSurplus = projectedNextMonthIncome - projectedNextMonthExpenses;
    const projectedExpectedSavings = Math.round(
        avgNetSavingsFlow > 0 ? avgNetSavingsFlow : Math.max(0, projectedSurplus)
    );

    const latestMonth = recent3[recent3.length - 1];
    const priorAvgExp =
        recent3.slice(0, -1).reduce((s, m) => s + m.expenses, 0) /
        Math.max(1, recent3.length - 1);
    const spendingTrendPct = safePercentChange(latestMonth.expenses, priorAvgExp);
    const spendingTrendDirection =
        spendingTrendPct === null
            ? 'Insufficient Data'
            : spendingTrendPct > 7
              ? 'Increasing'
              : spendingTrendPct < -7
                ? 'Decreasing'
                : 'Stable';

    // 30-day cash shortage risk check
    const todayIso = toLocalIsoDate(referenceDate);
    const cutoff30d = toLocalIsoDate(new Date(referenceDate.getTime() + 30 * 86400000));
    const upcomingLoanDue = data.custodyLoans
        .filter(
            (l) =>
                l.status !== 'reversed' &&
                l.status !== 'fully_repaid' &&
                l.expected_repayment_date &&
                l.expected_repayment_date >= todayIso &&
                l.expected_repayment_date <= cutoff30d
        )
        .reduce(
            (s, l) =>
                s + Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0)),
            0
        );

    const projectedOutflows30d = projectedNextMonthExpenses + upcomingLoanDue;
    const expectedCashPool = summary.availableToSpend + projectedNextMonthIncome;
    let level: FinSightPredictionResult['cashShortageRisk']['level'] = 'Low';
    let riskExplanation: string;
    if (projectedOutflows30d > expectedCashPool) {
        level = 'Elevated';
        riskExplanation =
            'Projected next-month expenses plus upcoming due loan repayments exceed current available cash plus weighted expected income.';
    } else if (projectedNextMonthExpenses > projectedNextMonthIncome && projectedNextMonthIncome > 0) {
        level = 'Moderate';
        riskExplanation =
            'Estimated expenses may outpace expected monthly income, drawing down your existing Available to Spend reserve.';
    } else {
        riskExplanation =
            'Current available funds and expected income comfortably cover projected 30-day spending and due repayments.';
    }

    const monthlySavingsRateForEta =
        avgNetSavingsFlow > 0
            ? avgNetSavingsFlow
            : projectedSurplus > 0
              ? projectedSurplus * 0.5
              : 0;

    const goalPredictions = data.savingsGoals
        .filter((g) => g.status !== 'cancelled' && !g.completed && g.status !== 'completed')
        .filter((g) => Number(g.target_amount || 0) > Number(g.saved_amount || 0))
        .map((g) => {
            const remainingAmount = Math.max(
                0,
                Number(g.target_amount || 0) - Number(g.saved_amount || 0)
            );
            if (monthlySavingsRateForEta <= 0) {
                return {
                    goalId: g.id,
                    goalName: g.goal_name,
                    savedAmount: Number(g.saved_amount || 0),
                    targetAmount: Number(g.target_amount || 0),
                    remainingAmount,
                    estimatedMonths: null,
                    estimatedDateLabel: 'Cannot estimate yet',
                    note: 'Record steady positive monthly savings to estimate completion timeline.',
                };
            }
            const estMonths = Math.max(1, Math.ceil(remainingAmount / monthlySavingsRateForEta));
            const etaDate = new Date(
                referenceDate.getFullYear(),
                referenceDate.getMonth() + estMonths,
                1
            );
            return {
                goalId: g.id,
                goalName: g.goal_name,
                savedAmount: Number(g.saved_amount || 0),
                targetAmount: Number(g.target_amount || 0),
                remainingAmount,
                estimatedMonths: estMonths,
                estimatedDateLabel: etaDate.toLocaleDateString('en-IN', {
                    month: 'short',
                    year: 'numeric',
                }),
                note: `At ~${Math.round(monthlySavingsRateForEta).toLocaleString('en-IN')}/mo average savings pace`,
            };
        });

    const relUncertainty = expMean > 0 ? expStdDev / expMean : 1;
    const confidenceLabel =
        monthsAnalyzed >= 4 && relUncertainty <= 0.25
            ? 'High'
            : monthsAnalyzed >= 3
              ? 'Moderate'
              : 'Low';

    return {
        hasSufficientHistory: true,
        monthsAnalyzed,
        confidenceLabel,
        confidenceNote: `${confidenceLabel} confidence based on ${monthsAnalyzed} active month(s) and historical variance of ±${expStdDev.toLocaleString('en-IN')}.`,
        methodExplanation,
        projectedNextMonthExpenses,
        expenseRangeLow,
        expenseRangeHigh,
        projectedExpectedSavings,
        projectedNextMonthIncome,
        spendingTrendDirection,
        spendingTrendPct,
        cashShortageRisk: {
            level,
            projectedOutflows30d,
            availableBuffer: summary.availableToSpend,
            explanation: riskExplanation,
        },
        goalPredictions,
    };
}

export function buildAiFinancialContext(
    data: FinSightRawDataset,
    referenceDate: Date = new Date()
): FinSightAiContextSnapshot {
    const summary = computeFinancialSummary(data.dashboard);
    const legacyBorrowed = getLegacyBorrowingOutstanding(data.dashboard.transactions);
    const curY = referenceDate.getFullYear();
    const curM = referenceDate.getMonth();
    const curYm = `${curY}-${String(curM + 1).padStart(2, '0')}`;
    const prevDate = new Date(curY, curM - 1, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const curMonthAgg = aggregatePeriodPrefix(data, curYm);
    const prevMonthAgg = aggregatePeriodPrefix(data, prevYm);
    const curYearAgg = aggregatePeriodPrefix(data, String(curY));
    const savFlows = computeSavingsFlows(data);
    const yearSavingsWithdrawn = savFlows.rows
        .filter((r) => r.date.startsWith(String(curY)) && r.type === 'withdrawal')
        .reduce((s, r) => s + r.amount, 0);

    const topCatsThisMonth = Array.from(curMonthAgg.categoryTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([category, amount]) => ({
            category,
            amount,
            percentage:
                curMonthAgg.totalExpenses > 0
                    ? Math.round((amount / curMonthAgg.totalExpenses) * 1000) / 10
                    : 0,
        }));

    const allTimeCatMap = new Map<string, number>();
    let allTimeExp = 0;
    for (const tx of data.dashboard.transactions) {
        if (tx.type !== 'expense') continue;
        const amt = Number(tx.amount || 0);
        allTimeExp += amt;
        const cat = tx.category?.trim() || 'Other';
        allTimeCatMap.set(cat, (allTimeCatMap.get(cat) ?? 0) + amt);
    }
    const topCatsAllTime = Array.from(allTimeCatMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([category, amount]) => ({
            category,
            amount,
            percentage: allTimeExp > 0 ? Math.round((amount / allTimeExp) * 1000) / 10 : 0,
        }));

    const history6m = buildMonthlySeries(data, 6, referenceDate).map((b) => ({
        month: b.ym,
        earnedIncome: b.earnedIncome,
        expenses: b.expenses,
        savingsContributions: b.savingsContributions,
    }));

    const overdueCount =
        data.custodyLoans.filter(
            (l) =>
                l.status !== 'reversed' &&
                l.status !== 'fully_repaid' &&
                l.expected_repayment_date &&
                l.expected_repayment_date < toLocalIsoDate(referenceDate) &&
                Number(l.principal_amount) - Number(l.repaid_amount) > 0
        ).length +
        data.lendingRecords.filter((lr) => deriveLendingStatus(lr) === 'overdue').length;

    const health = computeFinancialHealthScore(data, referenceDate);
    const predictions = computeFinancialPredictions(data, referenceDate);

    const activeMonths = history6m.filter((m) => m.earnedIncome > 0);
    const avgMonthlyIncome =
        activeMonths.length > 0
            ? activeMonths.reduce((s, m) => s + m.earnedIncome, 0) / activeMonths.length
            : curMonthAgg.earnedIncome;
    const suggestedSafeMonthlySavings = Math.round(Math.max(0, avgMonthlyIncome * 0.2));

    return {
        generatedAt: referenceDate.toISOString(),
        balances: {
            cashBalance: summary.cashBalance,
            bankBalance: summary.bankBalance,
            totalMoney: summary.totalMoney,
            reservedSavings: summary.reservedSavings,
            availableToSpend: summary.availableToSpend,
            netPersonalMoney: summary.netPersonalMoney - legacyBorrowed,
            moneyHeldForOthersSeparate: summary.totalCustodyLiability,
        },
        thisMonth: {
            month: curYm,
            earnedIncome: curMonthAgg.earnedIncome,
            expenses: curMonthAgg.totalExpenses,
            netCashFlow: curMonthAgg.netCashFlow,
            savingsContributions: curMonthAgg.savingsContributions,
            monthlyBudgetLimit: data.monthlyBudgetLimit,
        },
        lastMonth: {
            month: prevYm,
            earnedIncome: prevMonthAgg.earnedIncome,
            expenses: prevMonthAgg.totalExpenses,
            netCashFlow: prevMonthAgg.netCashFlow,
            savingsContributions: prevMonthAgg.savingsContributions,
        },
        thisYear: {
            year: String(curY),
            earnedIncome: curYearAgg.earnedIncome,
            expenses: curYearAgg.totalExpenses,
            savingsContributions: curYearAgg.savingsContributions,
            savingsWithdrawals: yearSavingsWithdrawn,
        },
        lendingAndBorrowing: {
            moneyOthersOweYou: summary.totalPendingLending,
            activeBorrowersCount: summary.borrowerCount,
            moneyYouOweBorrowed: summary.totalBorrowedOutstanding + legacyBorrowed,
            activeLoansCount: summary.custodyLoansCount,
            borrowedFundsSpent: summary.totalBorrowedSpent,
            overdueLoansOrReturnsCount: overdueCount,
        },
        topExpenseCategoriesThisMonth: topCatsThisMonth,
        topExpenseCategoriesAllTime: topCatsAllTime,
        monthlyHistoryLast6Months: history6m,
        savingsGoals: data.savingsGoals
            .filter((g) => g.status !== 'cancelled')
            .map((g) => {
                const target = Number(g.target_amount || 0);
                const saved = Number(g.saved_amount || 0);
                return {
                    name: g.goal_name,
                    category: g.category || 'Other',
                    saved,
                    target,
                    progressPct: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0,
                };
            }),
        healthScore: {
            status: health.status,
            score: health.overallScore,
            bandLabel: health.bandLabel,
        },
        predictions: {
            hasSufficientHistory: predictions.hasSufficientHistory,
            projectedNextMonthExpenses: predictions.projectedNextMonthExpenses,
            projectedExpectedSavings: predictions.projectedExpectedSavings,
            cashShortageRiskLevel: predictions.cashShortageRisk.level,
        },
        suggestedSafeMonthlySavings,
    };
}
