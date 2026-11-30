import {
    computeGoalCurrentSavings,
    getSaveoraMethodLabel,
    type SavingsGoalRow,
    type SavingsTransactionRow,
} from '../services/saveoraService';

export type SaveoraTrendPeriod = '7d' | '30d' | '6m' | '12m' | 'custom';

export interface SaveoraSummaryMetrics {
    totalSavings: number;
    activeGoalsCount: number;
    completedGoalsCount: number;
    totalTarget: number;
    thisMonthSaved: number;
    remainingAmount: number;
    overallProgress: number;
}

function toIso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
    ).padStart(2, '0')}`;
}

export function computeSaveoraSummary(
    goals: SavingsGoalRow[],
    transactions: SavingsTransactionRow[]
): SaveoraSummaryMetrics {
    const currentMonth = new Date().toISOString().slice(0, 7);

    let totalSavings = 0;
    let totalTarget = 0;
    let activeGoalsCount = 0;
    let completedGoalsCount = 0;

    for (const goal of goals) {
        if (goal.status === 'cancelled') continue;
        const saved = computeGoalCurrentSavings(goal, transactions);
        const target = Number(goal.target_amount || 0);
        totalSavings += saved;
        totalTarget += target;

        if (goal.completed || goal.status === 'completed' || saved >= target) {
            completedGoalsCount += 1;
        } else if (goal.status !== 'paused') {
            activeGoalsCount += 1;
        }
    }

    const thisMonthSaved = transactions
        .filter(
            (t) =>
                t.transaction_type === 'contribution' &&
                t.transaction_date.startsWith(currentMonth)
        )
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

    const remainingAmount = Math.max(0, totalTarget - totalSavings);
    const overallProgress =
        totalTarget > 0
            ? Math.min(100, Math.round((totalSavings / totalTarget) * 100))
            : 0;

    return {
        totalSavings,
        activeGoalsCount,
        completedGoalsCount,
        totalTarget,
        thisMonthSaved,
        remainingAmount,
        overallProgress,
    };
}

export function computeSavingsAnalytics(
    goals: SavingsGoalRow[],
    transactions: SavingsTransactionRow[],
    period: SaveoraTrendPeriod,
    customStart?: string,
    customEnd?: string
) {
    const now = new Date();
    const todayIso = toIso(now);

    let startIso = '';
    let endIso = todayIso;

    if (period === '7d') {
        startIso = toIso(new Date(now.getTime() - 6 * 86400000));
    } else if (period === '30d') {
        startIso = toIso(new Date(now.getTime() - 29 * 86400000));
    } else if (period === '6m') {
        const d = new Date(now.getFullYear(), now.getMonth() - 5, 1);
        startIso = toIso(d);
    } else if (period === '12m') {
        const d = new Date(now.getFullYear(), now.getMonth() - 11, 1);
        startIso = toIso(d);
    } else {
        startIso = customStart || '1900-01-01';
        endIso = customEnd || todayIso;
    }

    const scoped = transactions.filter(
        (t) => t.transaction_date >= startIso && t.transaction_date <= endIso
    );

    const monthlyContributions = scoped
        .filter((t) => t.transaction_type === 'contribution')
        .reduce((s, t) => s + Number(t.amount || 0), 0);

    const monthlyWithdrawals = scoped
        .filter((t) => t.transaction_type === 'withdrawal')
        .reduce((s, t) => s + Number(t.amount || 0), 0);

    const netSavingsChange = monthlyContributions - monthlyWithdrawals;

    // Monthly contribution map for highest & average
    const monthContribMap = new Map<string, number>();
    for (const tx of scoped) {
        if (tx.transaction_type !== 'contribution') continue;
        const ym = tx.transaction_date.slice(0, 7);
        monthContribMap.set(ym, (monthContribMap.get(ym) ?? 0) + Number(tx.amount || 0));
    }

    const monthEntries = Array.from(monthContribMap.entries()).map(([ym, amount]) => {
        const [y, m] = ym.split('-').map(Number);
        const label = new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-IN', {
            month: 'short',
            year: 'numeric',
        });
        return { label, amount };
    });

    let highestContributionMonth: { label: string; amount: number } | null = null;
    for (const item of monthEntries) {
        if (!highestContributionMonth || item.amount > highestContributionMonth.amount) {
            highestContributionMonth = item;
        }
    }

    const averageMonthlyContribution =
        monthEntries.length > 0
            ? Math.round(monthlyContributions / monthEntries.length)
            : 0;

    // Category-wise savings
    const catMap = new Map<string, number>();
    for (const g of goals) {
        if (g.status === 'cancelled') continue;
        const saved = computeGoalCurrentSavings(g, transactions);
        catMap.set(g.category, (catMap.get(g.category) ?? 0) + saved);
    }
    const totalSavedAll = Array.from(catMap.values()).reduce((s, v) => s + v, 0);
    const categorySavings = Array.from(catMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount]) => ({
            category,
            amount,
            percentage: totalSavedAll > 0 ? Math.round((amount / totalSavedAll) * 100) : 0,
        }));

    const nonCancelledGoals = goals.filter((g) => g.status !== 'cancelled');
    const completedCount = nonCancelledGoals.filter(
        (g) => g.completed || g.status === 'completed'
    ).length;
    const goalCompletionRate =
        nonCancelledGoals.length > 0
            ? Math.round((completedCount / nonCancelledGoals.length) * 100)
            : 0;

    return {
        monthlyContributions,
        monthlyWithdrawals,
        netSavingsChange,
        highestContributionMonth,
        averageMonthlyContribution,
        categorySavings,
        goalCompletionRate,
    };
}

export function exportSavingsHistoryToCsv(transactions: SavingsTransactionRow[]): void {
    const header = ['Date', 'Goal', 'Type', 'Amount', 'Account', 'Payment Method', 'Notes'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;

    const rows = transactions.map((t) =>
        [
            t.transaction_date.slice(0, 10),
            esc(t.goal_name),
            t.transaction_type,
            String(t.amount),
            t.account_type ? t.account_type.toUpperCase() : 'NONE',
            esc(getSaveoraMethodLabel(t.payment_method)),
            esc(t.notes || ''),
        ].join(',')
    );

    const blob = new Blob([[header.join(','), ...rows].join('\n')], {
        type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `monetra-saveora-history-${toIso(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
