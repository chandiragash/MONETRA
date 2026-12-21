import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    Download,
    ExternalLink,
    Eye,
    Printer,
    RefreshCw,
    Search,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import ReportsPeriodViews from '../components/reports/ReportsPeriodViews';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import { deriveLendingStatus, getStatusLabel } from '../services/lendlyService';
import {
    buildUnifiedTransactions,
    fetchReportsRawData,
    type ReportsRawData,
    type SourceModule,
    type UnifiedReportTransaction,
    type UnifiedTxType,
} from '../services/reportsService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type DashboardDataset,
} from '../utils/financialCalculations';
import type { NavSection } from '../utils/navigation';
import {
    computeCashflowTrend,
    computeReportsOverview,
    exportUnifiedToCsv,
    type CashflowGranularity,
} from '../utils/reportsAnalytics';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/reports.css';

type ReportsTab =
    | 'overview'
    | 'all'
    | 'income'
    | 'expense'
    | 'lending-borrowing'
    | 'savings'
    | 'monthly'
    | 'yearly'
    | 'custom';

const REPORTS_TABS: { id: ReportsTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'all', label: 'All Transactions' },
    { id: 'income', label: 'Income History' },
    { id: 'expense', label: 'Expense History' },
    { id: 'lending-borrowing', label: 'Lending & Borrowing' },
    { id: 'savings', label: 'Savings History' },
    { id: 'monthly', label: 'Monthly Reports' },
    { id: 'yearly', label: 'Yearly Reports' },
    { id: 'custom', label: 'Custom Reports' },
];

const EMPTY_RAW: ReportsRawData = {
    transactions: [],
    lendingRecords: [],
    lendingRepayments: [],
    savingsTransactions: [],
    custodyPeople: [],
    custodyLoans: [],
    custodyTransactions: [],
};

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const PAGE_SIZE = 12;

export default function Reports() {
    const navigate = useNavigate();

    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<ReportsTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [rawData, setRawData] = useState<ReportsRawData>(EMPTY_RAW);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Overview trend granularity
    const [granularity, setGranularity] = useState<CashflowGranularity>('monthly');

    // All Transactions filters & pagination
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<UnifiedTxType | 'all'>('all');
    const [moduleFilter, setModuleFilter] = useState<SourceModule | 'all'>('all');
    const [catFilter, setCatFilter] = useState('all');
    const [accountFilter, setAccountFilter] = useState('all');
    const [methodFilter, setMethodFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [minAmt, setMinAmt] = useState('');
    const [maxAmt, setMaxAmt] = useState('');
    const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');
    const [page, setPage] = useState(1);

    const [viewingRow, setViewingRow] = useState<UnifiedReportTransaction | null>(null);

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

            const [repRes, dashRes] = await Promise.all([
                fetchReportsRawData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (repRes.error) {
                setError(repRes.error);
            } else {
                setRawData(repRes.data);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load reports data. Please try again.');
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

    const handleRetry = () => {
        setLoading(true);
        setError(null);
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

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'reports') return;
        if (nav === 'calendar') navigate('/calendar');
        else if (nav === 'spendly') navigate('/spendly');
        else if (nav === 'lendly') navigate('/lendly');
        else if (nav === 'inflow') navigate('/inflow');
        else if (nav === 'saveora') navigate('/saveora');
        else if (nav === 'custody') navigate('/custody');
        else if (nav === 'convert') navigate('/convert');
        else if (nav === 'finsight') navigate('/finsight');
        else if (nav === 'settings') navigate('/settings');
        else navigate('/dashboard', { state: { section: nav } });
    };

    const dashSummary = useMemo(() => computeFinancialSummary(dashDataset), [dashDataset]);
    const unified = useMemo(() => buildUnifiedTransactions(rawData), [rawData]);
    const overview = useMemo(
        () => computeReportsOverview(unified, rawData.lendingRecords),
        [unified, rawData.lendingRecords]
    );
    const cashflowTrend = useMemo(
        () => computeCashflowTrend(unified, granularity),
        [unified, granularity]
    );

    const donutSegments = useMemo(() => {
        if (overview.totalExpenses === 0) return [];
        const radius = 50;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;
        return overview.expenseByCategory.slice(0, 6).map((item) => {
            const ratio = item.amount / overview.totalExpenses;
            const dash = ratio * circumference;
            const seg = {
                ...item,
                dashArray: `${dash} ${circumference - dash}`,
                dashOffset: -offset,
            };
            offset += dash;
            return seg;
        });
    }, [overview.expenseByCategory, overview.totalExpenses]);

    const allCategories = useMemo(
        () => Array.from(new Set(unified.map((u) => u.category))).sort(),
        [unified]
    );
    const allAccounts = useMemo(
        () => Array.from(new Set(unified.map((u) => u.account))).sort(),
        [unified]
    );
    const allMethods = useMemo(
        () => Array.from(new Set(unified.map((u) => u.paymentMethod))).sort(),
        [unified]
    );

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        const min = minAmt ? Number(minAmt) : null;
        const max = maxAmt ? Number(maxAmt) : null;

        const base = unified.filter((r) => {
            if (activeTab === 'income' && r.transactionType !== 'Income') return false;
            if (activeTab === 'expense' && r.transactionType !== 'Expense') return false;
            if (
                activeTab === 'savings' &&
                r.transactionType !== 'Savings Contribution' &&
                r.transactionType !== 'Savings Withdrawal'
            ) {
                return false;
            }
            if (activeTab === 'all') {
                if (typeFilter !== 'all' && r.transactionType !== typeFilter) return false;
                if (moduleFilter !== 'all' && r.sourceModule !== moduleFilter) return false;
                if (statusFilter !== 'all' && r.status !== statusFilter) return false;
            }
            if (catFilter !== 'all' && r.category !== catFilter) return false;
            if (accountFilter !== 'all' && r.account !== accountFilter) return false;
            if (methodFilter !== 'all' && r.paymentMethod !== methodFilter) return false;
            if (dateFrom && r.date < dateFrom) return false;
            if (dateTo && r.date > dateTo) return false;
            if (min !== null && r.amount < min) return false;
            if (max !== null && r.amount > max) return false;
            if (
                q &&
                !r.title.toLowerCase().includes(q) &&
                !r.category.toLowerCase().includes(q) &&
                !(r.description || '').toLowerCase().includes(q) &&
                !(r.personName || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });

        base.sort((a, b) => {
            if (sortBy === 'oldest') return a.date.localeCompare(b.date);
            if (sortBy === 'highest') return b.amount - a.amount;
            if (sortBy === 'lowest') return a.amount - b.amount;
            return b.date.localeCompare(a.date);
        });

        return base;
    }, [
        unified,
        activeTab,
        search,
        typeFilter,
        moduleFilter,
        catFilter,
        accountFilter,
        methodFilter,
        statusFilter,
        dateFrom,
        dateTo,
        minAmt,
        maxAmt,
        sortBy,
    ]);

    const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pagedRows = filteredRows.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE
    );

    const borrowingRows = useMemo(
        () =>
            rawData.transactions.filter(
                (t) => t.type === 'borrowing' || t.type === 'borrowing_repayment'
            ),
        [rawData.transactions]
    );

    const isLedgerTab =
        activeTab === 'all' ||
        activeTab === 'income' ||
        activeTab === 'expense' ||
        activeTab === 'savings';

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="reports"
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

                {/* PRINT-ONLY MONETRA REPORT HEADER */}
                <div className="rp-print-header">
                    <div>
                        <strong>MONETRA — FINANCIAL REPORT</strong>
                        <p>
                            Generated: {new Date().toLocaleDateString('en-IN')} • Account:{' '}
                            {userEmail}
                        </p>
                    </div>
                    <span>
                        Range: {dateFrom || 'All Time'} to {dateTo || 'Present'}
                    </span>
                </div>

                <main className="dash-content rp-content">
                    <section className="sp-header-row rp-no-print">
                        <div>
                            <h2 className="sp-page-title">History &amp; Reports</h2>
                            <p className="sp-page-sub">
                                Unified transaction ledger, monthly/yearly reports, and custom
                                financial exports.
                            </p>
                        </div>

                        <div className="sp-quick-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() =>
                                    exportUnifiedToCsv(filteredRows, 'monetra-transactions')
                                }
                                disabled={filteredRows.length === 0}
                            >
                                <Download size={15} />
                                <span>Export CSV</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => window.print()}
                            >
                                <Printer size={15} />
                                <span>Print / Export PDF</span>
                            </button>
                        </div>
                    </section>

                    <nav className="sp-tabs rp-no-print" aria-label="Reports Sections">
                        {REPORTS_TABS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                className={`sp-tab ${activeTab === t.id ? 'active' : ''}`}
                                onClick={() => {
                                    setActiveTab(t.id);
                                    setPage(1);
                                }}
                            >
                                {t.label}
                            </button>
                        ))}
                    </nav>

                    {error && (
                        <div className="dash-error-banner" role="alert">
                            <div className="dash-error-text">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={handleRetry}
                            >
                                <RefreshCw size={14} />
                                <span>Retry</span>
                            </button>
                        </div>
                    )}

                    {/* TAB 1: OVERVIEW */}
                    {activeTab === 'overview' && (
                        <>
                            <section className="sp-kpi-grid" aria-label="Reports Overview">
                                <article className="sp-kpi-card navy">
                                    <span>Total Income</span>
                                    <strong className="in-green-light">
                                        {formatCurrency(overview.totalIncome)}
                                    </strong>
                                    <small>Earned income only</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Total Expenses</span>
                                    <strong className="expense">
                                        {formatCurrency(overview.totalExpenses)}
                                    </strong>
                                    <small>Spendly recorded</small>
                                </article>
                                <article className="sp-kpi-card teal-tint">
                                    <span>Net Cash Flow</span>
                                    <strong
                                        className={
                                            overview.netCashFlow >= 0 ? 'income' : 'expense'
                                        }
                                    >
                                        {overview.netCashFlow >= 0 ? '+' : '−'}
                                        {formatCurrency(Math.abs(overview.netCashFlow))}
                                    </strong>
                                    <small>Income − Expenses</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Total Savings</span>
                                    <strong className="teal">
                                        {formatCurrency(overview.totalSavings)}
                                    </strong>
                                    <small>Net Saveora reserve</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Money Lent</span>
                                    <strong>{formatCurrency(overview.moneyLent)}</strong>
                                    <small>
                                        Pending: {formatCurrency(overview.outstandingLending)}
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Money Borrowed</span>
                                    <strong className="warn">
                                        {formatCurrency(overview.moneyBorrowed)}
                                    </strong>
                                    <small>
                                        Pending: {formatCurrency(overview.outstandingBorrowing)}
                                    </small>
                                </article>
                            </section>

                            <section className="dash-charts-grid">
                                {/* A & B: Financial Overview + Income vs Expenses */}
                                <article className="dash-card">
                                    <div className="dash-card-head dash-card-head-wrap">
                                        <h3>Income vs Expenses Trend</h3>
                                        <div className="dash-period-tabs">
                                            {(
                                                [
                                                    'daily',
                                                    'weekly',
                                                    'monthly',
                                                    'yearly',
                                                ] as CashflowGranularity[]
                                            ).map((g) => (
                                                <button
                                                    key={g}
                                                    type="button"
                                                    className={`dash-period-tab ${
                                                        granularity === g ? 'active' : ''
                                                    }`}
                                                    onClick={() => setGranularity(g)}
                                                >
                                                    {g.charAt(0).toUpperCase() + g.slice(1)}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {loading ? (
                                        <div className="dash-skel" style={{ height: '180px' }} />
                                    ) : cashflowTrend.every(
                                          (b) => b.income === 0 && b.expense === 0
                                      ) ? (
                                        <div
                                            className="dash-empty-box"
                                            style={{ height: '180px' }}
                                        >
                                            No income or expense records for this period.
                                        </div>
                                    ) : (
                                        <div className="rp-dual-chart">
                                            {cashflowTrend.map((b) => (
                                                <div key={b.label} className="rp-dual-col">
                                                    <div className="rp-dual-bars">
                                                        <div
                                                            className="rp-bar inc"
                                                            style={{ height: `${b.incPct}%` }}
                                                            title={`Income: ${formatCurrency(b.income)}`}
                                                        />
                                                        <div
                                                            className="rp-bar exp"
                                                            style={{ height: `${b.expPct}%` }}
                                                            title={`Expense: ${formatCurrency(b.expense)}`}
                                                        />
                                                    </div>
                                                    <small>{b.label}</small>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </article>

                                {/* C: Spending Breakdown Donut */}
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Spending Breakdown</h3>
                                        <small>{formatCurrency(overview.totalExpenses)}</small>
                                    </div>
                                    {donutSegments.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No expense categories recorded yet.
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
                                                        />
                                                    ))}
                                                </svg>
                                                <div className="dash-donut-center">
                                                    <small>Expenses</small>
                                                    <strong>
                                                        {formatCurrency(overview.totalExpenses)}
                                                    </strong>
                                                </div>
                                            </div>
                                            <ul className="dash-legend">
                                                {donutSegments.map((seg) => (
                                                    <li key={seg.category}>
                                                        <span className="dash-legend-btn">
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
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </article>
                            </section>

                            {/* D & E: Recent Transactions + Financial Summary */}
                            <section className="dash-lower-grid">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Recent Transactions (All Modules)</h3>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => setActiveTab('all')}
                                        >
                                            View All
                                        </button>
                                    </div>
                                    {unified.length === 0 ? (
                                        <div className="dash-empty-box compact">
                                            No transactions recorded across modules yet.
                                        </div>
                                    ) : (
                                        <div className="dash-table-wrap">
                                            <table className="dash-table">
                                                <thead>
                                                    <tr>
                                                        <th>Title</th>
                                                        <th>Date</th>
                                                        <th>Module</th>
                                                        <th>Type</th>
                                                        <th>Status</th>
                                                        <th className="align-right">Amount</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {unified.slice(0, 8).map((r) => (
                                                        <tr key={r.id}>
                                                            <td className="tx-name">{r.title}</td>
                                                            <td>{formatShortDate(r.date)}</td>
                                                            <td>{r.sourceModule}</td>
                                                            <td>{r.transactionType}</td>
                                                            <td>{r.status}</td>
                                                            <td className="align-right tx-amt">
                                                                {formatCurrency(r.amount)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Financial Summary</h3>
                                        <small>Calculated Metrics</small>
                                    </div>
                                    <div className="dash-stat-list">
                                        <div>
                                            <span>Highest Income Month</span>
                                            <strong>
                                                {overview.highestIncomeMonth
                                                    ? `${overview.highestIncomeMonth.label} (${formatCurrency(
                                                          overview.highestIncomeMonth.amount
                                                      )})`
                                                    : 'None'}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Highest Spending Month</span>
                                            <strong>
                                                {overview.highestSpendingMonth
                                                    ? `${overview.highestSpendingMonth.label} (${formatCurrency(
                                                          overview.highestSpendingMonth.amount
                                                      )})`
                                                    : 'None'}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Average Monthly Income</span>
                                            <strong className="income">
                                                {formatCurrency(overview.averageMonthlyIncome)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Average Monthly Expenses</span>
                                            <strong className="expense">
                                                {formatCurrency(overview.averageMonthlyExpenses)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Most-Used Expense Category</span>
                                            <strong>{overview.mostUsedExpenseCategory}</strong>
                                        </div>
                                        <div>
                                            <span>Outstanding Lending</span>
                                            <strong className="warn">
                                                {formatCurrency(overview.outstandingLending)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Outstanding Borrowing</span>
                                            <strong className="warn">
                                                {formatCurrency(overview.outstandingBorrowing)}
                                            </strong>
                                        </div>
                                    </div>
                                </article>
                            </section>
                        </>
                    )}

                    {/* TABS 2, 3, 4, 6: UNIFIED / INCOME / EXPENSE / SAVINGS HISTORY */}
                    {isLedgerTab && (
                        <section className="dash-card">
                            <div className="dash-card-head dash-card-head-wrap">
                                <h3>
                                    {REPORTS_TABS.find((t) => t.id === activeTab)?.label} (
                                    {filteredRows.length})
                                </h3>
                                <div className="sp-report-actions rp-no-print">
                                    <select
                                        className="cal-filter-select"
                                        value={sortBy}
                                        onChange={(e) =>
                                            setSortBy(
                                                e.target.value as
                                                    | 'newest'
                                                    | 'oldest'
                                                    | 'highest'
                                                    | 'lowest'
                                            )
                                        }
                                    >
                                        <option value="newest">Newest first</option>
                                        <option value="oldest">Oldest first</option>
                                        <option value="highest">Highest amount</option>
                                        <option value="lowest">Lowest amount</option>
                                    </select>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-sm-btn"
                                        onClick={() => {
                                            setSearch('');
                                            setTypeFilter('all');
                                            setModuleFilter('all');
                                            setCatFilter('all');
                                            setAccountFilter('all');
                                            setMethodFilter('all');
                                            setStatusFilter('all');
                                            setDateFrom('');
                                            setDateTo('');
                                            setMinAmt('');
                                            setMaxAmt('');
                                            setPage(1);
                                        }}
                                    >
                                        Clear Filters
                                    </button>
                                </div>
                            </div>

                            <div className="rp-filters-grid rp-no-print">
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search title, category, description, person..."
                                        value={search}
                                        onChange={(e) => {
                                            setSearch(e.target.value);
                                            setPage(1);
                                        }}
                                    />
                                </div>

                                {activeTab === 'all' && (
                                    <>
                                        <select
                                            className="cal-filter-select"
                                            value={typeFilter}
                                            onChange={(e) => {
                                                setTypeFilter(
                                                    e.target.value as UnifiedTxType | 'all'
                                                );
                                                setPage(1);
                                            }}
                                        >
                                            <option value="all">All Types</option>
                                            <option value="Income">Income</option>
                                            <option value="Expense">Expense</option>
                                            <option value="Lending">Lending</option>
                                            <option value="Borrowing">Borrowing</option>
                                            <option value="Lending Repayment">
                                                Lending Repayment
                                            </option>
                                            <option value="Borrowing Repayment">
                                                Borrowing Repayment
                                            </option>
                                            <option value="Savings Contribution">
                                                Savings Contribution
                                            </option>
                                            <option value="Savings Withdrawal">
                                                Savings Withdrawal
                                            </option>
                                            <option value="Money Received for Safekeeping">
                                                Money Received for Safekeeping
                                            </option>
                                            <option value="Money Returned to Owner">
                                                Money Returned to Owner
                                            </option>
                                            <option value="Money Borrowed">Money Borrowed</option>
                                            <option value="Loan Repayment">Loan Repayment</option>
                                            <option value="Custody Transfer">
                                                Custody Transfer
                                            </option>
                                            <option value="Custody Reversal">
                                                Custody Reversal
                                            </option>
                                            <option value="Internal Transfer">
                                                Internal Transfer
                                            </option>
                                            <option value="Other Receipts">Other Receipts</option>
                                        </select>

                                        <select
                                            className="cal-filter-select"
                                            value={moduleFilter}
                                            onChange={(e) => {
                                                setModuleFilter(
                                                    e.target.value as SourceModule | 'all'
                                                );
                                                setPage(1);
                                            }}
                                        >
                                            <option value="all">All Modules</option>
                                            <option value="Spendly">Spendly</option>
                                            <option value="Inflow">Inflow</option>
                                            <option value="Lendly">Lendly</option>
                                            <option value="Borrowing">Borrowing</option>
                                            <option value="Saveora">Saveora</option>
                                            <option value="Custody">Custody</option>
                                            <option value="Account Converter">
                                                Account Converter
                                            </option>
                                        </select>

                                        <select
                                            className="cal-filter-select"
                                            value={statusFilter}
                                            onChange={(e) => {
                                                setStatusFilter(e.target.value);
                                                setPage(1);
                                            }}
                                        >
                                            <option value="all">All Statuses</option>
                                            <option value="Completed">Completed</option>
                                            <option value="Active">Active</option>
                                            <option value="Overdue">Overdue</option>
                                        </select>
                                    </>
                                )}

                                <select
                                    className="cal-filter-select"
                                    value={catFilter}
                                    onChange={(e) => {
                                        setCatFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Categories</option>
                                    {allCategories.map((c) => (
                                        <option key={c} value={c}>
                                            {c}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    className="cal-filter-select"
                                    value={accountFilter}
                                    onChange={(e) => {
                                        setAccountFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Accounts</option>
                                    {allAccounts.map((a) => (
                                        <option key={a} value={a}>
                                            {a}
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
                                    <option value="all">All Methods</option>
                                    {allMethods.map((m) => (
                                        <option key={m} value={m}>
                                            {m}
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
                                        aria-label="Report date from"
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
                                        aria-label="Report date to"
                                    />
                                </label>
                                <input
                                    type="number"
                                    className="cal-filter-select"
                                    placeholder="Min ₹"
                                    value={minAmt}
                                    onChange={(e) => {
                                        setMinAmt(e.target.value);
                                        setPage(1);
                                    }}
                                />
                                <input
                                    type="number"
                                    className="cal-filter-select"
                                    placeholder="Max ₹"
                                    value={maxAmt}
                                    onChange={(e) => {
                                        setMaxAmt(e.target.value);
                                        setPage(1);
                                    }}
                                />
                            </div>

                            {pagedRows.length === 0 ? (
                                <div className="dash-empty-box">
                                    No matching transactions found.
                                </div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap rp-desktop-table">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Date</th>
                                                    <th>Title</th>
                                                    <th>Source Module</th>
                                                    <th>Type</th>
                                                    <th>Category</th>
                                                    <th className="align-right">Amount</th>
                                                    <th>Account</th>
                                                    <th>Status</th>
                                                    <th className="align-right rp-no-print">
                                                        Actions
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedRows.map((r) => (
                                                    <tr key={r.id}>
                                                        <td>{formatShortDate(r.date)}</td>
                                                        <td className="tx-name">
                                                            <div>{r.title}</div>
                                                            {Number(r.savingsDeducted ?? 0) > 0 && (
                                                                <span className="sp-fallback-pill">
                                                                    Avail:{' '}
                                                                    {formatCurrency(
                                                                        Number(
                                                                            r.availableDeducted ??
                                                                                0
                                                                        )
                                                                    )}{' '}
                                                                    • Savings:{' '}
                                                                    {formatCurrency(
                                                                        Number(r.savingsDeducted)
                                                                    )}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td>{r.sourceModule}</td>
                                                        <td>{r.transactionType}</td>
                                                        <td>{r.category}</td>
                                                        <td
                                                            className={`align-right tx-amt ${
                                                                r.transactionType === 'Income'
                                                                    ? 'income'
                                                                    : r.transactionType === 'Expense'
                                                                      ? 'expense'
                                                                      : ''
                                                            }`}
                                                        >
                                                            {formatCurrency(r.amount)}
                                                        </td>
                                                        <td className="tx-method">{r.account}</td>
                                                        <td>{r.status}</td>
                                                        <td className="align-right rp-no-print">
                                                            <div className="cal-row-actions">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setViewingRow(r)}
                                                                    title="View details"
                                                                >
                                                                    <Eye size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        navigate(r.openRoute)
                                                                    }
                                                                    title={`Open in ${r.sourceModule}`}
                                                                >
                                                                    <ExternalLink size={13} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Mobile Transaction Cards */}
                                    <div className="rp-mobile-cards rp-no-print">
                                        {pagedRows.map((r) => (
                                            <div key={r.id} className="rp-mobile-card">
                                                <div className="rp-mobile-top">
                                                    <strong>{r.title}</strong>
                                                    <span className="tx-amt">
                                                        {formatCurrency(r.amount)}
                                                    </span>
                                                </div>
                                                <small>
                                                    {formatShortDate(r.date)} • {r.sourceModule} •{' '}
                                                    {r.transactionType} • {r.account}
                                                </small>
                                                {Number(r.savingsDeducted ?? 0) > 0 && (
                                                    <span className="sp-fallback-pill">
                                                        Avail:{' '}
                                                        {formatCurrency(
                                                            Number(r.availableDeducted ?? 0)
                                                        )}{' '}
                                                        • Savings:{' '}
                                                        {formatCurrency(Number(r.savingsDeducted))}
                                                    </span>
                                                )}
                                            </div>
                                        ))}
                                    </div>

                                    <div className="sp-pagination rp-no-print">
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

                    {/* TAB 5: LENDING & BORROWING HISTORY */}
                    {activeTab === 'lending-borrowing' && (
                        <div className="sp-two-col">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Lending History ({rawData.lendingRecords.length})</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => navigate('/lendly')}
                                    >
                                        Open Lendly
                                    </button>
                                </div>
                                {rawData.lendingRecords.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No lending records yet.
                                    </div>
                                ) : (
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Person</th>
                                                    <th className="align-right">Lent</th>
                                                    <th className="align-right">Repaid</th>
                                                    <th className="align-right">Pending</th>
                                                    <th>Status</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {rawData.lendingRecords.map((lr) => {
                                                    const st = deriveLendingStatus(lr);
                                                    const pending = Math.max(
                                                        0,
                                                        Number(lr.amount_lent) -
                                                            Number(lr.amount_repaid)
                                                    );
                                                    return (
                                                        <tr key={lr.id}>
                                                            <td className="tx-name">
                                                                {lr.borrower_name}
                                                            </td>
                                                            <td className="align-right">
                                                                {formatCurrency(
                                                                    Number(lr.amount_lent)
                                                                )}
                                                            </td>
                                                            <td className="align-right income">
                                                                {formatCurrency(
                                                                    Number(lr.amount_repaid)
                                                                )}
                                                            </td>
                                                            <td className="align-right warn">
                                                                {formatCurrency(pending)}
                                                            </td>
                                                            <td>{getStatusLabel(st)}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Borrowing &amp; Repayment History ({borrowingRows.length})</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => navigate('/inflow')}
                                    >
                                        Open Inflow
                                    </button>
                                </div>
                                {borrowingRows.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No borrowing records yet.
                                    </div>
                                ) : (
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Title</th>
                                                    <th>Type</th>
                                                    <th>Date</th>
                                                    <th className="align-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {borrowingRows.map((br) => (
                                                    <tr key={br.id}>
                                                        <td className="tx-name">{br.title}</td>
                                                        <td>{br.type.replace(/_/g, ' ')}</td>
                                                        <td>
                                                            {formatShortDate(br.transaction_date)}
                                                        </td>
                                                        <td className="align-right warn">
                                                            {formatCurrency(Number(br.amount))}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </div>
                    )}

                    {/* TABS 7, 8, 9: MONTHLY / YEARLY / CUSTOM REPORTS */}
                    {(activeTab === 'monthly' ||
                        activeTab === 'yearly' ||
                        activeTab === 'custom') && (
                        <ReportsPeriodViews mode={activeTab} unified={unified} />
                    )}
                </main>
            </div>

            {/* TRANSACTION DETAIL MODAL */}
            {viewingRow && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Transaction Details</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingRow(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="cal-detail-body">
                            <h4>{viewingRow.title}</h4>
                            <p className="cal-detail-amount">
                                Amount: <b>{formatCurrency(viewingRow.amount)}</b>
                            </p>
                            <p className="cal-detail-date">
                                Module: <b>{viewingRow.sourceModule}</b> • Type:{' '}
                                <b>{viewingRow.transactionType}</b>
                            </p>
                            <p className="cal-detail-date">
                                Category: <b>{viewingRow.category}</b> • Date:{' '}
                                <b>{formatShortDate(viewingRow.date)}</b>
                            </p>
                            <p className="cal-detail-date">
                                Account: <b>{viewingRow.account}</b> • Method:{' '}
                                <b>{viewingRow.paymentMethod}</b>
                            </p>
                            {viewingRow.description && (
                                <p className="cal-detail-desc">{viewingRow.description}</p>
                            )}
                            {Number(viewingRow.savingsDeducted ?? 0) > 0 && (
                                <div className="sp-fallback-preview" style={{ marginTop: 6 }}>
                                    <span>
                                        Balance Breakdown — Available to Spend:{' '}
                                        <b>
                                            {formatCurrency(
                                                Number(viewingRow.availableDeducted ?? 0)
                                            )}
                                        </b>{' '}
                                        • Savings Reserve:{' '}
                                        <b>
                                            {formatCurrency(Number(viewingRow.savingsDeducted))}
                                        </b>
                                    </span>
                                </div>
                            )}
                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={() => navigate(viewingRow.openRoute)}
                                >
                                    Open in {viewingRow.sourceModule}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
