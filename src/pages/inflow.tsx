import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowUpDown,
    CalendarDays,
    Download,
    ExternalLink,
    Eye,
    FileText,
    Pencil,
    Plus,
    Printer,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import InflowForm from '../components/inflow/InflowForm';
import InflowSources from '../components/inflow/InflowSources';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import {
    createOtherReceipt,
    deleteIncome,
    fetchInflowData,
    getInflowAttachmentUrl,
    getInflowMethodLabel,
    INFLOW_PAYMENT_METHODS,
    type IncomeCategoryRow,
    type IncomeRecord,
    type InflowPaymentMethodId,
    type OtherReceiptInput,
    type RecurringIncomeRow,
} from '../services/inflowService';
import type { LendingRepaymentRow } from '../services/lendlyService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type AccountKind,
    type AccountRecord,
    type DashboardDataset,
    type TransactionRecord,
} from '../utils/financialCalculations';
import {
    computeIncomeMonthlyTrend,
    computeIncomePaymentBreakdown,
    computeIncomeSourceBreakdown,
    computeInflowSummary,
    exportIncomeToCsv,
} from '../utils/inflowAnalytics';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/inflow.css';

type InflowTab =
    | 'overview'
    | 'all'
    | 'add'
    | 'sources'
    | 'recurring'
    | 'other'
    | 'analytics';

const INFLOW_TABS: { id: InflowTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'all', label: 'All Income' },
    { id: 'add', label: 'Add Income' },
    { id: 'sources', label: 'Income Sources' },
    { id: 'recurring', label: 'Recurring Income' },
    { id: 'other', label: 'Other Receipts' },
    { id: 'analytics', label: 'Income Analytics' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const PAGE_SIZE = 10;

export default function Inflow() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<InflowTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [toast, setToast] = useState('');

    const [incomes, setIncomes] = useState<IncomeRecord[]>([]);
    const [otherTransactions, setOtherTransactions] = useState<TransactionRecord[]>([]);
    const [lendingRepayments, setLendingRepayments] = useState<LendingRepaymentRow[]>([]);
    const [categories, setCategories] = useState<IncomeCategoryRow[]>([]);
    const [recurring, setRecurring] = useState<RecurringIncomeRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Overview & All Income Filters
    const [overviewFrom, setOverviewFrom] = useState('');
    const [overviewTo, setOverviewTo] = useState('');
    const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

    const [search, setSearch] = useState('');
    const [catFilter, setCatFilter] = useState('all');
    const [methodFilter, setMethodFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [sortField, setSortField] = useState<'date' | 'amount'>('date');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
    const [page, setPage] = useState(1);

    // Edit / View / Delete Income
    const [editingIncome, setEditingIncome] = useState<IncomeRecord | null>(null);
    const [viewingIncome, setViewingIncome] = useState<IncomeRecord | null>(null);
    const [deletingIncome, setDeletingIncome] = useState<IncomeRecord | null>(null);

    // Other Receipt quick form
    const todayIso = new Date().toISOString().slice(0, 10);
    const [otherTitle, setOtherTitle] = useState('');
    const [otherKind, setOtherKind] = useState<OtherReceiptInput['receiptKind']>('borrowing');
    const [otherAmount, setOtherAmount] = useState('');
    const [otherDate, setOtherDate] = useState(todayIso);
    const [otherMethod, setOtherMethod] = useState<InflowPaymentMethodId>('cash');
    const [otherAccount, setOtherAccount] = useState<AccountKind | 'none'>('cash');
    const [otherPerson, setOtherPerson] = useState('');
    const [otherError, setOtherError] = useState('');
    const [otherSaving, setOtherSaving] = useState(false);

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

            setUserId(user.id);
            setUserEmail(email);
            setUserName(metaName?.trim() || (email ? email.split('@')[0] : 'User'));

            const [inRes, dashRes] = await Promise.all([
                fetchInflowData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (inRes.error) {
                setError(inRes.error);
            } else {
                setIncomes(inRes.incomes);
                setOtherTransactions(inRes.otherTransactions);
                setLendingRepayments(inRes.lendingRepayments);
                setCategories(inRes.categories);
                setRecurring(inRes.recurring);
                setAccounts(inRes.accounts);
                setTablesMissing(inRes.tablesMissing);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load Inflow data. Please try again.');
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

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'inflow') return;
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

    const overviewIncomes = useMemo(() => {
        if (!overviewFrom && !overviewTo) return incomes;
        return incomes.filter((inc) => {
            if (overviewFrom && inc.transaction_date < overviewFrom) return false;
            if (overviewTo && inc.transaction_date > overviewTo) return false;
            return true;
        });
    }, [incomes, overviewFrom, overviewTo]);

    const summary = useMemo(
        () => computeInflowSummary(overviewIncomes, otherTransactions, lendingRepayments),
        [overviewIncomes, otherTransactions, lendingRepayments]
    );
    const sourceBreakdown = useMemo(
        () => computeIncomeSourceBreakdown(overviewIncomes),
        [overviewIncomes]
    );
    const paymentBreakdown = useMemo(
        () => computeIncomePaymentBreakdown(overviewIncomes),
        [overviewIncomes]
    );
    const trendBuckets = useMemo(
        () => computeIncomeMonthlyTrend(overviewIncomes, 6),
        [overviewIncomes]
    );

    const donutSegments = useMemo(() => {
        if (summary.totalEarnedIncome === 0) return [];
        const radius = 50;
        const circumference = 2 * Math.PI * radius;
        let offset = 0;
        return sourceBreakdown.slice(0, 6).map((item) => {
            const ratio = item.amount / summary.totalEarnedIncome;
            const dash = ratio * circumference;
            const seg = {
                ...item,
                dashArray: `${dash} ${circumference - dash}`,
                dashOffset: -offset,
            };
            offset += dash;
            return seg;
        });
    }, [sourceBreakdown, summary.totalEarnedIncome]);

    const filteredIncomes = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = incomes.filter((inc) => {
            if (catFilter !== 'all' && inc.category !== catFilter) return false;
            if (methodFilter !== 'all' && inc.payment_method !== methodFilter) return false;
            if (dateFrom && inc.transaction_date < dateFrom) return false;
            if (dateTo && inc.transaction_date > dateTo) return false;
            if (
                q &&
                !inc.title.toLowerCase().includes(q) &&
                !inc.category.toLowerCase().includes(q) &&
                !(inc.description || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });

        list.sort((a, b) => {
            const cmp =
                sortField === 'amount'
                    ? Number(a.amount) - Number(b.amount)
                    : a.transaction_date.localeCompare(b.transaction_date);
            return sortDir === 'asc' ? cmp : -cmp;
        });

        return list;
    }, [incomes, search, catFilter, methodFilter, dateFrom, dateTo, sortField, sortDir]);

    const totalPages = Math.max(1, Math.ceil(filteredIncomes.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pagedIncomes = filteredIncomes.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE
    );

    const handleConfirmDelete = async () => {
        if (!deletingIncome) return;
        const { error: delErr } = await deleteIncome(userId, deletingIncome);
        setDeletingIncome(null);
        if (delErr) {
            setError(delErr);
            return;
        }
        refreshAll('Income record deleted and account balance reconciled.');
    };

    const handleSaveOtherReceipt = async (e: FormEvent) => {
        e.preventDefault();
        if (otherSaving) return;
        setOtherError('');

        if (tablesMissing) {
            setOtherError('Run the Inflow & Spendly migrations first.');
            return;
        }
        const amt = Number(otherAmount);
        if (!otherTitle.trim() || !Number.isFinite(amt) || amt <= 0) {
            setOtherError('Title and positive amount are required.');
            return;
        }

        setOtherSaving(true);
        const { error: crErr } = await createOtherReceipt(userId, {
            title: otherTitle,
            receiptKind: otherKind,
            amount: amt,
            transaction_date: otherDate,
            payment_method: otherMethod,
            account_type: otherAccount === 'none' ? null : otherAccount,
            person_name: otherPerson,
        });
        setOtherSaving(false);

        if (crErr) {
            setOtherError(crErr);
            return;
        }
        setOtherTitle('');
        setOtherAmount('');
        setOtherPerson('');
        refreshAll(`Recorded ${otherKind} receipt (${formatCurrency(amt)}).`);
    };

    const handleOpenAttachment = async (path: string) => {
        const url = await getInflowAttachmentUrl(path);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        else showToast('Unable to open attachment.');
    };

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="inflow"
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

                <main className="dash-content in-content">
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">
                                Inflow — Income &amp; Money Received
                            </h2>
                            <p className="sp-page-sub">
                                Track earned income separately from borrowed funds and lending
                                repayments.
                            </p>
                        </div>

                        <div className="sp-quick-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => {
                                    setEditingIncome(null);
                                    setActiveTab('add');
                                }}
                            >
                                <Plus size={15} />
                                <span>Add Income</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('other')}
                            >
                                <span>Other Receipts</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => exportIncomeToCsv(filteredIncomes)}
                                disabled={filteredIncomes.length === 0}
                            >
                                <Download size={15} />
                                <span>Export CSV</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => navigate('/calendar')}
                            >
                                <CalendarDays size={15} />
                                <span>Financial Calendar</span>
                            </button>
                        </div>
                    </section>

                    <nav className="sp-tabs" aria-label="Inflow Sections">
                        {INFLOW_TABS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                className={`sp-tab ${activeTab === t.id ? 'active' : ''}`}
                                onClick={() => setActiveTab(t.id)}
                            >
                                {t.label}
                            </button>
                        ))}
                    </nav>

                    {toast && (
                        <div className="sp-toast" role="status">
                            {toast}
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
                                Inflow database tables are not yet created in Supabase. Run{' '}
                                <code>supabase/migrations/20261130_create_inflow_tables.sql</code>{' '}
                                in Supabase SQL Editor to enable saving income categories and
                                recurring schedules.
                            </span>
                        </div>
                    )}

                    {/* TAB 1: OVERVIEW */}
                    {activeTab === 'overview' && (
                        <>
                            <div className="in-date-bar">
                                <small>Filter Overview Period:</small>
                                <label className="sp-date-filter in-date-filter">
                                    <span>From Date</span>
                                    <input
                                        type="date"
                                        value={overviewFrom}
                                        onChange={(e) => setOverviewFrom(e.target.value)}
                                        aria-label="Overview period from date"
                                    />
                                </label>
                                <label className="sp-date-filter in-date-filter">
                                    <span>To Date</span>
                                    <input
                                        type="date"
                                        value={overviewTo}
                                        onChange={(e) => setOverviewTo(e.target.value)}
                                        aria-label="Overview period to date"
                                    />
                                </label>
                                {(overviewFrom || overviewTo) && (
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={() => {
                                            setOverviewFrom('');
                                            setOverviewTo('');
                                        }}
                                    >
                                        Reset
                                    </button>
                                )}
                            </div>

                            <section className="sp-kpi-grid" aria-label="Inflow Summary">
                                <article className="sp-kpi-card navy">
                                    <span>Total Earned Income</span>
                                    <strong className="in-green-light">
                                        {formatCurrency(summary.totalEarnedIncome)}
                                    </strong>
                                    <small>{overviewIncomes.length} record(s)</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Income This Month</span>
                                    <strong className="income">
                                        {formatCurrency(summary.incomeThisMonth)}
                                    </strong>
                                    <small>Earned income</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Income Today</span>
                                    <strong className="income">
                                        {formatCurrency(summary.incomeToday)}
                                    </strong>
                                    <small>Today&apos;s receipts</small>
                                </article>
                                <article className="sp-kpi-card teal-tint">
                                    <span>Average Monthly</span>
                                    <strong>{formatCurrency(summary.averageMonthlyIncome)}</strong>
                                    <small>Monthly average</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Borrowed Money</span>
                                    <strong className="warn">
                                        {formatCurrency(summary.borrowedReceived)}
                                    </strong>
                                    <small>Excluded from earned</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Lending Repayments</span>
                                    <strong className="teal">
                                        {formatCurrency(summary.lendingRepaymentsReceived)}
                                    </strong>
                                    <small>Principal returned</small>
                                </article>
                            </section>

                            <section className="dash-charts-grid">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Income Trend</h3>
                                        <small>Last 6 Months</small>
                                    </div>
                                    {loading ? (
                                        <div className="dash-skel" style={{ height: '180px' }} />
                                    ) : trendBuckets.every((b) => b.amount === 0) ? (
                                        <div
                                            className="dash-empty-box"
                                            style={{ height: '180px' }}
                                        >
                                            No earned income recorded yet.
                                        </div>
                                    ) : (
                                        <div
                                            className="dash-bar-chart"
                                            style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}
                                        >
                                            {trendBuckets.map((b, idx) => (
                                                <div
                                                    key={b.fullLabel}
                                                    className="dash-bar-col"
                                                    onMouseEnter={() => setHoveredBarIdx(idx)}
                                                    onMouseLeave={() => setHoveredBarIdx(null)}
                                                >
                                                    {hoveredBarIdx === idx && (
                                                        <div className="dash-bar-tooltip">
                                                            <strong>{b.fullLabel}</strong>
                                                            <span>
                                                                {formatCurrency(b.amount)}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div className="dash-bar-track">
                                                        <div
                                                            className="dash-bar-fill in-bar-green"
                                                            style={{ height: `${b.pct}%` }}
                                                        />
                                                    </div>
                                                    <small>{b.label}</small>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Income Sources</h3>
                                        <small>{formatCurrency(summary.totalEarnedIncome)}</small>
                                    </div>
                                    {donutSegments.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No earned income sources recorded yet.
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
                                                    <small>Earned</small>
                                                    <strong>
                                                        {formatCurrency(summary.totalEarnedIncome)}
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
                                                                setCatFilter(seg.category);
                                                                setActiveTab('all');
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

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Recent Income Records</h3>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => setActiveTab('all')}
                                    >
                                        View All
                                    </button>
                                </div>
                                {overviewIncomes.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No earned income records yet.
                                    </div>
                                ) : (
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Title</th>
                                                    <th>Category</th>
                                                    <th>Date</th>
                                                    <th>Method</th>
                                                    <th className="align-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {overviewIncomes.slice(0, 6).map((inc) => (
                                                    <tr key={inc.id}>
                                                        <td className="tx-name">{inc.title}</td>
                                                        <td>{inc.category}</td>
                                                        <td>
                                                            {formatShortDate(inc.transaction_date)}
                                                        </td>
                                                        <td>
                                                            {getInflowMethodLabel(
                                                                inc.payment_method
                                                            )}
                                                        </td>
                                                        <td className="align-right tx-amt income">
                                                            +{formatCurrency(Number(inc.amount))}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </>
                    )}

                    {/* TAB 2: ALL INCOME */}
                    {activeTab === 'all' && (
                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h3>All Income ({filteredIncomes.length})</h3>
                                <div className="sp-report-actions">
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-sm-btn"
                                        onClick={() => {
                                            setSortField((f) => (f === 'date' ? 'amount' : 'date'));
                                        }}
                                    >
                                        <ArrowUpDown size={13} />
                                        <span>Sort: {sortField}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-sm-btn"
                                        onClick={() =>
                                            setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
                                        }
                                    >
                                        {sortDir.toUpperCase()}
                                    </button>
                                </div>
                            </div>

                            <div className="ln-filters-grid">
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search title, category, notes..."
                                        value={search}
                                        onChange={(e) => {
                                            setSearch(e.target.value);
                                            setPage(1);
                                        }}
                                    />
                                </div>
                                <select
                                    className="cal-filter-select"
                                    value={catFilter}
                                    onChange={(e) => {
                                        setCatFilter(e.target.value);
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
                                    {INFLOW_PAYMENT_METHODS.map((m) => (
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
                                        aria-label="Income date from"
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
                                        aria-label="Income date to"
                                    />
                                </label>
                            </div>

                            {pagedIncomes.length === 0 ? (
                                <div className="dash-empty-box">No income records found.</div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Title</th>
                                                    <th>Category</th>
                                                    <th className="align-right">Amount</th>
                                                    <th>Date</th>
                                                    <th>Payment Method</th>
                                                    <th>Account</th>
                                                    <th className="align-right">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedIncomes.map((inc) => (
                                                    <tr key={inc.id}>
                                                        <td className="tx-name">{inc.title}</td>
                                                        <td>{inc.category}</td>
                                                        <td className="align-right tx-amt income">
                                                            +{formatCurrency(Number(inc.amount))}
                                                        </td>
                                                        <td>
                                                            {formatShortDate(inc.transaction_date)}
                                                        </td>
                                                        <td>
                                                            {getInflowMethodLabel(
                                                                inc.payment_method
                                                            )}
                                                        </td>
                                                        <td className="tx-method">
                                                            {inc.account_type || '—'}
                                                        </td>
                                                        <td className="align-right">
                                                            <div className="cal-row-actions">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setViewingIncome(inc)
                                                                    }
                                                                    title="View details"
                                                                >
                                                                    <Eye size={13} />
                                                                </button>
                                                                {inc.receipt_path && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleOpenAttachment(
                                                                                inc.receipt_path!
                                                                            )
                                                                        }
                                                                        title="Open attachment"
                                                                    >
                                                                        <ExternalLink size={13} />
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingIncome(inc);
                                                                        setActiveTab('add');
                                                                    }}
                                                                    title="Edit income"
                                                                >
                                                                    <Pencil size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setDeletingIncome(inc)
                                                                    }
                                                                    title="Delete income"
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

                    {/* TAB 3: ADD / EDIT INCOME */}
                    {activeTab === 'add' && (
                        <InflowForm
                            key={editingIncome?.id ?? 'new-income'}
                            userId={userId}
                            categories={categories}
                            accounts={accounts}
                            editingIncome={editingIncome}
                            tablesMissing={tablesMissing}
                            onDone={(msg, stay) => {
                                setEditingIncome(null);
                                refreshAll(msg);
                                if (!stay) setActiveTab('all');
                            }}
                            onCancel={() => {
                                setEditingIncome(null);
                                setActiveTab('overview');
                            }}
                        />
                    )}

                    {/* TAB 4: INCOME SOURCES */}
                    {activeTab === 'sources' && (
                        <InflowSources
                            mode="sources"
                            userId={userId}
                            categories={categories}
                            incomes={incomes}
                            recurring={recurring}
                            tablesMissing={tablesMissing}
                            onRefresh={refreshAll}
                        />
                    )}

                    {/* TAB 5: RECURRING INCOME */}
                    {activeTab === 'recurring' && (
                        <InflowSources
                            mode="recurring"
                            userId={userId}
                            categories={categories}
                            incomes={incomes}
                            recurring={recurring}
                            tablesMissing={tablesMissing}
                            onRefresh={refreshAll}
                        />
                    )}

                    {/* TAB 6: OTHER RECEIPTS */}
                    {activeTab === 'other' && (
                        <div className="sp-two-col">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Record Non-Earned Receipt</h3>
                                    <small>Excluded from earned income</small>
                                </div>

                                <form onSubmit={handleSaveOtherReceipt} className="sp-form">
                                    <div className="sp-form-grid">
                                        <label>
                                            Receipt Type
                                            <select
                                                value={otherKind}
                                                onChange={(e) =>
                                                    setOtherKind(
                                                        e.target.value as OtherReceiptInput['receiptKind']
                                                    )
                                                }
                                            >
                                                <option value="borrowing">Borrowed Money</option>
                                                <option value="Gift">Gift</option>
                                                <option value="Refund">Refund</option>
                                                <option value="Other Receipt">Other Receipt</option>
                                            </select>
                                        </label>
                                        <label>
                                            Title *
                                            <input
                                                type="text"
                                                placeholder="e.g., Loan from Ravi, Order Refund"
                                                value={otherTitle}
                                                onChange={(e) => setOtherTitle(e.target.value)}
                                                required
                                            />
                                        </label>
                                        <label>
                                            Amount (₹) *
                                            <input
                                                type="number"
                                                min="1"
                                                step="0.01"
                                                value={otherAmount}
                                                onChange={(e) => setOtherAmount(e.target.value)}
                                                required
                                            />
                                        </label>
                                        <label>
                                            Date *
                                            <input
                                                type="date"
                                                value={otherDate}
                                                onChange={(e) => setOtherDate(e.target.value)}
                                                required
                                            />
                                        </label>
                                        <label>
                                            Person / Source
                                            <input
                                                type="text"
                                                placeholder="Optional"
                                                value={otherPerson}
                                                onChange={(e) => setOtherPerson(e.target.value)}
                                            />
                                        </label>
                                        <label>
                                            Credit Account
                                            <select
                                                value={otherAccount}
                                                onChange={(e) =>
                                                    setOtherAccount(
                                                        e.target.value as AccountKind | 'none'
                                                    )
                                                }
                                            >
                                                <option value="cash">Cash</option>
                                                <option value="bank">Bank</option>
                                                <option value="none">No Account Update</option>
                                            </select>
                                        </label>
                                        <label>
                                            Payment Method
                                            <select
                                                value={otherMethod}
                                                onChange={(e) =>
                                                    setOtherMethod(
                                                        e.target.value as InflowPaymentMethodId
                                                    )
                                                }
                                            >
                                                {INFLOW_PAYMENT_METHODS.map((m) => (
                                                    <option key={m.id} value={m.id}>
                                                        {m.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    </div>

                                    {otherError && <div className="sp-alert error">{otherError}</div>}

                                    <button
                                        type="submit"
                                        className="dash-btn-primary"
                                        disabled={otherSaving}
                                    >
                                        {otherSaving ? 'Saving...' : 'Save Receipt'}
                                    </button>
                                </form>
                            </section>

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Other Receipts &amp; Repayments</h3>
                                    <small>Lendly &amp; Non-Earned</small>
                                </div>

                                {otherTransactions.length === 0 && lendingRepayments.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No borrowed money, repayments, gifts, or refunds recorded.
                                    </div>
                                ) : (
                                    <ul className="cal-event-list">
                                        {lendingRepayments.slice(0, 5).map((rp) => (
                                            <li key={`rp-${rp.id}`} className="cal-event-row">
                                                <div className="cal-event-info">
                                                    <strong>
                                                        Repayment from {rp.borrower_name}
                                                    </strong>
                                                    <small>
                                                        Lendly Repayment •{' '}
                                                        {formatShortDate(rp.repayment_date)}
                                                    </small>
                                                </div>
                                                <strong className="teal">
                                                    +{formatCurrency(Number(rp.amount))}
                                                </strong>
                                            </li>
                                        ))}
                                        {otherTransactions
                                            .filter((t) => t.type !== 'lending_repayment')
                                            .slice(0, 6)
                                            .map((tx) => (
                                                <li key={tx.id} className="cal-event-row">
                                                    <div className="cal-event-info">
                                                        <strong>{tx.title}</strong>
                                                        <small>
                                                            {tx.category} •{' '}
                                                            {formatShortDate(tx.transaction_date)}
                                                        </small>
                                                    </div>
                                                    <strong className="warn">
                                                        +{formatCurrency(Number(tx.amount))}
                                                    </strong>
                                                </li>
                                            ))}
                                    </ul>
                                )}
                            </section>
                        </div>
                    )}

                    {/* TAB 7: ANALYTICS */}
                    {activeTab === 'analytics' && (
                        <div className="sp-analytics-stack">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <FileText size={16} />
                                        <h3>Income Analytics &amp; Reports</h3>
                                    </span>
                                    <div className="sp-report-actions">
                                        <button
                                            type="button"
                                            className="dash-btn-outline sp-sm-btn"
                                            onClick={() => exportIncomeToCsv(filteredIncomes)}
                                            disabled={filteredIncomes.length === 0}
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
                                            <span>Print / PDF</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="sp-report-grid">
                                    <div className="sp-report-item">
                                        <span>Daily Income</span>
                                        <strong className="income">
                                            {formatCurrency(summary.incomeToday)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Weekly Income</span>
                                        <strong className="income">
                                            {formatCurrency(summary.incomeThisWeek)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Monthly Income</span>
                                        <strong className="income">
                                            {formatCurrency(summary.incomeThisMonth)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Yearly Income</span>
                                        <strong className="income">
                                            {formatCurrency(summary.incomeThisYear)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Average Monthly</span>
                                        <strong>
                                            {formatCurrency(summary.averageMonthlyIncome)}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Income Growth</span>
                                        <strong>
                                            {summary.incomeGrowthPct !== null
                                                ? `${summary.incomeGrowthPct >= 0 ? '+' : ''}${summary.incomeGrowthPct}%`
                                                : 'N/A'}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Highest Month</span>
                                        <strong>
                                            {summary.highestIncomeMonth
                                                ? `${summary.highestIncomeMonth.label} (${formatCurrency(summary.highestIncomeMonth.amount)})`
                                                : 'None'}
                                        </strong>
                                    </div>
                                    <div className="sp-report-item">
                                        <span>Lowest Month</span>
                                        <strong>
                                            {summary.lowestIncomeMonth
                                                ? `${summary.lowestIncomeMonth.label} (${formatCurrency(summary.lowestIncomeMonth.amount)})`
                                                : 'None'}
                                        </strong>
                                    </div>
                                </div>
                            </section>

                            <section className="sp-two-col">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Source-wise Income</h3>
                                    </div>
                                    {sourceBreakdown.length === 0 ? (
                                        <div className="dash-empty-box compact">No data yet.</div>
                                    ) : (
                                        <div className="dash-goals-list">
                                            {sourceBreakdown.map((src) => (
                                                <div key={src.category} className="dash-goal-item">
                                                    <div className="dash-compare-label">
                                                        <span>
                                                            {src.category} ({src.count})
                                                        </span>
                                                        <strong>
                                                            {formatCurrency(src.amount)} (
                                                            {src.percentage}%)
                                                        </strong>
                                                    </div>
                                                    <div className="dash-progress-track">
                                                        <div
                                                            className="dash-progress-fill income"
                                                            style={{ width: `${src.percentage}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Payment Method Breakdown</h3>
                                    </div>
                                    {paymentBreakdown.length === 0 ? (
                                        <div className="dash-empty-box compact">No data yet.</div>
                                    ) : (
                                        <div className="dash-goals-list">
                                            {paymentBreakdown.map((pm) => (
                                                <div key={pm.method} className="dash-goal-item">
                                                    <div className="dash-compare-label">
                                                        <span>
                                                            {pm.label} ({pm.count})
                                                        </span>
                                                        <strong>
                                                            {formatCurrency(pm.amount)} (
                                                            {pm.percentage}%)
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
                                </article>
                            </section>
                        </div>
                    )}
                </main>
            </div>

            {/* VIEW DETAILS MODAL */}
            {viewingIncome && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Income Details</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingIncome(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="cal-detail-body">
                            <h4>{viewingIncome.title}</h4>
                            <p className="cal-detail-amount">
                                Amount:{' '}
                                <b className="income">
                                    +{formatCurrency(Number(viewingIncome.amount))}
                                </b>
                            </p>
                            <p className="cal-detail-date">
                                Category: <b>{viewingIncome.category}</b> • Date:{' '}
                                <b>{formatShortDate(viewingIncome.transaction_date)}</b>
                            </p>
                            <p className="cal-detail-date">
                                Method:{' '}
                                <b>{getInflowMethodLabel(viewingIncome.payment_method)}</b> •
                                Account: <b>{viewingIncome.account_type || 'None'}</b>
                            </p>
                            {viewingIncome.description && (
                                <p className="cal-detail-desc">{viewingIncome.description}</p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* DELETE CONFIRMATION MODAL */}
            {deletingIncome && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Confirm Delete Income</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingIncome(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <p className="sp-modal-text">
                            Delete <b>{deletingIncome.title}</b> (
                            {formatCurrency(Number(deletingIncome.amount))})? The credited account
                            balance will be reconciled automatically.
                        </p>
                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setDeletingIncome(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleConfirmDelete}
                            >
                                Delete Income
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
