import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    AlertTriangle,
    CalendarDays,
    CreditCard,
    Download,
    ExternalLink,
    FileText,
    Pencil,
    Plus,
    Printer,
    RefreshCw,
    ScanLine,
    Search,
    Sparkles,
    Trash2,
    Wallet,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import SpendlyCategories from '../components/spendly/SpendlyCategories';
import SpendlyForm, { type ExpenseSuccessInfo } from '../components/spendly/SpendlyForm';
import SpendlyScanPay from '../components/spendly/SpendlyScanPay';
import { fetchDashboardDataset } from '../services/dashboardService';
import {
    deleteExpense,
    fetchSpendlyData,
    getPaymentMethodLabel,
    getReceiptSignedUrl,
    PAYMENT_METHOD_OPTIONS,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
    type RecurringExpenseRecord,
    type SpendlyBorrowedLoanOption,
} from '../services/spendlyService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type AccountRecord,
    type DashboardDataset,
} from '../utils/financialCalculations';
import type { NavSection } from '../utils/navigation';
import {
    computeCategoryAnalytics,
    computePaymentMethodAnalytics,
    computeSpendlyInsights,
    computeSpendlySummary,
    computeSpendlyTrend,
    exportExpensesToCsv,
    type SpendlyTrendPeriod,
} from '../utils/spendlyAnalytics';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/scanpay.css';

export type SpendlyTab =
    | 'overview'
    | 'all'
    | 'add'
    | 'scanpay'
    | 'categories'
    | 'payment-methods'
    | 'analytics';

const SPENDLY_TABS: { id: SpendlyTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'all', label: 'All Expenses' },
    { id: 'add', label: 'Add Expense' },
    { id: 'scanpay', label: 'ScanPay – Receipt Scanner' },
    { id: 'categories', label: 'Categories' },
    { id: 'payment-methods', label: 'Payment Methods' },
    { id: 'analytics', label: 'Expense Analytics' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const PAGE_SIZE = 10;

interface SpendlyProps {
    initialTab?: SpendlyTab;
}

export default function Spendly({ initialTab }: SpendlyProps) {
    const navigate = useNavigate();
    const location = useLocation();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<SpendlyTab>(
        () =>
            initialTab ??
            (location.pathname === '/spendly/scanpay' ? 'scanpay' : 'overview')
    );
    const currentTab: SpendlyTab =
        location.pathname === '/spendly/scanpay'
            ? 'scanpay'
            : activeTab === 'scanpay'
              ? 'overview'
              : activeTab;
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [toast, setToast] = useState('');
    const [fallbackNotice, setFallbackNotice] = useState<ExpenseSuccessInfo | null>(null);

    const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
    const [categories, setCategories] = useState<ExpenseCategoryRecord[]>([]);
    const [recurring, setRecurring] = useState<RecurringExpenseRecord[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [borrowedLoans, setBorrowedLoans] = useState<SpendlyBorrowedLoanOption[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Budget from user metadata (existing MONETRA auth metadata)
    const [monthlyBudget, setMonthlyBudget] = useState<number>(0);
    const [editingBudget, setEditingBudget] = useState(false);
    const [budgetInput, setBudgetInput] = useState('');

    // Trend & Analytics controls
    const [trendPeriod, setTrendPeriod] = useState<SpendlyTrendPeriod>('7d');
    const [customStart, setCustomStart] = useState('');
    const [customEnd, setCustomEnd] = useState('');
    const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

    // All Expenses Filters & Pagination
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [methodFilter, setMethodFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [minAmount, setMinAmount] = useState('');
    const [maxAmount, setMaxAmount] = useState('');
    const [page, setPage] = useState(1);

    // Edit & Delete Expense
    const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
    const [deletingExpense, setDeletingExpense] = useState<ExpenseRecord | null>(null);

    const showToast = (msg: string) => {
        setToast(msg);
        window.setTimeout(() => {
            setToast((prev) => (prev === msg ? '' : prev));
        }, 3200);
    };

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
            const limit = Number(user.user_metadata?.monthly_expense_limit || 0);

            setUserId(user.id);
            setUserEmail(email);
            setUserName(metaName?.trim() || (email ? email.split('@')[0] : 'User'));
            setMonthlyBudget(Number.isFinite(limit) && limit > 0 ? limit : 0);

            const [spRes, dashRes] = await Promise.all([
                fetchSpendlyData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (spRes.error) {
                setError(spRes.error);
            } else {
                setExpenses(spRes.expenses);
                setCategories(spRes.categories);
                setRecurring(spRes.recurring);
                setAccounts(spRes.accounts);
                setBorrowedLoans(spRes.borrowedLoans);
                setTablesMissing(spRes.tablesMissing);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load Spendly data. Please try again.');
            }
        } finally {
            if (isActive()) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        let active = true;
        async function init() {
            await fetchAndApply(() => active);
        }
        void init();
        return () => {
            active = false;
        };
    }, [fetchAndApply]);

    const refreshAll = (msg?: string) => {
        if (msg) showToast(msg);
        void fetchAndApply(() => true);
    };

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

    const switchSpendlyTab = (tab: SpendlyTab) => {
        setActiveTab(tab);
        if (tab === 'scanpay' && location.pathname !== '/spendly/scanpay') {
            navigate('/spendly/scanpay');
        } else if (tab !== 'scanpay' && location.pathname === '/spendly/scanpay') {
            navigate('/spendly');
        }
    };

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'spendly') {
            if (location.pathname === '/spendly/scanpay') {
                switchSpendlyTab('overview');
            }
            return;
        }
        if (nav === 'calendar') {
            navigate('/calendar');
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
        if (nav === 'finsight') {
            navigate('/finsight');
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
        navigate('/dashboard', { state: { section: nav } });
    };

    const dashSummary = useMemo(() => computeFinancialSummary(dashDataset), [dashDataset]);
    const summary = useMemo(() => computeSpendlySummary(expenses), [expenses]);
    const categoryAnalytics = useMemo(
        () => computeCategoryAnalytics(expenses, categories),
        [expenses, categories]
    );
    const paymentAnalytics = useMemo(
        () => computePaymentMethodAnalytics(expenses),
        [expenses]
    );
    const trendBuckets = useMemo(
        () => computeSpendlyTrend(expenses, trendPeriod, customStart, customEnd),
        [expenses, trendPeriod, customStart, customEnd]
    );
    const insights = useMemo(
        () => computeSpendlyInsights(expenses, summary, categoryAnalytics),
        [expenses, summary, categoryAnalytics]
    );

    const donutSegments = useMemo(() => {
        if (summary.totalExpenses === 0) return [];
        const radius = 50;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;

        return categoryAnalytics.slice(0, 6).map((item) => {
            const ratio = item.amount / summary.totalExpenses;
            const dash = ratio * circumference;
            const seg = {
                ...item,
                dashArray: `${dash} ${circumference - dash}`,
                dashOffset: -offset,
            };
            offset += dash;
            return seg;
        });
    }, [categoryAnalytics, summary.totalExpenses]);

    // Filtered & Paginated Expenses
    const filteredExpenses = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const min = minAmount ? Number(minAmount) : null;
        const max = maxAmount ? Number(maxAmount) : null;

        return expenses.filter((exp) => {
            if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
            if (methodFilter !== 'all' && exp.payment_method !== methodFilter) return false;
            if (dateFrom && exp.transaction_date < dateFrom) return false;
            if (dateTo && exp.transaction_date > dateTo) return false;
            if (min !== null && Number(exp.amount) < min) return false;
            if (max !== null && Number(exp.amount) > max) return false;
            if (
                q &&
                !exp.title.toLowerCase().includes(q) &&
                !(exp.description || '').toLowerCase().includes(q) &&
                !exp.category.toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });
    }, [
        expenses,
        searchQuery,
        categoryFilter,
        methodFilter,
        dateFrom,
        dateTo,
        minAmount,
        maxAmount,
    ]);

    const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pagedExpenses = filteredExpenses.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE
    );

    const handleSaveBudget = async (e: FormEvent) => {
        e.preventDefault();
        const val = Number(budgetInput);
        if (!Number.isFinite(val) || val < 0) return;
        const { error: updErr } = await supabase.auth.updateUser({
            data: { monthly_expense_limit: val },
        });
        if (!updErr) {
            setMonthlyBudget(val);
            setEditingBudget(false);
            showToast('Monthly expense limit updated.');
        }
    };

    const handleConfirmDelete = async () => {
        if (!deletingExpense) return;
        const { error: delErr } = await deleteExpense(userId, deletingExpense);
        setDeletingExpense(null);
        if (delErr) {
            setError(delErr);
            return;
        }
        refreshAll('Expense deleted and account balance restored.');
    };

    const handleViewReceipt = async (path: string) => {
        const url = await getReceiptSignedUrl(path);
        if (url) {
            window.open(url, '_blank', 'noopener,noreferrer');
        } else {
            showToast('Unable to open receipt link.');
        }
    };

    const budgetPct =
        monthlyBudget > 0
            ? Math.min(100, Math.round((summary.thisMonthExpenses / monthlyBudget) * 100))
            : 0;
    const budgetRemaining = monthlyBudget - summary.thisMonthExpenses;

    const momDiff = summary.thisMonthExpenses - summary.previousMonthExpenses;
    const momPct =
        summary.previousMonthExpenses > 0
            ? Math.round((momDiff / summary.previousMonthExpenses) * 100)
            : 0;

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="spendly"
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
                    pendingLending={dashSummary.totalPendingLending}
                    upcomingPayments={dashSummary.upcomingPayments}
                    onToggleSidebar={handleToggleSidebar}
                    onLogout={handleLogout}
                    onOpenSettings={() => handleSelectNav('settings')}
                />

                <main className="dash-content sp-content">
                    {/* PAGE HEADER & INTERNAL NAVIGATION */}
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">Spendly — Expense Management</h2>
                            <p className="sp-page-sub">
                                Track daily spending, categories, payment methods, and recurring
                                schedules.
                            </p>
                        </div>

                        <div className="sp-quick-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => {
                                    setEditingExpense(null);
                                    switchSpendlyTab('add');
                                }}
                            >
                                <Plus size={15} />
                                <span>Add Expense</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => switchSpendlyTab('scanpay')}
                            >
                                <ScanLine size={15} />
                                <span>ScanPay</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => switchSpendlyTab('categories')}
                            >
                                <Plus size={15} />
                                <span>Add Category</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => exportExpensesToCsv(filteredExpenses)}
                                disabled={filteredExpenses.length === 0}
                            >
                                <Download size={15} />
                                <span>Export Expenses</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => navigate('/calendar')}
                            >
                                <CalendarDays size={15} />
                                <span>Open Financial Calendar</span>
                            </button>
                        </div>
                    </section>

                    <nav className="sp-tabs" aria-label="Spendly Sections">
                        {SPENDLY_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                className={`sp-tab ${currentTab === tab.id ? 'active' : ''}`}
                                onClick={() => switchSpendlyTab(tab.id)}
                                style={
                                    tab.id === 'scanpay'
                                        ? { display: 'inline-flex', alignItems: 'center', gap: 6 }
                                        : undefined
                                }
                            >
                                {tab.id === 'scanpay' && <ScanLine size={14} />}
                                <span>{tab.label}</span>
                            </button>
                        ))}
                    </nav>

                    {toast && (
                        <div className="sp-toast" role="status">
                            {toast}
                        </div>
                    )}

                    {fallbackNotice && fallbackNotice.savingsUsed && (
                        <div className="sp-fallback-banner" role="status">
                            <div className="sp-fallback-banner-body">
                                <Sparkles size={17} />
                                <div>
                                    <strong>Automatic Savings Fallback Applied</strong>
                                    <p>
                                        Available to Spend covered{' '}
                                        {formatCurrency(fallbackNotice.availableDeducted)} and{' '}
                                        {formatCurrency(fallbackNotice.savingsDeducted)} was
                                        automatically deducted from Savings (Remaining Available:{' '}
                                        {formatCurrency(fallbackNotice.remainingAvailable)},
                                        Remaining Savings:{' '}
                                        {formatCurrency(fallbackNotice.remainingSavings)}).
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="sp-fallback-dismiss"
                                aria-label="Dismiss savings notification"
                                onClick={() => setFallbackNotice(null)}
                            >
                                <X size={15} />
                            </button>
                        </div>
                    )}

                    {error && (
                        <div className="dash-error-banner" role="alert">
                            <div className="dash-error-text">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => refreshAll()}
                            >
                                <RefreshCw size={14} />
                                <span>Retry</span>
                            </button>
                        </div>
                    )}

                    {tablesMissing && (
                        <div className="cal-setup-banner">
                            <AlertCircle size={16} />
                            <span>
                                Spendly database tables are not yet created in Supabase. Run{' '}
                                <code>supabase/migrations/20261130_create_spendly_tables.sql</code>{' '}
                                in Supabase SQL Editor to enable saving expenses, categories, and
                                recurring schedules.
                            </span>
                        </div>
                    )}

                    {/* TAB 1: OVERVIEW */}
                    {currentTab === 'overview' && (
                        <>
                            {/* 6 SUMMARY CARDS */}
                            <section className="sp-kpi-grid" aria-label="Expense Summary">
                                <article className="sp-kpi-card navy">
                                    <span>Total Expenses</span>
                                    <strong>{formatCurrency(summary.totalExpenses)}</strong>
                                    <small>{expenses.length} recorded entries</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Today&apos;s Expenses</span>
                                    <strong className="expense">
                                        {formatCurrency(summary.todaysExpenses)}
                                    </strong>
                                    <small>Current day</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>This Week</span>
                                    <strong>{formatCurrency(summary.thisWeekExpenses)}</strong>
                                    <small>Week to date</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>This Month</span>
                                    <strong>{formatCurrency(summary.thisMonthExpenses)}</strong>
                                    <small>
                                        {summary.previousMonthExpenses > 0
                                            ? `${momDiff >= 0 ? '+' : ''}${momPct}% vs last month`
                                            : 'Current month'}
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Average Daily</span>
                                    <strong>{formatCurrency(summary.averageDailySpending)}</strong>
                                    <small>This month average</small>
                                </article>
                                <article className="sp-kpi-card teal-tint">
                                    <span>Highest Category</span>
                                    <strong className="sp-kpi-text">
                                        {summary.highestSpendingCategory}
                                    </strong>
                                    <small>Top spending area</small>
                                </article>
                            </section>

                            {/* BUDGET INTEGRATION */}
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Monthly Expense Budget</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => {
                                            setBudgetInput(
                                                monthlyBudget > 0 ? String(monthlyBudget) : ''
                                            );
                                            setEditingBudget((prev) => !prev);
                                        }}
                                    >
                                        {editingBudget ? 'Cancel' : 'Set Limit'}
                                    </button>
                                </div>

                                {editingBudget ? (
                                    <form onSubmit={handleSaveBudget} className="sp-inline-form">
                                        <input
                                            type="number"
                                            min="0"
                                            step="100"
                                            placeholder="Monthly expense limit (₹)"
                                            value={budgetInput}
                                            onChange={(e) => setBudgetInput(e.target.value)}
                                        />
                                        <button type="submit" className="dash-btn-primary">
                                            Save Limit
                                        </button>
                                    </form>
                                ) : monthlyBudget === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No monthly expense limit configured yet. Click &quot;Set
                                        Limit&quot; to track your budget.
                                    </div>
                                ) : (
                                    <div className="sp-budget-box">
                                        <div className="sp-budget-stats">
                                            <div>
                                                <span>Monthly Limit</span>
                                                <strong>{formatCurrency(monthlyBudget)}</strong>
                                            </div>
                                            <div>
                                                <span>Total Spent</span>
                                                <strong className="expense">
                                                    {formatCurrency(summary.thisMonthExpenses)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Remaining</span>
                                                <strong
                                                    className={
                                                        budgetRemaining >= 0 ? 'income' : 'expense'
                                                    }
                                                >
                                                    {formatCurrency(budgetRemaining)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Used</span>
                                                <strong>{budgetPct}%</strong>
                                            </div>
                                        </div>

                                        <div className="dash-progress-track">
                                            <div
                                                className={`dash-progress-fill ${
                                                    summary.thisMonthExpenses > monthlyBudget
                                                        ? 'expense'
                                                        : budgetPct >= 80
                                                          ? 'warn-bar'
                                                          : 'teal'
                                                }`}
                                                style={{ width: `${budgetPct}%` }}
                                            />
                                        </div>

                                        {summary.thisMonthExpenses > monthlyBudget ? (
                                            <div className="sp-budget-warn exceeded">
                                                <AlertTriangle size={15} />
                                                <span>
                                                    Monthly budget exceeded by{' '}
                                                    {formatCurrency(
                                                        summary.thisMonthExpenses - monthlyBudget
                                                    )}
                                                    .
                                                </span>
                                            </div>
                                        ) : budgetPct >= 80 ? (
                                            <div className="sp-budget-warn approaching">
                                                <AlertTriangle size={15} />
                                                <span>
                                                    Approaching monthly limit ({budgetPct}% used).
                                                </span>
                                            </div>
                                        ) : null}
                                    </div>
                                )}
                            </section>

                            {/* SPENDING TREND + CATEGORY DONUT */}
                            <section className="dash-charts-grid">
                                <article className="dash-card">
                                    <div className="dash-card-head dash-card-head-wrap">
                                        <h3>Spending Trend</h3>
                                        <div className="dash-period-tabs" role="tablist">
                                            {(
                                                [
                                                    { id: '7d', label: '7D' },
                                                    { id: '30d', label: '30D' },
                                                    { id: '6m', label: '6M' },
                                                    { id: '12m', label: '12M' },
                                                    { id: 'custom', label: 'Custom' },
                                                ] as { id: SpendlyTrendPeriod; label: string }[]
                                            ).map((p) => (
                                                <button
                                                    key={p.id}
                                                    type="button"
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

                                    {trendPeriod === 'custom' && (
                                        <div className="sp-custom-range">
                                            <label className="sp-date-filter">
                                                <span>From Date</span>
                                                <input
                                                    type="date"
                                                    value={customStart}
                                                    onChange={(e) => setCustomStart(e.target.value)}
                                                    aria-label="Custom trend start date"
                                                />
                                            </label>
                                            <label className="sp-date-filter">
                                                <span>To Date</span>
                                                <input
                                                    type="date"
                                                    value={customEnd}
                                                    onChange={(e) => setCustomEnd(e.target.value)}
                                                    aria-label="Custom trend end date"
                                                />
                                            </label>
                                        </div>
                                    )}

                                    {loading ? (
                                        <div className="dash-skel" style={{ height: '180px' }} />
                                    ) : trendBuckets.every((b) => b.amount === 0) ? (
                                        <div
                                            className="dash-empty-box"
                                            style={{ height: '180px' }}
                                        >
                                            No expense data for this period.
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
                                                            <span>
                                                                {formatCurrency(bar.amount)}
                                                            </span>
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
                                        <h3>Category Analytics</h3>
                                        <small>Click a category to filter</small>
                                    </div>

                                    {donutSegments.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No category expenses recorded yet.
                                        </div>
                                    ) : (
                                        <div className="dash-donut-wrap">
                                            <div className="dash-donut-svg-box">
                                                <svg
                                                    viewBox="0 0 140 140"
                                                    className="dash-donut-svg"
                                                >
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
                                                            style={{ cursor: 'pointer' }}
                                                            onClick={() => {
                                                                setCategoryFilter(seg.category);
                                                                setPage(1);
                                                                switchSpendlyTab('all');
                                                            }}
                                                        />
                                                    ))}
                                                </svg>
                                                <div className="dash-donut-center">
                                                    <small>Total</small>
                                                    <strong>
                                                        {formatCurrency(summary.totalExpenses)}
                                                    </strong>
                                                </div>
                                            </div>

                                            <ul className="dash-legend">
                                                {donutSegments.map((seg) => (
                                                    <li key={seg.category}>
                                                        <button
                                                            type="button"
                                                            className="dash-legend-btn"
                                                            onClick={() => {
                                                                setCategoryFilter(seg.category);
                                                                setPage(1);
                                                                switchSpendlyTab('all');
                                                            }}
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
                            </section>

                            {/* SMART INSIGHTS */}
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <Sparkles size={16} />
                                        <h3>Smart Expense Insights</h3>
                                    </span>
                                    <small>Calculated from real records</small>
                                </div>
                                {insights.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        Insufficient expense records to generate insights yet.
                                    </div>
                                ) : (
                                    <ul className="dash-insights-list">
                                        {insights.map((ins) => (
                                            <li
                                                key={ins.id}
                                                className={`dash-insight-item ${ins.tone}`}
                                            >
                                                {ins.text}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        </>
                    )}

                    {/* TAB 2: ALL EXPENSES */}
                    {currentTab === 'all' && (
                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h3>All Expenses ({filteredExpenses.length})</h3>
                                <button
                                    type="button"
                                    className="dash-btn-outline sp-sm-btn"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setCategoryFilter('all');
                                        setMethodFilter('all');
                                        setDateFrom('');
                                        setDateTo('');
                                        setMinAmount('');
                                        setMaxAmount('');
                                        setPage(1);
                                    }}
                                >
                                    Clear Filters
                                </button>
                            </div>

                            <div className="sp-filters-grid">
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search title, category, notes..."
                                        value={searchQuery}
                                        onChange={(e) => {
                                            setSearchQuery(e.target.value);
                                            setPage(1);
                                        }}
                                    />
                                </div>

                                <select
                                    className="cal-filter-select"
                                    value={categoryFilter}
                                    onChange={(e) => {
                                        setCategoryFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Categories</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.name}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    className="cal-filter-select"
                                    value={methodFilter}
                                    onChange={(e) => {
                                        setMethodFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Payment Methods</option>
                                    {PAYMENT_METHOD_OPTIONS.map((m) => (
                                        <option key={m.id} value={m.id}>
                                            {m.label}
                                        </option>
                                    ))}
                                </select>

                                <label className="sp-date-filter">
                                    <span>From Date</span>
                                    <input
                                        type="date"
                                        value={dateFrom}
                                        onChange={(e) => {
                                            setDateFrom(e.target.value);
                                            setPage(1);
                                        }}
                                        aria-label="From date"
                                    />
                                </label>
                                <label className="sp-date-filter">
                                    <span>To Date</span>
                                    <input
                                        type="date"
                                        value={dateTo}
                                        onChange={(e) => {
                                            setDateTo(e.target.value);
                                            setPage(1);
                                        }}
                                        aria-label="To date"
                                    />
                                </label>
                                <input
                                    type="number"
                                    className="cal-filter-select"
                                    placeholder="Min ₹"
                                    value={minAmount}
                                    onChange={(e) => {
                                        setMinAmount(e.target.value);
                                        setPage(1);
                                    }}
                                />
                                <input
                                    type="number"
                                    className="cal-filter-select"
                                    placeholder="Max ₹"
                                    value={maxAmount}
                                    onChange={(e) => {
                                        setMaxAmount(e.target.value);
                                        setPage(1);
                                    }}
                                />
                            </div>

                            {loading ? (
                                <div className="dash-skel" style={{ height: '200px' }} />
                            ) : pagedExpenses.length === 0 ? (
                                <div className="dash-empty-box">
                                    No matching expenses found.
                                </div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Title</th>
                                                    <th>Category</th>
                                                    <th>Date</th>
                                                    <th>Payment Method</th>
                                                    <th>Description</th>
                                                    <th className="align-right">Amount</th>
                                                    <th className="align-right">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedExpenses.map((exp) => (
                                                    <tr key={exp.id}>
                                                        <td className="tx-name">
                                                            <div>{exp.title}</div>
                                                            {exp.funding_source === 'borrowed' && (
                                                                <span className="sp-fallback-pill">
                                                                    Borrowed Funds
                                                                </span>
                                                            )}
                                                            {Number(exp.savings_deducted ?? 0) >
                                                                0 && (
                                                                <span className="sp-fallback-pill">
                                                                    Avail:{' '}
                                                                    {formatCurrency(
                                                                        Number(
                                                                            exp.available_deducted ??
                                                                                0
                                                                        )
                                                                    )}{' '}
                                                                    • Savings:{' '}
                                                                    {formatCurrency(
                                                                        Number(exp.savings_deducted)
                                                                    )}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td>{exp.category}</td>
                                                        <td>
                                                            {formatShortDate(exp.transaction_date)}
                                                        </td>
                                                        <td>
                                                            {getPaymentMethodLabel(
                                                                exp.payment_method
                                                            )}
                                                        </td>
                                                        <td className="sp-desc-cell">
                                                            {exp.description || '—'}
                                                        </td>
                                                        <td className="align-right tx-amt expense">
                                                            −{formatCurrency(Number(exp.amount))}
                                                        </td>
                                                        <td className="align-right">
                                                            <div className="cal-row-actions">
                                                                {exp.receipt_path && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleViewReceipt(
                                                                                exp.receipt_path!
                                                                            )
                                                                        }
                                                                        title="View receipt"
                                                                    >
                                                                        <ExternalLink size={13} />
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingExpense(exp);
                                                                        switchSpendlyTab('add');
                                                                    }}
                                                                    title="Edit expense"
                                                                >
                                                                    <Pencil size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setDeletingExpense(exp)
                                                                    }
                                                                    title="Delete expense"
                                                                >
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <div className="sp-pagination">
                                        <small>
                                            Page {currentPage} of {totalPages}
                                        </small>
                                        <div className="sp-page-btns">
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-xs-btn"
                                                disabled={currentPage <= 1}
                                                onClick={() => setPage((p) => p - 1)}
                                            >
                                                Previous
                                            </button>
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-xs-btn"
                                                disabled={currentPage >= totalPages}
                                                onClick={() => setPage((p) => p + 1)}
                                            >
                                                Next
                                            </button>
                                        </div>
                                    </div>
                                </>
                            )}
                        </section>
                    )}

                    {/* TAB 3: ADD / EDIT EXPENSE */}
                    {currentTab === 'add' && (
                        <SpendlyForm
                            key={editingExpense?.id ?? 'new-expense'}
                            userId={userId}
                            categories={categories}
                            accounts={accounts}
                            borrowedLoans={borrowedLoans}
                            availableToSpend={dashSummary.availableToSpend}
                            reservedSavings={dashSummary.reservedSavings}
                            editingExpense={editingExpense}
                            tablesMissing={tablesMissing}
                            onSuccess={(msg, info) => {
                                setEditingExpense(null);
                                if (info?.savingsUsed) {
                                    setFallbackNotice(info);
                                } else {
                                    setFallbackNotice(null);
                                }
                                refreshAll(msg);
                                switchSpendlyTab('all');
                            }}
                            onCancelEdit={() => {
                                setEditingExpense(null);
                                switchSpendlyTab('all');
                            }}
                        />
                    )}

                    {/* TAB 3B: SCANPAY – RECEIPT SCANNER */}
                    {currentTab === 'scanpay' && (
                        <SpendlyScanPay
                            userId={userId}
                            expenses={expenses}
                            categories={categories}
                            accounts={accounts}
                            borrowedLoans={borrowedLoans}
                            availableToSpend={dashSummary.availableToSpend}
                            reservedSavings={dashSummary.reservedSavings}
                            tablesMissing={tablesMissing}
                            onExpenseSaved={(msg, info) => {
                                if (info?.savingsUsed) {
                                    setFallbackNotice(info);
                                } else {
                                    setFallbackNotice(null);
                                }
                                refreshAll(msg);
                            }}
                            onOpenAllExpenses={(searchMerchant) => {
                                if (searchMerchant) {
                                    setSearchQuery(searchMerchant);
                                    setPage(1);
                                }
                                switchSpendlyTab('all');
                            }}
                        />
                    )}

                    {/* TAB 4: CATEGORIES & RECURRING */}
                    {currentTab === 'categories' && (
                        <SpendlyCategories
                            userId={userId}
                            categories={categories}
                            expenses={expenses}
                            recurring={recurring}
                            tablesMissing={tablesMissing}
                            onRefresh={refreshAll}
                        />
                    )}

                    {/* TAB 5: PAYMENT METHODS */}
                    {currentTab === 'payment-methods' && (
                        <div className="sp-two-col">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <CreditCard size={16} />
                                        <h3>Spending by Payment Method</h3>
                                    </span>
                                    <small>{formatCurrency(summary.totalExpenses)}</small>
                                </div>
                                {paymentAnalytics.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No expenses recorded yet.
                                    </div>
                                ) : (
                                    <div className="dash-goals-list">
                                        {paymentAnalytics.map((pm) => (
                                            <div key={pm.method} className="dash-goal-item">
                                                <div className="dash-compare-label">
                                                    <span>
                                                        {pm.label} ({pm.count})
                                                    </span>
                                                    <strong>
                                                        {formatCurrency(pm.amount)} ({pm.percentage}
                                                        %)
                                                    </strong>
                                                </div>
                                                <div className="dash-progress-track">
                                                    <div
                                                        className="dash-progress-fill teal"
                                                        style={{ width: `${pm.percentage}%` }}
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <Wallet size={16} />
                                        <h3>Linked Account Balances</h3>
                                    </span>
                                    <small>MONETRA Accounts</small>
                                </div>
                                <div className="dash-stat-list">
                                    <div>
                                        <span>Cash Balance</span>
                                        <strong>
                                            {formatCurrency(
                                                Number(
                                                    accounts.find((a) => a.account_type === 'cash')
                                                        ?.balance ?? 0
                                                )
                                            )}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Bank Balance</span>
                                        <strong>
                                            {formatCurrency(
                                                Number(
                                                    accounts.find((a) => a.account_type === 'bank')
                                                        ?.balance ?? 0
                                                )
                                            )}
                                        </strong>
                                    </div>
                                </div>
                            </section>
                        </div>
                    )}

                    {/* TAB 6: EXPENSE ANALYTICS & REPORTS */}
                    {currentTab === 'analytics' && (
                        <div className="sp-analytics-stack">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <FileText size={16} />
                                        <h3>Expense Reports</h3>
                                    </span>
                                    <div className="sp-report-actions">
                                        <button
                                            type="button"
                                            className="dash-btn-outline sp-sm-btn"
                                            onClick={() => exportExpensesToCsv(filteredExpenses)}
                                            disabled={filteredExpenses.length === 0}
                                        >
                                            <Download size={14} />
                                            <span>Export CSV</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="dash-btn-primary sp-sm-btn"
                                            onClick={() => window.print()}
                                        >
                                            <Printer size={14} />
                                            <span>Print / Save PDF</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="sp-report-grid">
                                    <div className="sp-report-item">
                                        <span>Daily Report (Today)</span>
                                        <strong>{formatCurrency(summary.todaysExpenses)}</strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Weekly Report</span>
                                        <strong>{formatCurrency(summary.thisWeekExpenses)}</strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Monthly Report</span>
                                        <strong>{formatCurrency(summary.thisMonthExpenses)}</strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Yearly / Total Report</span>
                                        <strong>{formatCurrency(summary.totalExpenses)}</strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Previous Month</span>
                                        <strong>
                                            {formatCurrency(summary.previousMonthExpenses)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Average Daily Spending</span>
                                        <strong>
                                            {formatCurrency(summary.averageDailySpending)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Highest Single Expense</span>
                                        <strong>
                                            {summary.highestExpense
                                                ? `${summary.highestExpense.title} (${formatCurrency(
                                                      Number(summary.highestExpense.amount)
                                                  )})`
                                                : 'None'}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Top Category</span>
                                        <strong>{summary.highestSpendingCategory}</strong>
                                    </div>
                                </div>
                            </section>
                        </div>
                    )}
                </main>
            </div>

            {/* DELETE CONFIRMATION MODAL */}
            {deletingExpense && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Confirm Delete Expense</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingExpense(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <p className="sp-modal-text">
                            Are you sure you want to delete <b>{deletingExpense.title}</b> (
                            {formatCurrency(Number(deletingExpense.amount))})? Any linked account
                            deduction will be restored.
                        </p>
                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setDeletingExpense(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleConfirmDelete}
                            >
                                Delete Expense
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
