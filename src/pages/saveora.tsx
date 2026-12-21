import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowUpDown,
    CalendarDays,
    Car,
    Download,
    Eye,
    FileText,
    GraduationCap,
    Heart,
    Home,
    MinusCircle,
    PauseCircle,
    Pencil,
    PiggyBank,
    Plane,
    PlayCircle,
    Plus,
    PlusCircle,
    Printer,
    RefreshCw,
    Search,
    Shield,
    ShoppingBag,
    Smartphone,
    Trash2,
    TrendingUp,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import SaveoraGoalDetails from '../components/saveora/SaveoraGoalDetails';
import SaveoraGoalForm from '../components/saveora/SaveoraGoalForm';
import SaveoraTransferForm from '../components/saveora/SaveoraTransferForm';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import {
    computeGoalCurrentSavings,
    deleteSavingsGoal,
    fetchSaveoraData,
    getGoalStatusLabel,
    getSaveoraMethodLabel,
    updateSavingsGoal,
    type SavingsGoalRow,
    type SavingsTransactionRow,
} from '../services/saveoraService';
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
    computeSaveoraSummary,
    computeSavingsAnalytics,
    exportSavingsHistoryToCsv,
    type SaveoraTrendPeriod,
} from '../utils/saveoraAnalytics';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/saveora.css';

type SaveoraTab =
    | 'overview'
    | 'goals'
    | 'create'
    | 'add-savings'
    | 'withdraw'
    | 'history'
    | 'analytics';

const SAVEORA_TABS: { id: SaveoraTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'goals', label: 'My Goals' },
    { id: 'create', label: 'Create Goal' },
    { id: 'add-savings', label: 'Add Savings' },
    { id: 'withdraw', label: 'Withdraw Savings' },
    { id: 'history', label: 'Savings History' },
    { id: 'analytics', label: 'Savings Analytics' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const PAGE_SIZE = 10;

function renderGoalIcon(icon: string | null) {
    const props = { size: 18, strokeWidth: 1.9, 'aria-hidden': true as const };
    switch (icon) {
        case 'shield':
            return <Shield {...props} />;
        case 'graduation-cap':
            return <GraduationCap {...props} />;
        case 'plane':
            return <Plane {...props} />;
        case 'car':
            return <Car {...props} />;
        case 'home':
            return <Home {...props} />;
        case 'smartphone':
            return <Smartphone {...props} />;
        case 'shopping-bag':
            return <ShoppingBag {...props} />;
        case 'heart':
            return <Heart {...props} />;
        case 'trending-up':
            return <TrendingUp {...props} />;
        default:
            return <PiggyBank {...props} />;
    }
}

export default function Saveora() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<SaveoraTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [toast, setToast] = useState('');

    const [goals, setGoals] = useState<SavingsGoalRow[]>([]);
    const [transactions, setTransactions] = useState<SavingsTransactionRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Goal interactions
    const [editingGoal, setEditingGoal] = useState<SavingsGoalRow | null>(null);
    const [detailGoalId, setDetailGoalId] = useState<string | null>(null);
    const [preselectedGoalId, setPreselectedGoalId] = useState<string | undefined>(undefined);
    const [deletingGoal, setDeletingGoal] = useState<SavingsGoalRow | null>(null);

    // My Goals filter & sort
    const [goalStatusFilter, setGoalStatusFilter] = useState<
        'all' | 'active' | 'completed' | 'paused' | 'cancelled'
    >('all');
    const [goalSort, setGoalSort] = useState<
        'recent' | 'target' | 'progress' | 'date' | 'priority'
    >('recent');

    // History filters & pagination
    const [historySearch, setHistorySearch] = useState('');
    const [historyGoalFilter, setHistoryGoalFilter] = useState('all');
    const [historyTypeFilter, setHistoryTypeFilter] = useState<
        'all' | 'contribution' | 'withdrawal'
    >('all');
    const [historyFrom, setHistoryFrom] = useState('');
    const [historyTo, setHistoryTo] = useState('');
    const [historySortDir, setHistorySortDir] = useState<'desc' | 'asc'>('desc');
    const [historyPage, setHistoryPage] = useState(1);
    const [viewingTx, setViewingTx] = useState<SavingsTransactionRow | null>(null);

    // Analytics period
    const [analyticsPeriod, setAnalyticsPeriod] = useState<SaveoraTrendPeriod>('6m');
    const [customStart, setCustomStart] = useState('');
    const [customEnd, setCustomEnd] = useState('');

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

            const [svRes, dashRes] = await Promise.all([
                fetchSaveoraData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (svRes.error) {
                setError(svRes.error);
            } else {
                setGoals(svRes.goals);
                setTransactions(svRes.transactions);
                setAccounts(svRes.accounts);
                setTablesMissing(svRes.tablesMissing);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load Saveora data. Please try again.');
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
        if (nav === 'saveora') return;
        if (nav === 'custody') {
            navigate('/custody');
            return;
        }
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
    const summary = useMemo(
        () => computeSaveoraSummary(goals, transactions),
        [goals, transactions]
    );

    const availableToSpend = Math.max(0, dashSummary.totalMoney - summary.totalSavings);

    const analytics = useMemo(
        () =>
            computeSavingsAnalytics(
                goals,
                transactions,
                analyticsPeriod,
                customStart,
                customEnd
            ),
        [goals, transactions, analyticsPeriod, customStart, customEnd]
    );

    const activeGoals = useMemo(
        () =>
            goals.filter(
                (g) =>
                    g.status !== 'completed' &&
                    g.status !== 'paused' &&
                    g.status !== 'cancelled' &&
                    !g.completed
            ),
        [goals]
    );

    const filteredSortedGoals = useMemo(() => {
        const list = goals.filter((g) => {
            if (goalStatusFilter === 'active') {
                return g.status === 'not_started' || g.status === 'in_progress';
            }
            if (goalStatusFilter === 'completed') {
                return g.completed || g.status === 'completed';
            }
            if (goalStatusFilter === 'paused') return g.status === 'paused';
            if (goalStatusFilter === 'cancelled') return g.status === 'cancelled';
            return true;
        });

        const priorityWeight: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

        list.sort((a, b) => {
            if (goalSort === 'target') {
                return Number(b.target_amount) - Number(a.target_amount);
            }
            if (goalSort === 'progress') {
                const pa =
                    Number(a.target_amount) > 0
                        ? computeGoalCurrentSavings(a, transactions) /
                          Number(a.target_amount)
                        : 0;
                const pb =
                    Number(b.target_amount) > 0
                        ? computeGoalCurrentSavings(b, transactions) /
                          Number(b.target_amount)
                        : 0;
                return pb - pa;
            }
            if (goalSort === 'date') {
                return (a.target_date || '9999-12-31').localeCompare(
                    b.target_date || '9999-12-31'
                );
            }
            if (goalSort === 'priority') {
                return (
                    (priorityWeight[b.priority] ?? 0) -
                    (priorityWeight[a.priority] ?? 0)
                );
            }
            return b.created_at.localeCompare(a.created_at);
        });

        return list;
    }, [goals, goalStatusFilter, goalSort, transactions]);

    const filteredHistory = useMemo(() => {
        const q = historySearch.trim().toLowerCase();
        const list = transactions.filter((tx) => {
            if (historyGoalFilter !== 'all' && tx.goal_name !== historyGoalFilter) {
                return false;
            }
            if (historyTypeFilter !== 'all' && tx.transaction_type !== historyTypeFilter) {
                return false;
            }
            if (historyFrom && tx.transaction_date < historyFrom) return false;
            if (historyTo && tx.transaction_date > historyTo) return false;
            if (
                q &&
                !tx.goal_name.toLowerCase().includes(q) &&
                !(tx.notes || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });

        list.sort((a, b) => {
            const cmp = Number(a.amount) - Number(b.amount);
            return historySortDir === 'desc' ? -cmp : cmp;
        });

        return list;
    }, [
        transactions,
        historySearch,
        historyGoalFilter,
        historyTypeFilter,
        historyFrom,
        historyTo,
        historySortDir,
    ]);

    const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
    const currentHistoryPage = Math.min(historyPage, totalHistoryPages);
    const pagedHistory = filteredHistory.slice(
        (currentHistoryPage - 1) * PAGE_SIZE,
        currentHistoryPage * PAGE_SIZE
    );

    const detailGoal = detailGoalId
        ? goals.find((g) => g.id === detailGoalId) ?? null
        : null;

    const handlePauseResume = async (goal: SavingsGoalRow) => {
        const isPaused = goal.status === 'paused';
        const saved = computeGoalCurrentSavings(goal, transactions);
        const nextStatus = isPaused
            ? saved >= Number(goal.target_amount)
                ? 'completed'
                : saved > 0
                  ? 'in_progress'
                  : 'not_started'
            : 'paused';

        const { error: updErr } = await updateSavingsGoal(userId, goal.id, {
            status: nextStatus,
        });
        if (updErr) {
            setError(updErr);
            return;
        }
        refreshAll(`Goal "${goal.goal_name}" ${isPaused ? 'resumed' : 'paused'}.`);
    };

    const handleConfirmDeleteGoal = async () => {
        if (!deletingGoal) return;
        const { error: delErr } = await deleteSavingsGoal(userId, deletingGoal.id);
        setDeletingGoal(null);
        if (delErr) {
            setError(delErr);
            return;
        }
        if (detailGoalId === deletingGoal.id) setDetailGoalId(null);
        refreshAll('Goal deleted. Historical savings transactions preserved.');
    };

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="saveora"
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

                <main className="dash-content sv-content">
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">Saveora — Savings &amp; Goals</h2>
                            <p className="sp-page-sub">
                                Reserve funds for your goals and track progress without
                                double-counting balances.
                            </p>
                        </div>

                        <div className="sp-quick-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => {
                                    setEditingGoal(null);
                                    setDetailGoalId(null);
                                    setActiveTab('create');
                                }}
                            >
                                <Plus size={15} />
                                <span>Create Goal</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => {
                                    setDetailGoalId(null);
                                    setPreselectedGoalId(undefined);
                                    setActiveTab('add-savings');
                                }}
                            >
                                <PlusCircle size={15} />
                                <span>Add Savings</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => {
                                    setDetailGoalId(null);
                                    setPreselectedGoalId(undefined);
                                    setActiveTab('withdraw');
                                }}
                            >
                                <MinusCircle size={15} />
                                <span>Withdraw Savings</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => navigate('/calendar')}
                            >
                                <CalendarDays size={15} />
                                <span>Calendar</span>
                            </button>
                        </div>
                    </section>

                    <nav className="sp-tabs" aria-label="Saveora Sections">
                        {SAVEORA_TABS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                className={`sp-tab ${
                                    !detailGoal && activeTab === t.id ? 'active' : ''
                                }`}
                                onClick={() => {
                                    setDetailGoalId(null);
                                    setActiveTab(t.id);
                                }}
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
                                Saveora database tables are not yet created in Supabase. Run{' '}
                                <code>supabase/migrations/20261130_create_saveora_tables.sql</code>{' '}
                                in Supabase SQL Editor to enable saving goals and transactions.
                            </span>
                        </div>
                    )}

                    {detailGoal ? (
                        <SaveoraGoalDetails
                            goal={detailGoal}
                            transactions={transactions}
                            onBack={() => setDetailGoalId(null)}
                            onEdit={(g) => {
                                setDetailGoalId(null);
                                setEditingGoal(g);
                                setActiveTab('create');
                            }}
                            onAddSavings={(gid) => {
                                setDetailGoalId(null);
                                setPreselectedGoalId(gid);
                                setActiveTab('add-savings');
                            }}
                            onWithdraw={(gid) => {
                                setDetailGoalId(null);
                                setPreselectedGoalId(gid);
                                setActiveTab('withdraw');
                            }}
                        />
                    ) : (
                        <>
                            {/* TAB 1: OVERVIEW */}
                            {activeTab === 'overview' && (
                                <>
                                    <section
                                        className="sp-kpi-grid"
                                        aria-label="Savings Summary"
                                    >
                                        <article className="sp-kpi-card navy">
                                            <span>Total Savings</span>
                                            <strong className="in-green-light">
                                                {formatCurrency(summary.totalSavings)}
                                            </strong>
                                            <small>Reserved across goals</small>
                                        </article>
                                        <article className="sp-kpi-card">
                                            <span>Active Goals</span>
                                            <strong>{summary.activeGoalsCount}</strong>
                                            <small>In progress</small>
                                        </article>
                                        <article className="sp-kpi-card">
                                            <span>Completed Goals</span>
                                            <strong className="income">
                                                {summary.completedGoalsCount}
                                            </strong>
                                            <small>Targets reached</small>
                                        </article>
                                        <article className="sp-kpi-card">
                                            <span>Total Target</span>
                                            <strong>{formatCurrency(summary.totalTarget)}</strong>
                                            <small>Combined goal targets</small>
                                        </article>
                                        <article className="sp-kpi-card teal-tint">
                                            <span>This Month Saved</span>
                                            <strong className="teal">
                                                {formatCurrency(summary.thisMonthSaved)}
                                            </strong>
                                            <small>Monthly contributions</small>
                                        </article>
                                        <article className="sp-kpi-card">
                                            <span>Remaining Amount</span>
                                            <strong className="warn">
                                                {formatCurrency(summary.remainingAmount)}
                                            </strong>
                                            <small>To reach all targets</small>
                                        </article>
                                    </section>

                                    {/* A. OVERALL SAVINGS PROGRESS */}
                                    <section className="dash-card">
                                        <div className="dash-card-head">
                                            <h3>Overall Savings Progress</h3>
                                            <strong>{summary.overallProgress}%</strong>
                                        </div>
                                        <div className="sv-overall-meta">
                                            <span>
                                                Saved:{' '}
                                                <b>{formatCurrency(summary.totalSavings)}</b>
                                            </span>
                                            <span>
                                                Combined Target:{' '}
                                                <b>{formatCurrency(summary.totalTarget)}</b>
                                            </span>
                                        </div>
                                        <div className="dash-progress-track">
                                            <div
                                                className="dash-progress-fill teal"
                                                style={{ width: `${summary.overallProgress}%` }}
                                            />
                                        </div>
                                    </section>

                                    {/* B. ACTIVE GOALS + C. RECENT ACTIVITY */}
                                    <section className="sp-two-col">
                                        <article className="dash-card">
                                            <div className="dash-card-head">
                                                <h3>Active Savings Goals</h3>
                                                <button
                                                    type="button"
                                                    className="dash-link-btn"
                                                    onClick={() => setActiveTab('goals')}
                                                >
                                                    View All Goals
                                                </button>
                                            </div>

                                            {loading ? (
                                                <div
                                                    className="dash-skel"
                                                    style={{ height: '140px' }}
                                                />
                                            ) : activeGoals.length === 0 ? (
                                                <div className="dash-empty-box compact">
                                                    No active goals yet. Click &quot;Create
                                                    Goal&quot; to begin.
                                                </div>
                                            ) : (
                                                <div className="sv-mini-goals">
                                                    {activeGoals.slice(0, 4).map((g) => {
                                                        const saved = computeGoalCurrentSavings(
                                                            g,
                                                            transactions
                                                        );
                                                        const target = Number(g.target_amount);
                                                        const rem = Math.max(0, target - saved);
                                                        const pct =
                                                            target > 0
                                                                ? Math.min(
                                                                      100,
                                                                      Math.round(
                                                                          (saved / target) * 100
                                                                      )
                                                                  )
                                                                : 0;
                                                        return (
                                                            <div
                                                                key={g.id}
                                                                className="sv-mini-goal"
                                                                onClick={() =>
                                                                    setDetailGoalId(g.id)
                                                                }
                                                            >
                                                                <div className="sv-mini-head">
                                                                    <span className="sv-goal-icon">
                                                                        {renderGoalIcon(g.icon)}
                                                                    </span>
                                                                    <div className="sv-mini-title">
                                                                        <strong>
                                                                            {g.goal_name}
                                                                        </strong>
                                                                        <small>
                                                                            {g.priority} •{' '}
                                                                            {g.target_date
                                                                                ? formatShortDate(
                                                                                      g.target_date
                                                                                  )
                                                                                : 'No deadline'}
                                                                        </small>
                                                                    </div>
                                                                    <strong>{pct}%</strong>
                                                                </div>
                                                                <div className="dash-progress-track">
                                                                    <div
                                                                        className="dash-progress-fill teal"
                                                                        style={{ width: `${pct}%` }}
                                                                    />
                                                                </div>
                                                                <div className="sv-mini-foot">
                                                                    <small>
                                                                        Saved:{' '}
                                                                        {formatCurrency(saved)} /{' '}
                                                                        {formatCurrency(target)}
                                                                    </small>
                                                                    <small>
                                                                        Remaining:{' '}
                                                                        {formatCurrency(rem)}
                                                                    </small>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </article>

                                        <article className="dash-card">
                                            <div className="dash-card-head">
                                                <h3>Recent Savings Activity</h3>
                                                <button
                                                    type="button"
                                                    className="dash-link-btn"
                                                    onClick={() => setActiveTab('history')}
                                                >
                                                    View History
                                                </button>
                                            </div>

                                            {transactions.length === 0 ? (
                                                <div className="dash-empty-box compact">
                                                    No savings contributions or withdrawals yet.
                                                </div>
                                            ) : (
                                                <ul className="cal-event-list">
                                                    {transactions.slice(0, 6).map((tx) => {
                                                        const isContrib =
                                                            tx.transaction_type === 'contribution';
                                                        return (
                                                            <li
                                                                key={tx.id}
                                                                className="cal-event-row"
                                                            >
                                                                <div className="cal-event-info">
                                                                    <strong>{tx.goal_name}</strong>
                                                                    <small>
                                                                        {tx.transaction_type} •{' '}
                                                                        {formatShortDate(
                                                                            tx.transaction_date
                                                                        )}{' '}
                                                                        •{' '}
                                                                        {tx.account_type?.toUpperCase() ||
                                                                            'RESERVE'}
                                                                    </small>
                                                                </div>
                                                                <strong
                                                                    className={
                                                                        isContrib
                                                                            ? 'income'
                                                                            : 'expense'
                                                                    }
                                                                >
                                                                    {isContrib ? '+' : '−'}
                                                                    {formatCurrency(
                                                                        Number(tx.amount)
                                                                    )}
                                                                </strong>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            )}
                                        </article>
                                    </section>
                                </>
                            )}

                            {/* TAB 2: MY GOALS */}
                            {activeTab === 'goals' && (
                                <section className="dash-card">
                                    <div className="dash-card-head dash-card-head-wrap">
                                        <h3>My Savings Goals ({filteredSortedGoals.length})</h3>
                                        <div className="sv-goal-controls">
                                            <select
                                                className="cal-filter-select"
                                                value={goalStatusFilter}
                                                onChange={(e) =>
                                                    setGoalStatusFilter(
                                                        e.target.value as
                                                            | 'all'
                                                            | 'active'
                                                            | 'completed'
                                                            | 'paused'
                                                            | 'cancelled'
                                                    )
                                                }
                                            >
                                                <option value="all">All Goals</option>
                                                <option value="active">Active</option>
                                                <option value="completed">Completed</option>
                                                <option value="paused">Paused</option>
                                                <option value="cancelled">Cancelled</option>
                                            </select>

                                            <select
                                                className="cal-filter-select"
                                                value={goalSort}
                                                onChange={(e) =>
                                                    setGoalSort(
                                                        e.target.value as
                                                            | 'recent'
                                                            | 'target'
                                                            | 'progress'
                                                            | 'date'
                                                            | 'priority'
                                                    )
                                                }
                                            >
                                                <option value="recent">Recently Created</option>
                                                <option value="target">Target Amount</option>
                                                <option value="progress">Progress</option>
                                                <option value="date">Target Date</option>
                                                <option value="priority">Priority</option>
                                            </select>
                                        </div>
                                    </div>

                                    {filteredSortedGoals.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No goals match the selected filter.
                                        </div>
                                    ) : (
                                        <div className="sv-goals-grid">
                                            {filteredSortedGoals.map((g) => {
                                                const saved = computeGoalCurrentSavings(
                                                    g,
                                                    transactions
                                                );
                                                const target = Number(g.target_amount);
                                                const remaining = Math.max(0, target - saved);
                                                const pct =
                                                    target > 0
                                                        ? Math.min(
                                                              100,
                                                              Math.round((saved / target) * 100)
                                                          )
                                                        : 0;
                                                const isPaused = g.status === 'paused';

                                                return (
                                                    <article key={g.id} className="sv-goal-card">
                                                        <div className="sv-goal-card-top">
                                                            <span className="sv-goal-icon">
                                                                {renderGoalIcon(g.icon)}
                                                            </span>
                                                            <div className="sv-mini-title">
                                                                <strong>{g.goal_name}</strong>
                                                                <small>
                                                                    {g.category} • {g.priority}
                                                                </small>
                                                            </div>
                                                            <span
                                                                className={`sv-status-pill ${g.status}`}
                                                            >
                                                                {getGoalStatusLabel(g.status)}
                                                            </span>
                                                        </div>

                                                        <div className="sv-goal-amounts">
                                                            <span>
                                                                Saved:{' '}
                                                                <b>{formatCurrency(saved)}</b>
                                                            </span>
                                                            <span>
                                                                Target:{' '}
                                                                <b>{formatCurrency(target)}</b>
                                                            </span>
                                                        </div>

                                                        <div className="dash-progress-track">
                                                            <div
                                                                className="dash-progress-fill teal"
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </div>

                                                        <div className="sv-goal-amounts">
                                                            <small>
                                                                Remaining:{' '}
                                                                {formatCurrency(remaining)} (
                                                                {pct}%)
                                                            </small>
                                                            <small>
                                                                {g.target_date
                                                                    ? formatShortDate(
                                                                          g.target_date
                                                                      )
                                                                    : 'No target date'}
                                                            </small>
                                                        </div>

                                                        <div className="sv-goal-actions">
                                                            <button
                                                                type="button"
                                                                className="dash-btn-outline sp-xs-btn"
                                                                onClick={() => setDetailGoalId(g.id)}
                                                            >
                                                                <Eye size={12} />
                                                                <span>Details</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="dash-btn-primary sp-xs-btn"
                                                                disabled={
                                                                    isPaused ||
                                                                    g.status === 'cancelled'
                                                                }
                                                                onClick={() => {
                                                                    setPreselectedGoalId(g.id);
                                                                    setActiveTab('add-savings');
                                                                }}
                                                            >
                                                                Add
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="dash-btn-outline sp-xs-btn"
                                                                disabled={saved <= 0}
                                                                onClick={() => {
                                                                    setPreselectedGoalId(g.id);
                                                                    setActiveTab('withdraw');
                                                                }}
                                                            >
                                                                Withdraw
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="dash-btn-outline sp-xs-btn"
                                                                onClick={() => {
                                                                    setEditingGoal(g);
                                                                    setActiveTab('create');
                                                                }}
                                                                title="Edit Goal"
                                                            >
                                                                <Pencil size={12} />
                                                            </button>
                                                            {g.status !== 'completed' &&
                                                                g.status !== 'cancelled' && (
                                                                    <button
                                                                        type="button"
                                                                        className="dash-btn-outline sp-xs-btn"
                                                                        onClick={() =>
                                                                            handlePauseResume(g)
                                                                        }
                                                                        title={
                                                                            isPaused
                                                                                ? 'Resume Goal'
                                                                                : 'Pause Goal'
                                                                        }
                                                                    >
                                                                        {isPaused ? (
                                                                            <PlayCircle size={12} />
                                                                        ) : (
                                                                            <PauseCircle
                                                                                size={12}
                                                                            />
                                                                        )}
                                                                    </button>
                                                                )}
                                                            <button
                                                                type="button"
                                                                className="dash-btn-outline sp-xs-btn"
                                                                onClick={() => setDeletingGoal(g)}
                                                                title="Delete Goal"
                                                            >
                                                                <Trash2 size={12} />
                                                            </button>
                                                        </div>
                                                    </article>
                                                );
                                            })}
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* TAB 3: CREATE / EDIT GOAL */}
                            {activeTab === 'create' && (
                                <SaveoraGoalForm
                                    key={editingGoal?.id ?? 'new-goal'}
                                    userId={userId}
                                    accounts={accounts}
                                    availableToSpend={availableToSpend}
                                    editingGoal={editingGoal}
                                    tablesMissing={tablesMissing}
                                    onSuccess={(msg) => {
                                        setEditingGoal(null);
                                        refreshAll(msg);
                                        setActiveTab('goals');
                                    }}
                                    onCancel={() => {
                                        setEditingGoal(null);
                                        setActiveTab('goals');
                                    }}
                                />
                            )}

                            {/* TAB 4: ADD SAVINGS */}
                            {activeTab === 'add-savings' && (
                                <SaveoraTransferForm
                                    mode="contribution"
                                    userId={userId}
                                    goals={goals}
                                    transactions={transactions}
                                    accounts={accounts}
                                    availableToSpend={availableToSpend}
                                    preselectedGoalId={preselectedGoalId}
                                    tablesMissing={tablesMissing}
                                    onSuccess={(msg) => {
                                        setPreselectedGoalId(undefined);
                                        refreshAll(msg);
                                        setActiveTab('overview');
                                    }}
                                    onCancel={() => setActiveTab('overview')}
                                />
                            )}

                            {/* TAB 5: WITHDRAW SAVINGS */}
                            {activeTab === 'withdraw' && (
                                <SaveoraTransferForm
                                    mode="withdrawal"
                                    userId={userId}
                                    goals={goals}
                                    transactions={transactions}
                                    accounts={accounts}
                                    availableToSpend={availableToSpend}
                                    preselectedGoalId={preselectedGoalId}
                                    tablesMissing={tablesMissing}
                                    onSuccess={(msg) => {
                                        setPreselectedGoalId(undefined);
                                        refreshAll(msg);
                                        setActiveTab('overview');
                                    }}
                                    onCancel={() => setActiveTab('overview')}
                                />
                            )}

                            {/* TAB 6: SAVINGS HISTORY */}
                            {activeTab === 'history' && (
                                <section className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Savings History ({filteredHistory.length})</h3>
                                        <div className="sp-report-actions">
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-sm-btn"
                                                onClick={() =>
                                                    setHistorySortDir((d) =>
                                                        d === 'desc' ? 'asc' : 'desc'
                                                    )
                                                }
                                            >
                                                <ArrowUpDown size={13} />
                                                <span>Amount ({historySortDir})</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-sm-btn"
                                                onClick={() =>
                                                    exportSavingsHistoryToCsv(filteredHistory)
                                                }
                                                disabled={filteredHistory.length === 0}
                                            >
                                                <Download size={13} />
                                                <span>CSV</span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="ln-filters-grid">
                                        <div className="cal-search-box">
                                            <Search size={14} />
                                            <input
                                                type="text"
                                                placeholder="Search goal or notes..."
                                                value={historySearch}
                                                onChange={(e) => {
                                                    setHistorySearch(e.target.value);
                                                    setHistoryPage(1);
                                                }}
                                            />
                                        </div>
                                        <select
                                            className="cal-filter-select"
                                            value={historyGoalFilter}
                                            onChange={(e) => {
                                                setHistoryGoalFilter(e.target.value);
                                                setHistoryPage(1);
                                            }}
                                        >
                                            <option value="all">All Goals</option>
                                            {goals.map((g) => (
                                                <option key={g.id} value={g.goal_name}>
                                                    {g.goal_name}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            className="cal-filter-select"
                                            value={historyTypeFilter}
                                            onChange={(e) => {
                                                setHistoryTypeFilter(
                                                    e.target.value as
                                                        | 'all'
                                                        | 'contribution'
                                                        | 'withdrawal'
                                                );
                                                setHistoryPage(1);
                                            }}
                                        >
                                            <option value="all">All Types</option>
                                            <option value="contribution">Contribution</option>
                                            <option value="withdrawal">Withdrawal</option>
                                        </select>
                                        <label className="sp-date-filter">
                                            <span>From Date</span>
                                            <input
                                                type="date"
                                                value={historyFrom}
                                                onChange={(e) => {
                                                    setHistoryFrom(e.target.value);
                                                    setHistoryPage(1);
                                                }}
                                                aria-label="Savings history from date"
                                            />
                                        </label>
                                        <label className="sp-date-filter">
                                            <span>To Date</span>
                                            <input
                                                type="date"
                                                value={historyTo}
                                                onChange={(e) => {
                                                    setHistoryTo(e.target.value);
                                                    setHistoryPage(1);
                                                }}
                                                aria-label="Savings history to date"
                                            />
                                        </label>
                                    </div>

                                    {pagedHistory.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No savings transactions found.
                                        </div>
                                    ) : (
                                        <>
                                            <div className="dash-table-wrap">
                                                <table className="dash-table">
                                                    <thead>
                                                        <tr>
                                                            <th>Date</th>
                                                            <th>Goal</th>
                                                            <th>Type</th>
                                                            <th className="align-right">Amount</th>
                                                            <th>Account</th>
                                                            <th>Method</th>
                                                            <th>Notes</th>
                                                            <th className="align-right">
                                                                Actions
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {pagedHistory.map((tx) => {
                                                            const isContrib =
                                                                tx.transaction_type ===
                                                                'contribution';
                                                            return (
                                                                <tr key={tx.id}>
                                                                    <td>
                                                                        {formatShortDate(
                                                                            tx.transaction_date
                                                                        )}
                                                                    </td>
                                                                    <td className="tx-name">
                                                                        {tx.goal_name}
                                                                    </td>
                                                                    <td>
                                                                        <span
                                                                            className={`dash-type-pill ${
                                                                                isContrib
                                                                                    ? 'income'
                                                                                    : 'expense'
                                                                            }`}
                                                                        >
                                                                            {tx.transaction_type}
                                                                        </span>
                                                                    </td>
                                                                    <td
                                                                        className={`align-right tx-amt ${
                                                                            isContrib
                                                                                ? 'income'
                                                                                : 'expense'
                                                                        }`}
                                                                    >
                                                                        {isContrib ? '+' : '−'}
                                                                        {formatCurrency(
                                                                            Number(tx.amount)
                                                                        )}
                                                                    </td>
                                                                    <td className="tx-method">
                                                                        {tx.account_type || '—'}
                                                                    </td>
                                                                    <td>
                                                                        {getSaveoraMethodLabel(
                                                                            tx.payment_method
                                                                        )}
                                                                    </td>
                                                                    <td className="sp-desc-cell">
                                                                        {tx.notes || '—'}
                                                                    </td>
                                                                    <td className="align-right">
                                                                        <div className="cal-row-actions">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setViewingTx(tx)
                                                                                }
                                                                                title="Transaction details"
                                                                            >
                                                                                <Eye size={13} />
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>

                                            <div className="sp-pagination">
                                                <small>
                                                    Page {currentHistoryPage} of{' '}
                                                    {totalHistoryPages}
                                                </small>
                                                <div className="sp-page-btns">
                                                    <button
                                                        type="button"
                                                        className="dash-btn-outline sp-xs-btn"
                                                        disabled={currentHistoryPage <= 1}
                                                        onClick={() =>
                                                            setHistoryPage((p) => p - 1)
                                                        }
                                                    >
                                                        Previous
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="dash-btn-outline sp-xs-btn"
                                                        disabled={
                                                            currentHistoryPage >= totalHistoryPages
                                                        }
                                                        onClick={() =>
                                                            setHistoryPage((p) => p + 1)
                                                        }
                                                    >
                                                        Next
                                                    </button>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </section>
                            )}

                            {/* TAB 7: SAVINGS ANALYTICS */}
                            {activeTab === 'analytics' && (
                                <div className="sp-analytics-stack">
                                    <section className="dash-card">
                                        <div className="dash-card-head dash-card-head-wrap">
                                            <span className="dash-icon-title">
                                                <FileText size={16} />
                                                <h3>Savings Analytics</h3>
                                            </span>
                                            <div className="sp-report-actions">
                                                <div className="dash-period-tabs">
                                                    {(
                                                        [
                                                            { id: '7d', label: '7D' },
                                                            { id: '30d', label: '30D' },
                                                            { id: '6m', label: '6M' },
                                                            { id: '12m', label: '12M' },
                                                            { id: 'custom', label: 'Custom' },
                                                        ] as {
                                                            id: SaveoraTrendPeriod;
                                                            label: string;
                                                        }[]
                                                    ).map((p) => (
                                                        <button
                                                            key={p.id}
                                                            type="button"
                                                            className={`dash-period-tab ${
                                                                analyticsPeriod === p.id
                                                                    ? 'active'
                                                                    : ''
                                                            }`}
                                                            onClick={() => setAnalyticsPeriod(p.id)}
                                                        >
                                                            {p.label}
                                                        </button>
                                                    ))}
                                                </div>
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() =>
                                                        exportSavingsHistoryToCsv(transactions)
                                                    }
                                                    disabled={transactions.length === 0}
                                                >
                                                    <Download size={13} />
                                                    <span>CSV</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-primary sp-sm-btn"
                                                    onClick={() => window.print()}
                                                >
                                                    <Printer size={13} />
                                                    <span>PDF</span>
                                                </button>
                                            </div>
                                        </div>

                                        {analyticsPeriod === 'custom' && (
                                            <div className="sp-custom-range">
                                                <label className="sp-date-filter">
                                                    <span>From Date</span>
                                                    <input
                                                        type="date"
                                                        value={customStart}
                                                        onChange={(e) => setCustomStart(e.target.value)}
                                                        aria-label="Analytics custom start date"
                                                    />
                                                </label>
                                                <label className="sp-date-filter">
                                                    <span>To Date</span>
                                                    <input
                                                        type="date"
                                                        value={customEnd}
                                                        onChange={(e) => setCustomEnd(e.target.value)}
                                                        aria-label="Analytics custom end date"
                                                    />
                                                </label>
                                            </div>
                                        )}

                                        <div className="sp-report-grid">
                                            <div className="sp-report-item">
                                                <span>Period Contributions</span>
                                                <strong className="income">
                                                    +{formatCurrency(analytics.monthlyContributions)}
                                                </strong>
                                            </div>
                                            <div className="sp-report-item">
                                                <span>Period Withdrawals</span>
                                                <strong className="expense">
                                                    −{formatCurrency(analytics.monthlyWithdrawals)}
                                                </strong>
                                            </div>
                                            <div className="sp-report-item">
                                                <span>Net Savings Change</span>
                                                <strong>
                                                    {analytics.netSavingsChange >= 0 ? '+' : '−'}
                                                    {formatCurrency(
                                                        Math.abs(analytics.netSavingsChange)
                                                    )}
                                                </strong>
                                            </div>
                                            <div className="sp-report-item">
                                                <span>Goal Completion Rate</span>
                                                <strong>{analytics.goalCompletionRate}%</strong>
                                            </div>
                                            <div className="sp-report-item">
                                                <span>Avg Monthly Contribution</span>
                                                <strong>
                                                    {formatCurrency(
                                                        analytics.averageMonthlyContribution
                                                    )}
                                                </strong>
                                            </div>
                                            <div className="sp-report-item">
                                                <span>Highest Contribution Month</span>
                                                <strong>
                                                    {analytics.highestContributionMonth
                                                        ? `${analytics.highestContributionMonth.label} (${formatCurrency(
                                                              analytics.highestContributionMonth
                                                                  .amount
                                                          )})`
                                                        : 'None'}
                                                </strong>
                                            </div>
                                        </div>
                                    </section>

                                    <section className="sp-two-col">
                                        <article className="dash-card">
                                            <div className="dash-card-head">
                                                <h3>Goal-wise Comparison</h3>
                                            </div>
                                            {goals.length === 0 ? (
                                                <div className="dash-empty-box compact">
                                                    No goals created yet.
                                                </div>
                                            ) : (
                                                <div className="dash-goals-list">
                                                    {goals.map((g) => {
                                                        const saved = computeGoalCurrentSavings(
                                                            g,
                                                            transactions
                                                        );
                                                        const target = Number(g.target_amount);
                                                        const pct =
                                                            target > 0
                                                                ? Math.min(
                                                                      100,
                                                                      Math.round(
                                                                          (saved / target) * 100
                                                                      )
                                                                  )
                                                                : 0;
                                                        return (
                                                            <div
                                                                key={g.id}
                                                                className="dash-goal-item"
                                                            >
                                                                <div className="dash-compare-label">
                                                                    <span>{g.goal_name}</span>
                                                                    <strong>
                                                                        {formatCurrency(saved)} /{' '}
                                                                        {formatCurrency(target)} (
                                                                        {pct}%)
                                                                    </strong>
                                                                </div>
                                                                <div className="dash-progress-track">
                                                                    <div
                                                                        className="dash-progress-fill teal"
                                                                        style={{ width: `${pct}%` }}
                                                                    />
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </article>

                                        <article className="dash-card">
                                            <div className="dash-card-head">
                                                <h3>Category-wise Savings</h3>
                                            </div>
                                            {analytics.categorySavings.length === 0 ? (
                                                <div className="dash-empty-box compact">
                                                    No category savings yet.
                                                </div>
                                            ) : (
                                                <div className="dash-goals-list">
                                                    {analytics.categorySavings.map((c) => (
                                                        <div
                                                            key={c.category}
                                                            className="dash-goal-item"
                                                        >
                                                            <div className="dash-compare-label">
                                                                <span>{c.category}</span>
                                                                <strong>
                                                                    {formatCurrency(c.amount)} (
                                                                    {c.percentage}%)
                                                                </strong>
                                                            </div>
                                                            <div className="dash-progress-track">
                                                                <div
                                                                    className="dash-progress-fill income"
                                                                    style={{
                                                                        width: `${c.percentage}%`,
                                                                    }}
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
                        </>
                    )}
                </main>
            </div>

            {/* TRANSACTION DETAILS MODAL */}
            {viewingTx && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Savings Transaction</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingTx(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="cal-detail-body">
                            <h4>{viewingTx.goal_name}</h4>
                            <p className="cal-detail-amount">
                                Amount:{' '}
                                <b
                                    className={
                                        viewingTx.transaction_type === 'contribution'
                                            ? 'income'
                                            : 'expense'
                                    }
                                >
                                    {viewingTx.transaction_type === 'contribution' ? '+' : '−'}
                                    {formatCurrency(Number(viewingTx.amount))}
                                </b>
                            </p>
                            <p className="cal-detail-date">
                                Type: <b>{viewingTx.transaction_type}</b> • Date:{' '}
                                <b>{formatShortDate(viewingTx.transaction_date)}</b>
                            </p>
                            <p className="cal-detail-date">
                                Account: <b>{viewingTx.account_type?.toUpperCase() || 'Reserve'}</b>{' '}
                                • Method: <b>{getSaveoraMethodLabel(viewingTx.payment_method)}</b>
                            </p>
                            {viewingTx.notes && (
                                <p className="cal-detail-desc">{viewingTx.notes}</p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* DELETE GOAL MODAL */}
            {deletingGoal && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Confirm Delete Goal</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingGoal(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <p className="sp-modal-text">
                            Delete savings goal <b>{deletingGoal.goal_name}</b>? Your historical
                            savings transactions will be preserved.
                        </p>
                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setDeletingGoal(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleConfirmDeleteGoal}
                            >
                                Delete Goal
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
