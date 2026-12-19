import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    Activity,
    AlertCircle,
    ArrowLeftRight,
    ArrowUpRight,
    Banknote,
    CalendarClock,
    HandCoins,
    Landmark,
    PiggyBank,
    Plus,
    RefreshCw,
    ShieldCheck,
    Sparkles,
    TrendingUp,
    Wallet,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import { supabase } from '../services/supabase';
import { NAV_ITEMS, type NavSection } from '../utils/navigation';
import {
    computeExpenseTrend,
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type DashboardDataset,
    type TrendPeriod,
} from '../utils/financialCalculations';
import '../styles/dashboard.css';

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
    custodyHoldings: [],
    custodyLoans: [],
};

const TREND_PERIODS: { id: TrendPeriod; label: string }[] = [
    { id: '7d', label: 'Last 7 Days' },
    { id: '30d', label: 'Last 30 Days' },
    { id: '6m', label: 'Last 6 Months' },
    { id: '12m', label: 'Last 12 Months' },
];

export default function Dashboard() {
    const navigate = useNavigate();
    const location = useLocation();
    const initialSection = (location.state as { section?: NavSection } | null)?.section;

    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [activeNav, setActiveNav] = useState<NavSection>(
        initialSection && initialSection !== 'calendar' ? initialSection : 'dashboard'
    );
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [dataset, setDataset] = useState<DashboardDataset>(EMPTY_DATASET);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [trendPeriod, setTrendPeriod] = useState<TrendPeriod>('7d');
    const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

    const fetchAndApply = useCallback(async (isActive: () => boolean) => {
        try {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (!isActive()) return;

            if (userError || !userData.user) {
                setError('Unable to verify your session. Please sign in again.');
                setLoading(false);
                return;
            }

            const user = userData.user;
            const email = user.email ?? '';
            const metaName =
                (user.user_metadata?.full_name as string | undefined) ||
                (user.user_metadata?.name as string | undefined);

            setUserEmail(email);
            setUserName(metaName?.trim() || (email ? email.split('@')[0] : 'User'));

            const result = await fetchDashboardDataset(user.id);
            if (!isActive()) return;

            if (result.error) {
                setError(result.error);
            } else {
                setDataset(result.dataset);
            }
        } catch {
            if (isActive()) {
                setError('Failed to load dashboard data. Please try again.');
            }
        } finally {
            if (isActive()) {
                setLoading(false);
            }
        }
    }, []);

    const loadDashboardData = useCallback(() => {
        setLoading(true);
        setError(null);
        void fetchAndApply(() => true);
    }, [fetchAndApply]);

    useEffect(() => {
        let active = true;

        async function loadInitial() {
            await fetchAndApply(() => active);
        }

        void loadInitial();

        return () => {
            active = false;
        };
    }, [fetchAndApply]);

    const handleLogout = async () => {
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
    };

    const handleToggleSidebar = () => {
        if (window.innerWidth <= 960) {
            setMobileDrawerOpen((prev) => !prev);
        } else {
            setSidebarCollapsed((prev) => !prev);
        }
    };

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'calendar') {
            navigate('/calendar');
            return;
        }
        if (nav === 'spendly') {
            navigate('/spendly');
            return;
        }
        if (nav === 'lendly') {
            navigate('/lendly');
            return;
        }
        if (nav === 'inflow') {
            navigate('/inflow');
            return;
        }
        if (nav === 'saveora') {
            navigate('/saveora');
            return;
        }
        if (nav === 'custody') {
            navigate('/custody');
            return;
        }
        if (nav === 'convert') {
            navigate('/convert');
            return;
        }
        if (nav === 'reports') {
            navigate('/reports');
            return;
        }
        if (nav === 'settings') {
            navigate('/settings');
            return;
        }
        setActiveNav(nav);
    };

    const summary = useMemo(() => computeFinancialSummary(dataset), [dataset]);

    const trendBuckets = useMemo(
        () => computeExpenseTrend(dataset.transactions, trendPeriod),
        [dataset.transactions, trendPeriod]
    );

    const donutSegments = useMemo(() => {
        if (summary.totalCategoryExpense === 0) return [];
        const radius = 50;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;

        return summary.categoryBreakdown.slice(0, 6).map((item) => {
            const ratio = item.amount / summary.totalCategoryExpense;
            const dash = ratio * circumference;
            const segment = {
                ...item,
                dashArray: `${dash} ${circumference - dash}`,
                dashOffset: -offset,
            };
            offset += dash;
            return segment;
        });
    }, [summary.categoryBreakdown, summary.totalCategoryExpense]);

    const filteredRecentTransactions = useMemo(() => {
        if (!selectedCategory) return summary.recentTransactions;
        return dataset.transactions
            .filter(
                (tx) =>
                    tx.type === 'expense' &&
                    (tx.category || 'Other') === selectedCategory
            )
            .sort((a, b) => (b.transaction_date || '').localeCompare(a.transaction_date || ''))
            .slice(0, 8);
    }, [dataset.transactions, selectedCategory, summary.recentTransactions]);

    const incomeVsExpenseMax = Math.max(
        1,
        summary.totalEarnedIncome,
        summary.monthlyExpense,
        Math.abs(summary.netCashFlow),
        summary.savingsContribution
    );

    const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeNav);

    return (
        <div
            className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
        >
            <Sidebar
                activeNav={activeNav}
                collapsed={sidebarCollapsed}
                mobileOpen={mobileDrawerOpen}
                userName={userName}
                userEmail={userEmail}
                onSelectNav={handleSelectNav}
                onCloseMobile={() => setMobileDrawerOpen(false)}
                onLogout={handleLogout}
            />

            <div className="dash-main">
                <DashboardHeader
                    userName={userName}
                    userEmail={userEmail}
                    collapsed={sidebarCollapsed}
                    pendingLending={summary.totalPendingLending}
                    upcomingPayments={summary.upcomingPayments}
                    onToggleSidebar={handleToggleSidebar}
                    onLogout={handleLogout}
                    onOpenSettings={() => handleSelectNav('settings')}
                />

                {activeNav !== 'dashboard' ? (
                    <main className="dash-content">
                        <section className="dash-module-panel">
                            <div className="dash-card dash-module-card">
                                <h2>{activeNavMeta?.label}</h2>
                                <p>{activeNavMeta?.description}</p>
                                <div className="dash-module-note">
                                    This module route is connected and preserved. Internal
                                    forms and workflows for {activeNavMeta?.label} remain
                                    scoped to their dedicated phase.
                                </div>
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={() => handleSelectNav('dashboard')}
                                >
                                    ← Back to Dashboard
                                </button>
                            </div>
                        </section>
                    </main>
                ) : (
                    <main className="dash-content">
                        {/* ERROR STATE */}
                        {error && (
                            <div className="dash-error-banner" role="alert">
                                <div className="dash-error-text">
                                    <AlertCircle size={18} />
                                    <span>{error}</span>
                                </div>
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={loadDashboardData}
                                >
                                    <RefreshCw size={14} />
                                    <span>Retry</span>
                                </button>
                            </div>
                        )}

                        {/* QUICK ACTIONS */}
                        <section className="dash-section-header" aria-label="Quick Actions">
                            <h2 className="dash-section-title">Financial Overview</h2>
                            <div className="dash-quick-actions">
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={() => handleSelectNav('spendly')}
                                >
                                    <Plus size={15} />
                                    <span>Add Expense</span>
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => handleSelectNav('lendly')}
                                >
                                    <Plus size={15} />
                                    <span>Add Lending</span>
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => handleSelectNav('inflow')}
                                >
                                    <Plus size={15} />
                                    <span>Add Received Money</span>
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => handleSelectNav('saveora')}
                                >
                                    <Plus size={15} />
                                    <span>Add Savings</span>
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => handleSelectNav('convert')}
                                >
                                    <ArrowLeftRight size={15} />
                                    <span>Account ↔ Cash</span>
                                </button>
                            </div>
                        </section>

                        {/* 5 FINANCIAL SUMMARY CARDS */}
                        <section className="dash-kpi-grid" aria-label="Account Balances">
                            {loading ? (
                                Array.from({ length: 5 }).map((_, idx) => (
                                    <div key={idx} className="dash-kpi-card dash-skeleton-card">
                                        <div className="dash-skel dash-skel-sm" />
                                        <div className="dash-skel dash-skel-lg" />
                                        <div className="dash-skel dash-skel-xs" />
                                    </div>
                                ))
                            ) : (
                                <>
                                    <article className="dash-kpi-card navy">
                                        <div className="dash-kpi-head">
                                            <span>Total Money</span>
                                            <Wallet size={20} strokeWidth={1.8} />
                                        </div>
                                        <strong>{formatCurrency(summary.totalMoney)}</strong>
                                        <small>Cash + Bank Balance</small>
                                    </article>

                                    <article className="dash-kpi-card">
                                        <div className="dash-kpi-head">
                                            <span>Cash Balance</span>
                                            <Banknote size={20} strokeWidth={1.8} />
                                        </div>
                                        <strong>{formatCurrency(summary.cashBalance)}</strong>
                                        <small>Physical Wallet</small>
                                    </article>

                                    <article className="dash-kpi-card">
                                        <div className="dash-kpi-head">
                                            <span>Bank Balance</span>
                                            <Landmark size={20} strokeWidth={1.8} />
                                        </div>
                                        <strong>{formatCurrency(summary.bankBalance)}</strong>
                                        <small>Linked Bank Accounts</small>
                                    </article>

                                    <article className="dash-kpi-card">
                                        <div className="dash-kpi-head">
                                            <span>Savings</span>
                                            <PiggyBank size={20} strokeWidth={1.8} />
                                        </div>
                                        <strong>{formatCurrency(summary.reservedSavings)}</strong>
                                        <small>Reserved Funds</small>
                                    </article>

                                    <article className="dash-kpi-card teal-tint">
                                        <div className="dash-kpi-head">
                                            <span>Available to Spend</span>
                                            <ShieldCheck size={20} strokeWidth={1.8} />
                                        </div>
                                        <strong>
                                            {formatCurrency(summary.availableToSpend)}
                                        </strong>
                                        <small>
                                            {summary.totalCustodyLiability > 0
                                                ? 'Total Money − Savings − Custody'
                                                : 'Total Money − Savings'}
                                        </small>
                                    </article>
                                </>
                            )}
                        </section>

                        {/* CUSTODY & BORROWING LIABILITIES SUMMARY */}
                        <section
                            className="dash-card dash-custody-strip"
                            aria-label="Custody Liabilities Summary"
                        >
                            <div className="dash-card-head dash-card-head-wrap">
                                <div>
                                    <span className="dash-icon-title">
                                        <HandCoins size={16} />
                                        <h3>Custody — Money Held &amp; Borrowed</h3>
                                    </span>
                                    <small className="dash-custody-sub">
                                        External obligations tracked separately from personal
                                        income and savings
                                    </small>
                                </div>
                                <button
                                    type="button"
                                    className="dash-link-btn"
                                    onClick={() => handleSelectNav('custody')}
                                >
                                    <span>Manage Custody</span>
                                    <ArrowUpRight size={14} />
                                </button>
                            </div>

                            <div className="dash-custody-metrics five">
                                <div className="dash-custody-metric total">
                                    <span>Money Held for Others</span>
                                    <strong>
                                        {loading
                                            ? '—'
                                            : formatCurrency(summary.totalCustodyLiability)}
                                    </strong>
                                    <small>
                                        Cash: {formatCurrency(summary.custodyCashHeld)} • Bank:{' '}
                                        {formatCurrency(summary.custodyBankHeld)}
                                    </small>
                                </div>
                                <div className="dash-custody-metric borrowed">
                                    <span>Borrowed Money Outstanding</span>
                                    <strong>
                                        {loading
                                            ? '—'
                                            : formatCurrency(summary.totalBorrowedOutstanding)}
                                    </strong>
                                    <small>
                                        Cash: {formatCurrency(summary.borrowedCashOutstanding)} •
                                        Bank: {formatCurrency(summary.borrowedBankOutstanding)}
                                    </small>
                                </div>
                                <div className="dash-custody-metric">
                                    <span>Borrowed Funds Spent</span>
                                    <strong>
                                        {loading
                                            ? '—'
                                            : formatCurrency(summary.totalBorrowedSpent)}
                                    </strong>
                                    <small>Tracked via Spendly expenses</small>
                                </div>
                                <div className="dash-custody-metric">
                                    <span>Loan Repayments</span>
                                    <strong className="income">
                                        {loading
                                            ? '—'
                                            : formatCurrency(summary.totalLoanRepayments)}
                                    </strong>
                                    <small>Principal repaid to lenders</small>
                                </div>
                                <div className="dash-custody-metric net">
                                    <span>Net Personal Money</span>
                                    <strong>
                                        {loading ? '—' : formatCurrency(summary.netPersonalMoney)}
                                    </strong>
                                    <small>Total Money − Held − Borrowed</small>
                                </div>
                            </div>
                        </section>

                        {/* 3 OVERVIEW CARDS */}
                        <section className="dash-summary-grid" aria-label="Module Overviews">
                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Expense Overview</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('spendly')}
                                    >
                                        <span>Spendly</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>
                                <div className="dash-stat-list">
                                    <div>
                                        <span>Today&apos;s Expense</span>
                                        <strong>{formatCurrency(summary.todaysExpense)}</strong>
                                    </div>
                                    <div>
                                        <span>Monthly Expense</span>
                                        <strong className="expense">
                                            {formatCurrency(summary.monthlyExpense)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Total Income</span>
                                        <strong className="income">
                                            {formatCurrency(summary.totalEarnedIncome)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Highest Spending Category</span>
                                        <strong>{summary.highestSpendingCategory}</strong>
                                    </div>
                                </div>
                            </article>

                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Lending Overview</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('lendly')}
                                    >
                                        <span>Lendly</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>
                                <div className="dash-stat-list">
                                    <div>
                                        <span>Total Lent</span>
                                        <strong>{formatCurrency(summary.totalLent)}</strong>
                                    </div>
                                    <div>
                                        <span>Total Returned</span>
                                        <strong className="income">
                                            {formatCurrency(summary.totalReturned)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Total Pending</span>
                                        <strong className="warn">
                                            {formatCurrency(summary.totalPendingLending)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Number of Borrowers</span>
                                        <strong>{summary.borrowerCount}</strong>
                                    </div>
                                </div>
                            </article>

                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Savings Overview</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('saveora')}
                                    >
                                        <span>Saveora</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>
                                <div className="dash-stat-list">
                                    <div>
                                        <span>Total Savings</span>
                                        <strong>{formatCurrency(summary.reservedSavings)}</strong>
                                    </div>
                                    <div>
                                        <span>Active Goals</span>
                                        <strong>{summary.activeGoalsCount}</strong>
                                    </div>
                                    <div>
                                        <span>Completed Goals</span>
                                        <strong className="income">
                                            {summary.completedGoalsCount}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Goal Progress</span>
                                        <strong>{summary.overallGoalProgress}%</strong>
                                    </div>
                                </div>
                            </article>
                        </section>

                        {/* 2-COLUMN CHARTS ROW 1: MONTHLY EXPENSE TREND + INCOME VS EXPENSE */}
                        <section className="dash-charts-grid">
                            <article className="dash-card">
                                <div className="dash-card-head dash-card-head-wrap">
                                    <h3>Monthly Expense Trend</h3>
                                    <div className="dash-period-tabs" role="tablist">
                                        {TREND_PERIODS.map((p) => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                role="tab"
                                                aria-selected={trendPeriod === p.id}
                                                className={`dash-period-tab ${
                                                    trendPeriod === p.id ? 'active' : ''
                                                }`}
                                                onClick={() => setTrendPeriod(p.id)}
                                            >
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {loading ? (
                                    <div className="dash-chart-skeleton">
                                        <div className="dash-skel" style={{ height: '180px' }} />
                                    </div>
                                ) : trendBuckets.every((b) => b.amount === 0) ? (
                                    <div className="dash-empty-box" style={{ height: '180px' }}>
                                        No expense records found for this period.
                                    </div>
                                ) : (
                                    <div
                                        className="dash-bar-chart"
                                        style={{
                                            gridTemplateColumns: `repeat(${trendBuckets.length}, minmax(0, 1fr))`,
                                        }}
                                    >
                                        {trendBuckets.map((bar, idx) => (
                                            <div
                                                key={bar.fullLabel}
                                                className="dash-bar-col"
                                                onMouseEnter={() => setHoveredBarIdx(idx)}
                                                onMouseLeave={() => setHoveredBarIdx(null)}
                                            >
                                                {hoveredBarIdx === idx && (
                                                    <div className="dash-bar-tooltip">
                                                        <strong>{bar.fullLabel}</strong>
                                                        <span>{formatCurrency(bar.amount)}</span>
                                                    </div>
                                                )}
                                                <div className="dash-bar-track">
                                                    <div
                                                        className="dash-bar-fill"
                                                        style={{ height: `${bar.pct}%` }}
                                                    />
                                                </div>
                                                <small>{bar.label}</small>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </article>

                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Income vs Expense</h3>
                                    <small>Earned Income Only</small>
                                </div>

                                <div className="dash-compare-chart">
                                    <div className="dash-compare-row">
                                        <div className="dash-compare-label">
                                            <span>Total Income</span>
                                            <strong className="income">
                                                {formatCurrency(summary.totalEarnedIncome)}
                                            </strong>
                                        </div>
                                        <div className="dash-progress-track">
                                            <div
                                                className="dash-progress-fill income"
                                                style={{
                                                    width: `${
                                                        summary.totalEarnedIncome > 0
                                                            ? Math.round(
                                                                  (summary.totalEarnedIncome /
                                                                      incomeVsExpenseMax) *
                                                                      100
                                                              )
                                                            : 0
                                                    }%`,
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div className="dash-compare-row">
                                        <div className="dash-compare-label">
                                            <span>Monthly Expense</span>
                                            <strong className="expense">
                                                {formatCurrency(summary.monthlyExpense)}
                                            </strong>
                                        </div>
                                        <div className="dash-progress-track">
                                            <div
                                                className="dash-progress-fill expense"
                                                style={{
                                                    width: `${
                                                        summary.monthlyExpense > 0
                                                            ? Math.round(
                                                                  (summary.monthlyExpense /
                                                                      incomeVsExpenseMax) *
                                                                      100
                                                              )
                                                            : 0
                                                    }%`,
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div className="dash-compare-row">
                                        <div className="dash-compare-label">
                                            <span>Net Cash Flow</span>
                                            <strong
                                                className={
                                                    summary.netCashFlow >= 0 ? 'income' : 'expense'
                                                }
                                            >
                                                {summary.netCashFlow >= 0 ? '+' : '−'}
                                                {formatCurrency(Math.abs(summary.netCashFlow))}
                                            </strong>
                                        </div>
                                        <div className="dash-progress-track">
                                            <div
                                                className={`dash-progress-fill ${
                                                    summary.netCashFlow >= 0 ? 'income' : 'expense'
                                                }`}
                                                style={{
                                                    width: `${
                                                        summary.netCashFlow !== 0
                                                            ? Math.round(
                                                                  (Math.abs(summary.netCashFlow) /
                                                                      incomeVsExpenseMax) *
                                                                      100
                                                              )
                                                            : 0
                                                    }%`,
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div className="dash-compare-row">
                                        <div className="dash-compare-label">
                                            <span>Savings Contribution</span>
                                            <strong className="teal">
                                                {formatCurrency(summary.savingsContribution)}
                                            </strong>
                                        </div>
                                        <div className="dash-progress-track">
                                            <div
                                                className="dash-progress-fill teal"
                                                style={{
                                                    width: `${
                                                        summary.savingsContribution > 0
                                                            ? Math.round(
                                                                  (summary.savingsContribution /
                                                                      incomeVsExpenseMax) *
                                                                      100
                                                              )
                                                            : 0
                                                    }%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </article>
                        </section>

                        {/* 2-COLUMN CHARTS ROW 2: CATEGORY-WISE EXPENSE + SAVINGS PROGRESS */}
                        <section className="dash-charts-grid">
                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Category-wise Expense</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('spendly')}
                                    >
                                        <span>View All</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>

                                {loading ? (
                                    <div className="dash-skel" style={{ height: '150px' }} />
                                ) : donutSegments.length === 0 ? (
                                    <div className="dash-empty-box">
                                        No category expenses recorded yet.
                                    </div>
                                ) : (
                                    <div className="dash-donut-wrap">
                                        <div className="dash-donut-svg-box">
                                            <svg viewBox="0 0 140 140" className="dash-donut-svg">
                                                <circle
                                                    cx="70"
                                                    cy="70"
                                                    r="50"
                                                    fill="none"
                                                    stroke="#E2E8F0"
                                                    strokeWidth="16"
                                                />
                                                {donutSegments.map((seg) => (
                                                    <circle
                                                        key={seg.category}
                                                        cx="70"
                                                        cy="70"
                                                        r="50"
                                                        fill="none"
                                                        stroke={seg.color}
                                                        strokeWidth="16"
                                                        strokeDasharray={seg.dashArray}
                                                        strokeDashoffset={seg.dashOffset}
                                                        transform="rotate(-90 70 70)"
                                                        style={{
                                                            opacity:
                                                                selectedCategory &&
                                                                selectedCategory !== seg.category
                                                                    ? 0.35
                                                                    : 1,
                                                            cursor: 'pointer',
                                                        }}
                                                        onClick={() =>
                                                            setSelectedCategory((prev) =>
                                                                prev === seg.category
                                                                    ? null
                                                                    : seg.category
                                                            )
                                                        }
                                                    />
                                                ))}
                                            </svg>
                                            <div className="dash-donut-center">
                                                <small>Total</small>
                                                <strong>
                                                    {formatCurrency(summary.totalCategoryExpense)}
                                                </strong>
                                            </div>
                                        </div>

                                        <ul className="dash-legend">
                                            {donutSegments.map((seg) => (
                                                <li key={seg.category}>
                                                    <button
                                                        type="button"
                                                        className={`dash-legend-btn ${
                                                            selectedCategory === seg.category
                                                                ? 'active'
                                                                : ''
                                                        }`}
                                                        onClick={() =>
                                                            setSelectedCategory((prev) =>
                                                                prev === seg.category
                                                                    ? null
                                                                    : seg.category
                                                            )
                                                        }
                                                    >
                                                        <span
                                                            className="dash-legend-dot"
                                                            style={{ background: seg.color }}
                                                        />
                                                        <span className="dash-legend-name">
                                                            {seg.category}
                                                        </span>
                                                        <span className="dash-legend-amt">
                                                            {formatCurrency(seg.amount)}
                                                        </span>
                                                        <strong>{seg.percentage}%</strong>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </article>

                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Savings Progress</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('saveora')}
                                    >
                                        <span>Saveora</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>

                                {loading ? (
                                    <div className="dash-skel" style={{ height: '150px' }} />
                                ) : dataset.savingsGoals.length === 0 ? (
                                    <div className="dash-empty-box">
                                        No savings goals created yet.
                                    </div>
                                ) : (
                                    <div className="dash-goals-list">
                                        {dataset.savingsGoals.slice(0, 4).map((goal) => {
                                            const saved = Number(goal.saved_amount || 0);
                                            const target = Number(goal.target_amount || 0);
                                            const remaining = Math.max(0, target - saved);
                                            const pct =
                                                target > 0
                                                    ? Math.min(100, Math.round((saved / target) * 100))
                                                    : 0;

                                            return (
                                                <div key={goal.id} className="dash-goal-item">
                                                    <div className="dash-goal-top">
                                                        <strong>{goal.goal_name}</strong>
                                                        <span>{pct}%</span>
                                                    </div>
                                                    <div className="dash-progress-track">
                                                        <div
                                                            className="dash-progress-fill teal"
                                                            style={{ width: `${pct}%` }}
                                                        />
                                                    </div>
                                                    <div className="dash-goal-meta">
                                                        <span>
                                                            Saved: {formatCurrency(saved)} /{' '}
                                                            {formatCurrency(target)}
                                                        </span>
                                                        <span>
                                                            Remaining: {formatCurrency(remaining)}
                                                            {goal.target_date
                                                                ? ` • Target: ${formatShortDate(goal.target_date)}`
                                                                : ''}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </article>
                        </section>

                        {/* LOWER DASHBOARD: RECENT TRANSACTIONS + ADDITIONAL SECTIONS */}
                        <section className="dash-lower-grid">
                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <div className="dash-title-with-filter">
                                        <h3>Recent Transactions</h3>
                                        {selectedCategory && (
                                            <button
                                                type="button"
                                                className="dash-filter-chip"
                                                onClick={() => setSelectedCategory(null)}
                                            >
                                                {selectedCategory} ✕
                                            </button>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => handleSelectNav('reports')}
                                    >
                                        <span>View All</span>
                                        <ArrowUpRight size={14} />
                                    </button>
                                </div>

                                {loading ? (
                                    <div className="dash-skel" style={{ height: '160px' }} />
                                ) : filteredRecentTransactions.length === 0 ? (
                                    <div className="dash-empty-box">
                                        {selectedCategory
                                            ? `No recent expenses in "${selectedCategory}".`
                                            : 'No transactions recorded yet.'}
                                    </div>
                                ) : (
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Transaction</th>
                                                    <th>Category</th>
                                                    <th>Date</th>
                                                    <th>Method</th>
                                                    <th>Type</th>
                                                    <th className="align-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredRecentTransactions.map((tx) => {
                                                    const isIncome =
                                                        tx.type === 'income' ||
                                                        tx.type === 'lending_repayment';
                                                    const isExpense =
                                                        tx.type === 'expense' ||
                                                        tx.type === 'lending';

                                                    return (
                                                        <tr key={tx.id}>
                                                            <td className="tx-name">{tx.title}</td>
                                                            <td>{tx.category}</td>
                                                            <td>
                                                                {formatShortDate(
                                                                    tx.transaction_date
                                                                )}
                                                            </td>
                                                            <td className="tx-method">
                                                                {tx.payment_method}
                                                            </td>
                                                            <td>
                                                                <span
                                                                    className={`dash-type-pill ${
                                                                        isIncome
                                                                            ? 'income'
                                                                            : isExpense
                                                                              ? 'expense'
                                                                              : 'neutral'
                                                                    }`}
                                                                >
                                                                    {tx.type.replace(/_/g, ' ')}
                                                                </span>
                                                            </td>
                                                            <td
                                                                className={`align-right tx-amt ${
                                                                    isIncome
                                                                        ? 'income'
                                                                        : isExpense
                                                                          ? 'expense'
                                                                          : ''
                                                                }`}
                                                            >
                                                                {isIncome ? '+' : isExpense ? '−' : ''}
                                                                {formatCurrency(tx.amount)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </article>

                            {/* FINANCIAL HEALTH SCORE + MONEY MOVEMENT */}
                            <div className="dash-side-stack">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <span className="dash-icon-title">
                                            <Activity size={16} />
                                            <h3>Financial Health Score</h3>
                                        </span>
                                        <small>Documented Indicators</small>
                                    </div>

                                    {summary.healthScore.status === 'insufficient_data' ? (
                                        <div className="dash-empty-box compact">
                                            Insufficient data to calculate score. Record income or
                                            expenses to generate your health score.
                                        </div>
                                    ) : (
                                        <div className="dash-health-wrap">
                                            <div className="dash-health-score">
                                                <strong>{summary.healthScore.score}</strong>
                                                <span>/ 100 • {summary.healthScore.label}</span>
                                            </div>
                                            <div className="dash-stat-list">
                                                <div>
                                                    <span>Savings Rate</span>
                                                    <strong>
                                                        {summary.healthScore.savingsRate}%
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span>Expense-to-Income Ratio</span>
                                                    <strong>
                                                        {summary.healthScore.expenseRatio}%
                                                    </strong>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <span className="dash-icon-title">
                                            <TrendingUp size={16} />
                                            <h3>Money Movement</h3>
                                        </span>
                                        <small>All Flows</small>
                                    </div>
                                    <div className="dash-stat-list">
                                        <div>
                                            <span>Income</span>
                                            <strong className="income">
                                                {formatCurrency(summary.moneyMovement.income)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Expenses</span>
                                            <strong className="expense">
                                                {formatCurrency(summary.moneyMovement.expenses)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Lending</span>
                                            <strong>
                                                {formatCurrency(summary.moneyMovement.lending)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Borrowing</span>
                                            <strong>
                                                {formatCurrency(summary.moneyMovement.borrowing)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Lending Repayments</span>
                                            <strong>
                                                {formatCurrency(
                                                    summary.moneyMovement.lendingRepayments
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Borrowing Repayments</span>
                                            <strong>
                                                {formatCurrency(
                                                    summary.moneyMovement.borrowingRepayments
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Savings Allocations</span>
                                            <strong className="teal">
                                                {formatCurrency(
                                                    summary.moneyMovement.savingsAllocations
                                                )}
                                            </strong>
                                        </div>
                                    </div>
                                </article>
                            </div>
                        </section>

                        {/* UPCOMING PAYMENTS + SMART INSIGHTS */}
                        <section className="dash-charts-grid">
                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <CalendarClock size={16} />
                                        <h3>Upcoming Payments &amp; Deadlines</h3>
                                    </span>
                                    <small>{summary.upcomingPayments.length} scheduled</small>
                                </div>

                                {summary.upcomingPayments.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No upcoming repayment deadlines, bills, or savings
                                        deadlines recorded.
                                    </div>
                                ) : (
                                    <div className="dash-stat-list">
                                        {summary.upcomingPayments.map((item) => (
                                            <div key={item.id}>
                                                <div className="dash-upcoming-info">
                                                    <strong>{item.title}</strong>
                                                    <small>
                                                        {item.kind} •{' '}
                                                        {formatShortDate(item.dueDate)}
                                                    </small>
                                                </div>
                                                <strong>{formatCurrency(item.amount)}</strong>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </article>

                            <article className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <Sparkles size={16} />
                                        <h3>Smart Insights</h3>
                                    </span>
                                    <small>Based on Records</small>
                                </div>

                                {summary.insights.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        Insufficient records to generate insights yet.
                                    </div>
                                ) : (
                                    <ul className="dash-insights-list">
                                        {summary.insights.map((ins) => (
                                            <li
                                                key={ins.id}
                                                className={`dash-insight-item ${ins.tone}`}
                                            >
                                                {ins.text}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </article>
                        </section>
                    </main>
                )}
            </div>
        </div>
    );
}
