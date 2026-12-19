export type AccountKind = 'cash' | 'bank';

export type TransactionType =
    | 'expense'
    | 'income'
    | 'lending'
    | 'lending_repayment'
    | 'borrowing'
    | 'borrowing_repayment'
    | 'savings_allocation'
    | 'savings_withdrawal'
    | 'transfer';

export type TrendPeriod = '7d' | '30d' | '6m' | '12m';

export interface AccountRecord {
    id: string;
    user_id: string;
    account_type: AccountKind;
    balance: number;
}

export interface TransactionRecord {
    id: string;
    user_id: string;
    title: string;
    category: string;
    amount: number;
    type: TransactionType;
    payment_method: 'cash' | 'bank' | 'reserved';
    transaction_date: string;
    due_date?: string | null;
    person_name?: string | null;
    available_deducted?: number | null;
    savings_deducted?: number | null;
    funding_source?: 'personal' | 'borrowed' | string;
    custody_loan_id?: string | null;
    deduction_breakdown?: {
        available_deducted?: number;
        savings_deducted?: number;
        remaining_available?: number;
        remaining_savings?: number;
        account_deductions?: { bank?: number; cash?: number };
        goals?: { goal_id: string; goal_name: string; deducted: number }[];
    } | null;
}

export interface LendingRecord {
    id: string;
    user_id: string;
    borrower_name: string;
    amount_lent: number;
    amount_repaid: number;
    expected_return_date?: string | null;
    status?: string;
}

export interface SavingsGoalRecord {
    id: string;
    user_id: string;
    goal_name: string;
    target_amount: number;
    saved_amount: number;
    target_date?: string | null;
    completed?: boolean;
    status?: string;
}

export interface CustodyHoldingRecord {
    id: string;
    user_id: string;
    person_id: string;
    person_name?: string;
    original_amount: number;
    returned_amount: number;
    cash_held: number;
    bank_held: number;
    received_date?: string;
    expected_return_date?: string | null;
    purpose?: string | null;
    status?: string;
}

export interface CustodyLoanRecord {
    id: string;
    user_id: string;
    person_id: string;
    person_name?: string;
    principal_amount: number;
    repaid_amount: number;
    amount_spent: number;
    interest_paid?: number;
    borrowed_date?: string;
    expected_repayment_date?: string | null;
    storage_location?: AccountKind;
    purpose?: string | null;
    status?: string;
}

export interface DashboardDataset {
    accounts: AccountRecord[];
    transactions: TransactionRecord[];
    lendings: LendingRecord[];
    savingsGoals: SavingsGoalRecord[];
    custodyHoldings?: CustodyHoldingRecord[];
    custodyLoans?: CustodyLoanRecord[];
}

export interface TrendBucket {
    label: string;
    fullLabel: string;
    amount: number;
    pct: number;
}

export interface CategorySlice {
    category: string;
    amount: number;
    percentage: number;
    color: string;
}

export interface UpcomingPaymentItem {
    id: string;
    title: string;
    kind:
        | 'Lending Return'
        | 'Bill / Due'
        | 'Savings Deadline'
        | 'Custody Return'
        | 'Loan Repayment';
    dueDate: string;
    amount: number;
}

export interface SmartInsight {
    id: string;
    tone: 'positive' | 'warning' | 'info';
    text: string;
}

export interface FinancialSummary {
    cashBalance: number;
    bankBalance: number;
    totalMoney: number;
    reservedSavings: number;
    custodyCashHeld: number;
    custodyBankHeld: number;
    totalCustodyLiability: number;
    custodyHoldingsCount: number;
    totalBorrowedOutstanding: number;
    borrowedCashOutstanding: number;
    borrowedBankOutstanding: number;
    totalBorrowedSpent: number;
    totalLoanRepayments: number;
    custodyLoansCount: number;
    netPersonalMoney: number;
    availableToSpend: number;
    todaysExpense: number;
    monthlyExpense: number;
    totalEarnedIncome: number;
    highestSpendingCategory: string;
    netCashFlow: number;
    savingsContribution: number;
    totalLent: number;
    totalReturned: number;
    totalPendingLending: number;
    borrowerCount: number;
    activeGoalsCount: number;
    completedGoalsCount: number;
    overallGoalProgress: number;
    categoryBreakdown: CategorySlice[];
    totalCategoryExpense: number;
    recentTransactions: TransactionRecord[];
    moneyMovement: {
        income: number;
        expenses: number;
        lending: number;
        borrowing: number;
        lendingRepayments: number;
        borrowingRepayments: number;
        savingsAllocations: number;
    };
    healthScore: {
        status: 'ready' | 'insufficient_data';
        score: number;
        label: string;
        savingsRate: number;
        expenseRatio: number;
    };
    upcomingPayments: UpcomingPaymentItem[];
    insights: SmartInsight[];
}

const DONUT_COLORS = [
    '#176F88',
    '#0D9488',
    '#101827',
    '#3B82F6',
    '#D97706',
    '#64748B',
];

export function formatCurrency(amount: number): string {
    let symbol = '₹';
    let locale = 'en-IN';
    try {
        const raw = localStorage.getItem('monetra_active_prefs');
        if (raw) {
            const parsed = JSON.parse(raw) as {
                currency_symbol?: string;
                number_format?: string;
            };
            if (parsed.currency_symbol) symbol = parsed.currency_symbol;
            if (parsed.number_format) locale = parsed.number_format;
        }
    } catch {
        // Fallback to default INR formatting
    }
    return `${symbol}${Math.round(amount).toLocaleString(locale)}`;
}

export function formatShortDate(isoDate: string): string {
    const clean = (isoDate || '').slice(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) {
        const [y, m, d] = parts;
        try {
            const raw = localStorage.getItem('monetra_active_prefs');
            if (raw) {
                const parsed = JSON.parse(raw) as { date_format?: string };
                if (parsed.date_format === 'MM/DD/YYYY') return `${m}/${d}/${y}`;
                if (parsed.date_format === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
                if (parsed.date_format === 'DD/MM/YYYY') return `${d}/${m}/${y}`;
            }
        } catch {
            // Fallback below
        }
    }
    const parsedDate = new Date(isoDate);
    if (Number.isNaN(parsedDate.getTime())) return isoDate;
    return parsedDate.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}

export function computeFinancialSummary(dataset: DashboardDataset): FinancialSummary {
    const todayIso = new Date().toISOString().slice(0, 10);
    const currentMonth = todayIso.slice(0, 7);

    // 1. Account balances (Cash + Bank)
    const cashBalance = dataset.accounts
        .filter((a) => a.account_type === 'cash')
        .reduce((sum, a) => sum + Number(a.balance || 0), 0);

    const bankBalance = dataset.accounts
        .filter((a) => a.account_type === 'bank')
        .reduce((sum, a) => sum + Number(a.balance || 0), 0);

    const totalMoney = cashBalance + bankBalance;

    // 2. Reserved Savings (not double-counted, excluding cancelled goals)
    const activeGoals = dataset.savingsGoals.filter((g) => g.status !== 'cancelled');
    const reservedSavingsFromGoals = activeGoals.reduce(
        (sum, g) => sum + Number(g.saved_amount || 0),
        0
    );
    const netAllocations = dataset.transactions.reduce((sum, tx) => {
        if (tx.type === 'savings_allocation') return sum + Number(tx.amount || 0);
        if (tx.type === 'savings_withdrawal') return sum - Number(tx.amount || 0);
        return sum;
    }, 0);

    const reservedSavings = Math.max(
        0,
        dataset.savingsGoals.length > 0 ? reservedSavingsFromGoals : netAllocations
    );

    // 2b. Custody Liability (money held for others — separate from personal money, income, and savings)
    const activeCustodyHoldings = (dataset.custodyHoldings ?? []).filter(
        (c) =>
            c.status !== 'reversed' &&
            c.status !== 'fully_returned' &&
            Number(c.cash_held || 0) + Number(c.bank_held || 0) > 0
    );
    const custodyCashHeld = activeCustodyHoldings.reduce(
        (sum, c) => sum + Number(c.cash_held || 0),
        0
    );
    const custodyBankHeld = activeCustodyHoldings.reduce(
        (sum, c) => sum + Number(c.bank_held || 0),
        0
    );
    const totalCustodyLiability = custodyCashHeld + custodyBankHeld;
    const custodyHoldingsCount = activeCustodyHoldings.length;

    // 2c. Borrowed Money Liability (custody_loans — increases spendable cash/bank, deducted from Net Personal Money)
    const validLoans = (dataset.custodyLoans ?? []).filter(
        (l) => l.status !== 'reversed'
    );
    const openLoans = validLoans.filter(
        (l) => Number(l.principal_amount || 0) - Number(l.repaid_amount || 0) > 0
    );
    const totalBorrowedOutstanding = openLoans.reduce(
        (sum, l) =>
            sum + Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0)),
        0
    );
    const borrowedCashOutstanding = openLoans
        .filter((l) => l.storage_location === 'cash')
        .reduce(
            (sum, l) =>
                sum +
                Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0)),
            0
        );
    const borrowedBankOutstanding = openLoans
        .filter((l) => l.storage_location === 'bank')
        .reduce(
            (sum, l) =>
                sum +
                Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0)),
            0
        );
    const totalBorrowedSpent = validLoans.reduce(
        (sum, l) => sum + Number(l.amount_spent || 0),
        0
    );
    const totalLoanRepayments = validLoans.reduce(
        (sum, l) => sum + Number(l.repaid_amount || 0),
        0
    );
    const custodyLoansCount = openLoans.length;

    // Available to spend deducts Savings + Money Held for Others once (borrowed cash/bank remains spendable)
    const availableToSpend = Math.max(
        0,
        totalMoney - reservedSavings - totalCustodyLiability
    );
    // Net Personal Money deducts both custody held and borrowed debt liabilities exactly once
    const netPersonalMoney = totalMoney - totalCustodyLiability - totalBorrowedOutstanding;

    // 3. Expenses & Earned Income (excluding borrowed money & lending repayments)
    let todaysExpense = 0;
    let monthlyExpense = 0;
    let totalEarnedIncome = 0;
    let savingsContribution = 0;

    const movement = {
        income: 0,
        expenses: 0,
        lending: 0,
        borrowing: 0,
        lendingRepayments: 0,
        borrowingRepayments: 0,
        savingsAllocations: 0,
    };

    const categoryTotals = new Map<string, number>();

    for (const tx of dataset.transactions) {
        const amt = Number(tx.amount || 0);
        const txDate = (tx.transaction_date || '').slice(0, 10);

        switch (tx.type) {
            case 'expense':
                movement.expenses += amt;
                if (txDate === todayIso) todaysExpense += amt;
                if (txDate.startsWith(currentMonth)) monthlyExpense += amt;
                categoryTotals.set(
                    tx.category || 'Other',
                    (categoryTotals.get(tx.category || 'Other') ?? 0) + amt
                );
                break;
            case 'income':
                movement.income += amt;
                totalEarnedIncome += amt;
                break;
            case 'lending':
                movement.lending += amt;
                break;
            case 'lending_repayment':
                movement.lendingRepayments += amt;
                break;
            case 'borrowing':
                movement.borrowing += amt;
                break;
            case 'borrowing_repayment':
                movement.borrowingRepayments += amt;
                break;
            case 'savings_allocation':
                movement.savingsAllocations += amt;
                if (txDate.startsWith(currentMonth)) savingsContribution += amt;
                break;
            default:
                break;
        }
    }

    const totalCategoryExpense = Array.from(categoryTotals.values()).reduce(
        (sum, v) => sum + v,
        0
    );

    const categoryBreakdown: CategorySlice[] = Array.from(categoryTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount], idx) => ({
            category,
            amount,
            percentage:
                totalCategoryExpense > 0
                    ? Math.round((amount / totalCategoryExpense) * 100)
                    : 0,
            color: DONUT_COLORS[idx % DONUT_COLORS.length],
        }));

    const highestSpendingCategory =
        categoryBreakdown.length > 0 ? categoryBreakdown[0].category : 'None';

    // 4. Lending Overview (excluding cancelled records)
    const activeLendings = dataset.lendings.filter((l) => l.status !== 'cancelled');
    const totalLent = activeLendings.reduce(
        (sum, l) => sum + Number(l.amount_lent || 0),
        0
    );
    const totalReturned = activeLendings.reduce(
        (sum, l) => sum + Number(l.amount_repaid || 0),
        0
    );
    const totalPendingLending = Math.max(0, totalLent - totalReturned);
    const borrowerCount = new Set(
        activeLendings
            .map((l) => l.borrower_name.trim().toLowerCase())
            .filter(Boolean)
    ).size;

    // 5. Savings Overview (excluding cancelled goals)
    const completedGoalsCount = activeGoals.filter(
        (g) => g.completed || g.status === 'completed' || Number(g.saved_amount) >= Number(g.target_amount)
    ).length;
    const activeGoalsCount = Math.max(
        0,
        activeGoals.length - completedGoalsCount
    );
    const totalTarget = activeGoals.reduce(
        (sum, g) => sum + Number(g.target_amount || 0),
        0
    );
    const overallGoalProgress =
        totalTarget > 0
            ? Math.min(100, Math.round((reservedSavingsFromGoals / totalTarget) * 100))
            : 0;

    // 6. Recent Transactions (latest 8)
    const recentTransactions = [...dataset.transactions]
        .sort((a, b) => (b.transaction_date || '').localeCompare(a.transaction_date || ''))
        .slice(0, 8);

    // 7. Net Cash Flow
    const netCashFlow = totalEarnedIncome - monthlyExpense;

    // 8. Financial Health Score (strictly from documented indicators)
    const hasEnoughData = totalEarnedIncome > 0 || monthlyExpense > 0;
    let healthScore: FinancialSummary['healthScore'];

    if (!hasEnoughData) {
        healthScore = {
            status: 'insufficient_data',
            score: 0,
            label: 'Insufficient Data',
            savingsRate: 0,
            expenseRatio: 0,
        };
    } else {
        const savingsRate =
            totalMoney > 0 ? Math.round((reservedSavings / totalMoney) * 100) : 0;
        const expenseRatio =
            totalEarnedIncome > 0
                ? Math.round((monthlyExpense / totalEarnedIncome) * 100)
                : 100;

        // Weighted score out of 100 based on documented ratios
        const expenseComponent = Math.max(0, Math.min(50, Math.round((100 - expenseRatio) * 0.5)));
        const savingsComponent = Math.max(0, Math.min(30, Math.round(savingsRate * 0.6)));
        const lendingRecovery =
            totalLent > 0
                ? Math.round((totalReturned / totalLent) * 20)
                : 20;

        const score = Math.max(0, Math.min(100, expenseComponent + savingsComponent + lendingRecovery));
        const label =
            score >= 75 ? 'Strong' : score >= 50 ? 'Moderate' : 'Needs Attention';

        healthScore = {
            status: 'ready',
            score,
            label,
            savingsRate,
            expenseRatio,
        };
    }

    // 9. Upcoming Payments (only actual dates from records)
    const upcomingPayments: UpcomingPaymentItem[] = [];
    for (const l of dataset.lendings) {
        const pending = Number(l.amount_lent || 0) - Number(l.amount_repaid || 0);
        if (pending > 0 && l.expected_return_date && l.expected_return_date >= todayIso) {
            upcomingPayments.push({
                id: `lend-${l.id}`,
                title: `Return from ${l.borrower_name}`,
                kind: 'Lending Return',
                dueDate: l.expected_return_date,
                amount: pending,
            });
        }
    }
    for (const tx of dataset.transactions) {
        if (tx.due_date && tx.due_date >= todayIso) {
            upcomingPayments.push({
                id: `tx-${tx.id}`,
                title: tx.title,
                kind: 'Bill / Due',
                dueDate: tx.due_date,
                amount: Number(tx.amount || 0),
            });
        }
    }
    for (const g of dataset.savingsGoals) {
        const remaining = Number(g.target_amount || 0) - Number(g.saved_amount || 0);
        if (remaining > 0 && g.target_date && g.target_date >= todayIso) {
            upcomingPayments.push({
                id: `goal-${g.id}`,
                title: g.goal_name,
                kind: 'Savings Deadline',
                dueDate: g.target_date,
                amount: remaining,
            });
        }
    }
    for (const ch of dataset.custodyHoldings ?? []) {
        if (ch.status === 'reversed' || ch.status === 'fully_returned') continue;
        const remaining = Math.max(
            0,
            Number(ch.original_amount || 0) - Number(ch.returned_amount || 0)
        );
        if (remaining > 0 && ch.expected_return_date && ch.expected_return_date >= todayIso) {
            upcomingPayments.push({
                id: `cust-ret-${ch.id}`,
                title: ch.person_name ? `Return to ${ch.person_name}` : 'Custody Return Due',
                kind: 'Custody Return',
                dueDate: ch.expected_return_date,
                amount: remaining,
            });
        }
    }
    for (const cl of dataset.custodyLoans ?? []) {
        if (cl.status === 'reversed' || cl.status === 'fully_repaid') continue;
        const remaining = Math.max(
            0,
            Number(cl.principal_amount || 0) - Number(cl.repaid_amount || 0)
        );
        if (remaining > 0 && cl.expected_repayment_date && cl.expected_repayment_date >= todayIso) {
            upcomingPayments.push({
                id: `cust-loan-${cl.id}`,
                title: cl.person_name ? `Repay Loan: ${cl.person_name}` : 'Loan Repayment Due',
                kind: 'Loan Repayment',
                dueDate: cl.expected_repayment_date,
                amount: remaining,
            });
        }
    }
    upcomingPayments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    // 10. Smart Insights (derived strictly from actual records)
    const insights: SmartInsight[] = [];
    if (categoryBreakdown.length > 0) {
        const top = categoryBreakdown[0];
        insights.push({
            id: 'ins-top-cat',
            tone: 'info',
            text: `${top.category} accounts for ${top.percentage}% (${formatCurrency(top.amount)}) of your recorded expenses.`,
        });
    }
    if (totalEarnedIncome > 0) {
        insights.push({
            id: 'ins-cashflow',
            tone: netCashFlow >= 0 ? 'positive' : 'warning',
            text:
                netCashFlow >= 0
                    ? `Net cash flow is positive at ${formatCurrency(netCashFlow)}.`
                    : `Monthly expenses exceed earned income by ${formatCurrency(Math.abs(netCashFlow))}.`,
        });
    }
    if (totalPendingLending > 0) {
        insights.push({
            id: 'ins-lending',
            tone: 'warning',
            text: `${formatCurrency(totalPendingLending)} is currently pending across ${borrowerCount} borrower${borrowerCount === 1 ? '' : 's'}.`,
        });
    }
    if (dataset.savingsGoals.length > 0) {
        insights.push({
            id: 'ins-savings',
            tone: 'positive',
            text: `Overall savings goal progress is at ${overallGoalProgress}% (${completedGoalsCount} completed, ${activeGoalsCount} active).`,
        });
    }

    return {
        cashBalance,
        bankBalance,
        totalMoney,
        reservedSavings,
        custodyCashHeld,
        custodyBankHeld,
        totalCustodyLiability,
        custodyHoldingsCount,
        totalBorrowedOutstanding,
        borrowedCashOutstanding,
        borrowedBankOutstanding,
        totalBorrowedSpent,
        totalLoanRepayments,
        custodyLoansCount,
        netPersonalMoney,
        availableToSpend,
        todaysExpense,
        monthlyExpense,
        totalEarnedIncome,
        highestSpendingCategory,
        netCashFlow,
        savingsContribution,
        totalLent,
        totalReturned,
        totalPendingLending,
        borrowerCount,
        activeGoalsCount,
        completedGoalsCount,
        overallGoalProgress,
        categoryBreakdown,
        totalCategoryExpense,
        recentTransactions,
        moneyMovement: movement,
        healthScore,
        upcomingPayments: upcomingPayments.slice(0, 6),
        insights,
    };
}

export function computeExpenseTrend(
    transactions: TransactionRecord[],
    period: TrendPeriod
): TrendBucket[] {
    const expenses = transactions.filter((t) => t.type === 'expense');
    const now = new Date();
    const buckets: { key: string; label: string; fullLabel: string; amount: number }[] = [];

    if (period === '7d') {
        for (let i = 6; i >= 0; i--) {
            const d = new Date(now.getTime() - i * 86400000);
            const iso = d.toISOString().slice(0, 10);
            buckets.push({
                key: iso,
                label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
                fullLabel: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
                amount: 0,
            });
        }
        for (const tx of expenses) {
            const k = (tx.transaction_date || '').slice(0, 10);
            const target = buckets.find((b) => b.key === k);
            if (target) target.amount += Number(tx.amount || 0);
        }
    } else if (period === '30d') {
        // Group into 6 five-day buckets over the last 30 days for clean readability
        for (let i = 5; i >= 0; i--) {
            const end = new Date(now.getTime() - i * 5 * 86400000);
            const start = new Date(end.getTime() - 4 * 86400000);
            const startIso = start.toISOString().slice(0, 10);
            const endIso = end.toISOString().slice(0, 10);
            const label = end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            const amount = expenses
                .filter((tx) => {
                    const d = (tx.transaction_date || '').slice(0, 10);
                    return d >= startIso && d <= endIso;
                })
                .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

            buckets.push({
                key: endIso,
                label,
                fullLabel: `${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${label}`,
                amount,
            });
        }
    } else {
        const monthCount = period === '6m' ? 6 : 12;
        for (let i = monthCount - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const label = d.toLocaleDateString('en-IN', { month: 'short' });
            const fullLabel = d.toLocaleDateString('en-IN', {
                month: 'long',
                year: 'numeric',
            });
            const amount = expenses
                .filter((tx) => (tx.transaction_date || '').startsWith(ym))
                .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
            buckets.push({ key: ym, label, fullLabel, amount });
        }
    }

    const maxAmount = Math.max(1, ...buckets.map((b) => b.amount));
    return buckets.map((b) => ({
        label: b.label,
        fullLabel: b.fullLabel,
        amount: b.amount,
        pct: b.amount > 0 ? Math.max(8, Math.round((b.amount / maxAmount) * 100)) : 0,
    }));
}
