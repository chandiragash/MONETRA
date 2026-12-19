import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    Archive,
    ArchiveRestore,
    ArrowLeftRight,
    Banknote,
    CheckCircle2,
    Eye,
    HandCoins,
    Landmark,
    Pencil,
    Plus,
    RefreshCw,
    RotateCcw,
    Search,
    ShieldCheck,
    Undo2,
    Users,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import {
    CustodyReceiveForm,
    CustodyReturnForm,
    CustodyTransferCard,
} from '../components/custody/CustodyForms';
import {
    CustodyHoldingsTable,
    CustodyReportsView,
    CustodyTransactionsView,
} from '../components/custody/CustodyTablesAndReports';
import {
    createCustodyPerson,
    fetchCustodyData,
    generateIdempotencyKey,
    getCustodyStatusLabel,
    getCustodyStorageLabel,
    getCustodyTxTypeLabel,
    reverseCustodyTransaction,
    setCustodyPersonArchived,
    updateCustodyPerson,
    type CustodyPersonRow,
    type CustodyTransactionRow,
} from '../services/custodyService';
import { fetchDashboardDataset } from '../services/dashboardService';
import { supabase } from '../services/supabase';
import {
    computeCustodyOverview,
    computePersonSummaries,
    enrichCustodyHoldings,
    type PersonCustodySummary,
} from '../utils/custodyAnalytics';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type AccountRecord,
    type DashboardDataset,
} from '../utils/financialCalculations';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/convert.css';
import '../styles/custody.css';

type CustodyTab =
    | 'overview'
    | 'people'
    | 'receive'
    | 'return'
    | 'holdings'
    | 'history'
    | 'reports';

const CUSTODY_TABS: { id: CustodyTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'people', label: 'People' },
    { id: 'receive', label: 'Receive Money' },
    { id: 'return', label: 'Return Money' },
    { id: 'holdings', label: 'Active Holdings' },
    { id: 'history', label: 'Transaction History' },
    { id: 'reports', label: 'Reports' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
    custodyHoldings: [],
};

export default function Custody() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<CustodyTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [toast, setToast] = useState('');

    const [people, setPeople] = useState<CustodyPersonRow[]>([]);
    const [holdings, setHoldings] = useState<Awaited<ReturnType<typeof fetchCustodyData>>['holdings']>([]);
    const [transactions, setTransactions] = useState<CustodyTransactionRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Quick pre-selections when navigating from cards/rows
    const [preselectPersonId, setPreselectPersonId] = useState<string | undefined>(undefined);
    const [preselectHoldingId, setPreselectHoldingId] = useState<string | undefined>(undefined);
    const [transferModalOpen, setTransferModalOpen] = useState(false);
    const [transferModalHoldingId, setTransferModalHoldingId] = useState<string | undefined>(undefined);

    // People search & modal state
    const [peopleSearch, setPeopleSearch] = useState('');
    const [showArchived, setShowArchived] = useState(false);
    const [personModalOpen, setPersonModalOpen] = useState(false);
    const [editingPerson, setEditingPerson] = useState<CustodyPersonRow | null>(null);
    const [pName, setPName] = useState('');
    const [pPhone, setPPhone] = useState('');
    const [pEmail, setPEmail] = useState('');
    const [pAddress, setPAddress] = useState('');
    const [pNotes, setPNotes] = useState('');
    const [personFormError, setPersonFormError] = useState('');
    const [savingPerson, setSavingPerson] = useState(false);

    const [viewingPersonId, setViewingPersonId] = useState<string | null>(null);
    const [viewingTx, setViewingTx] = useState<CustodyTransactionRow | null>(null);
    const [reversingTx, setReversingTx] = useState<CustodyTransactionRow | null>(null);
    const [reverseReason, setReverseReason] = useState('');
    const [reverseError, setReverseError] = useState('');
    const [reversing, setReversing] = useState(false);
    const [reverseIdemKey, setReverseIdemKey] = useState(() => generateIdempotencyKey());

    const showToast = (msg: string) => {
        setToast(msg);
        window.setTimeout(() => {
            setToast((prev) => (prev === msg ? '' : prev));
        }, 3500);
    };

    const fetchAndApply = useCallback(async (isActive: () => boolean) => {
        try {
            const { data: userData, error: userErr } = await supabase.auth.getUser();
            if (!isActive()) return;

            if (userErr || !userData.user) {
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

            const [csRes, dashRes] = await Promise.all([
                fetchCustodyData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            setPeople(csRes.people);
            setHoldings(csRes.holdings);
            setTransactions(csRes.transactions);
            setAccounts(csRes.accounts);
            setTablesMissing(csRes.tablesMissing);
            setDashDataset(dashRes.dataset);

            if (csRes.error) {
                setError(csRes.error);
            }
        } catch {
            if (isActive()) {
                setError('Failed to load Custody data. Please try again.');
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
        if (nav === 'custody') return;
        if (nav === 'calendar') navigate('/calendar');
        else if (nav === 'spendly') navigate('/spendly');
        else if (nav === 'lendly') navigate('/lendly');
        else if (nav === 'inflow') navigate('/inflow');
        else if (nav === 'saveora') navigate('/saveora');
        else if (nav === 'convert') navigate('/convert');
        else if (nav === 'reports') navigate('/reports');
        else if (nav === 'settings') navigate('/settings');
        else navigate('/dashboard', { state: { section: nav } });
    };

    const dashSummary = useMemo(() => computeFinancialSummary(dashDataset), [dashDataset]);
    const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
    const accountsMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
    const enrichedHoldings = useMemo(
        () => enrichCustodyHoldings(holdings, peopleMap),
        [holdings, peopleMap]
    );
    const openHoldings = useMemo(
        () =>
            enrichedHoldings.filter(
                (h) => h.effectiveStatus !== 'reversed' && h.outstandingAmount > 0
            ),
        [enrichedHoldings]
    );
    const overview = useMemo(
        () => computeCustodyOverview(people, enrichedHoldings, transactions),
        [people, enrichedHoldings, transactions]
    );
    const personSummaries = useMemo(
        () => computePersonSummaries(people, enrichedHoldings, transactions),
        [people, enrichedHoldings, transactions]
    );

    const filteredPersonSummaries = useMemo(() => {
        const q = peopleSearch.trim().toLowerCase();
        return personSummaries.filter((ps) => {
            if (!showArchived && ps.person.is_archived) return false;
            if (q) {
                const hay = [
                    ps.person.name,
                    ps.person.phone || '',
                    ps.person.email || '',
                    ps.person.address || '',
                    ps.person.notes || '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [personSummaries, peopleSearch, showArchived]);

    const viewingPersonSummary: PersonCustodySummary | null = useMemo(
        () => personSummaries.find((p) => p.person.id === viewingPersonId) ?? null,
        [personSummaries, viewingPersonId]
    );

    const physicalCash = accounts
        .filter((a) => a.account_type === 'cash')
        .reduce((s, a) => s + Number(a.balance || 0), 0);
    const physicalBank = accounts
        .filter((a) => a.account_type === 'bank')
        .reduce((s, a) => s + Number(a.balance || 0), 0);

    const openAddPersonModal = () => {
        setEditingPerson(null);
        setPName('');
        setPPhone('');
        setPEmail('');
        setPAddress('');
        setPNotes('');
        setPersonFormError('');
        setPersonModalOpen(true);
    };

    const openEditPersonModal = (person: CustodyPersonRow) => {
        setEditingPerson(person);
        setPName(person.name);
        setPPhone(person.phone || '');
        setPEmail(person.email || '');
        setPAddress(person.address || '');
        setPNotes(person.notes || '');
        setPersonFormError('');
        setPersonModalOpen(true);
    };

    const handleSavePerson = async (e: FormEvent) => {
        e.preventDefault();
        setPersonFormError('');
        if (!pName.trim()) {
            setPersonFormError('Full Name is required.');
            return;
        }
        setSavingPerson(true);

        if (editingPerson) {
            const { error: updErr } = await updateCustodyPerson(userId, editingPerson.id, {
                name: pName,
                phone: pPhone,
                email: pEmail,
                address: pAddress,
                notes: pNotes,
            });
            setSavingPerson(false);
            if (updErr) {
                setPersonFormError(updErr);
                return;
            }
            setPersonModalOpen(false);
            refreshAll(`Updated ${pName.trim()}.`);
        } else {
            const res = await createCustodyPerson(userId, {
                name: pName,
                phone: pPhone,
                email: pEmail,
                address: pAddress,
                notes: pNotes,
            });
            setSavingPerson(false);
            if (res.error) {
                setPersonFormError(res.error);
                return;
            }
            setPersonModalOpen(false);
            refreshAll(`Added person "${pName.trim()}".`);
        }
    };

    const handleToggleArchive = async (person: CustodyPersonRow) => {
        const nextArchived = !person.is_archived;
        const { error: arcErr } = await setCustodyPersonArchived(
            userId,
            person.id,
            nextArchived
        );
        if (arcErr) {
            setError(arcErr);
            return;
        }
        refreshAll(
            nextArchived
                ? `Archived ${person.name}. Historical records remain preserved.`
                : `Restored ${person.name} to active people.`
        );
    };

    const handleConfirmReverse = async (e: FormEvent) => {
        e.preventDefault();
        if (!reversingTx || reversing) return;
        setReverseError('');
        setReversing(true);
        const res = await reverseCustodyTransaction(
            reversingTx.id,
            reverseReason,
            reverseIdemKey
        );
        setReversing(false);
        if (res.error) {
            setReverseError(res.error);
            return;
        }
        setReversingTx(null);
        setReverseReason('');
        setReverseIdemKey(generateIdempotencyKey());
        refreshAll(
            res.duplicate
                ? 'Duplicate reversal prevented.'
                : 'Transaction reversed and account balances reconciled.'
        );
    };

    return (
        <div className="dash-shell">
            <Sidebar
                activeNav="custody"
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

                <main className="dash-content cs-content">
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">Custody — Money Held for Others</h2>
                            <p className="sp-page-sub">
                                Track entrusted money separately from personal income, savings,
                                and spendable funds.
                            </p>
                        </div>
                        <div className="sp-header-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => setActiveTab('receive')}
                            >
                                <Plus size={15} />
                                <span>Receive Money</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('return')}
                            >
                                <Undo2 size={15} />
                                <span>Return Money</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => {
                                    setTransferModalHoldingId(undefined);
                                    setTransferModalOpen(true);
                                }}
                            >
                                <ArrowLeftRight size={15} />
                                <span>Cash ↔ Bank</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={openAddPersonModal}
                            >
                                <Users size={15} />
                                <span>+ Person</span>
                            </button>
                        </div>
                    </section>

                    <nav className="sp-tabs" aria-label="Custody Sections">
                        {CUSTODY_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                className={`sp-tab ${activeTab === tab.id ? 'active' : ''}`}
                                onClick={() => setActiveTab(tab.id)}
                            >
                                {tab.label}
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
                            <span style={{ flex: 1 }}>
                                Custody tables &amp; atomic RPCs are not yet created in Supabase.
                                Run <code>supabase/migrations/20261219_create_custody_tables.sql</code>{' '}
                                in Supabase SQL Editor to enable Custody tracking.
                            </span>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => refreshAll()}
                            >
                                <RefreshCw size={14} />
                                <span>Verify Setup</span>
                            </button>
                        </div>
                    )}

                    {/* TAB 1: OVERVIEW */}
                    {activeTab === 'overview' && (
                        <>
                            <section className="sp-kpi-grid" aria-label="Custody Overview">
                                <article className="sp-kpi-card navy">
                                    <span>Total Money Held</span>
                                    <strong>
                                        {loading ? '—' : formatCurrency(overview.totalMoneyHeld)}
                                    </strong>
                                    <small>Money belonging to others</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Cash Held</span>
                                    <strong>
                                        {loading ? '—' : formatCurrency(overview.cashHeld)}
                                    </strong>
                                    <small>{overview.cashPct}% of total custody</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Bank Held</span>
                                    <strong>
                                        {loading ? '—' : formatCurrency(overview.bankHeld)}
                                    </strong>
                                    <small>{overview.bankPct}% of total custody</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Total People</span>
                                    <strong>{loading ? '—' : overview.totalPeople}</strong>
                                    <small>Active custody contacts</small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Active Holdings</span>
                                    <strong>{loading ? '—' : overview.activeHoldingsCount}</strong>
                                    <small>
                                        {overview.overdueHoldingsCount > 0
                                            ? `${overview.overdueHoldingsCount} overdue`
                                            : 'No overdue holdings'}
                                    </small>
                                </article>
                                <article className="sp-kpi-card teal-tint">
                                    <span>Returned This Month</span>
                                    <strong className="income">
                                        {loading ? '—' : formatCurrency(overview.returnedThisMonth)}
                                    </strong>
                                    <small>Settled &amp; partial returns</small>
                                </article>
                            </section>

                            <section className="sp-two-col">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Cash &amp; Bank Distribution</h3>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => {
                                                setTransferModalHoldingId(undefined);
                                                setTransferModalOpen(true);
                                            }}
                                        >
                                            <ArrowLeftRight size={13} />
                                            <span>Move Cash ↔ Bank</span>
                                        </button>
                                    </div>

                                    <div className="cs-dist-stack">
                                        <div className="cs-dist-bar">
                                            <div
                                                className="cs-dist-cash"
                                                style={{ width: `${overview.cashPct}%` }}
                                                title={`Cash Held: ${overview.cashPct}%`}
                                            />
                                            <div
                                                className="cs-dist-bank"
                                                style={{ width: `${overview.bankPct}%` }}
                                                title={`Bank Held: ${overview.bankPct}%`}
                                            />
                                        </div>

                                        <div className="dash-stat-list">
                                            <div>
                                                <span className="cs-dot-label">
                                                    <Banknote size={14} /> Custody Cash Held
                                                </span>
                                                <strong>
                                                    {formatCurrency(overview.cashHeld)} (
                                                    {overview.cashPct}%)
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="cs-dot-label">
                                                    <Landmark size={14} /> Custody Bank Held
                                                </span>
                                                <strong>
                                                    {formatCurrency(overview.bankHeld)} (
                                                    {overview.bankPct}%)
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Physical Cash vs Custody Cash</span>
                                                <strong>
                                                    {formatCurrency(physicalCash)} vs{' '}
                                                    {formatCurrency(overview.cashHeld)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Physical Bank vs Custody Bank</span>
                                                <strong>
                                                    {formatCurrency(physicalBank)} vs{' '}
                                                    {formatCurrency(overview.bankHeld)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>
                                                    Personal Available Balance (After Custody)
                                                </span>
                                                <strong className="income">
                                                    {formatCurrency(dashSummary.availableToSpend)}
                                                </strong>
                                            </div>
                                        </div>
                                    </div>
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>People-Wise Outstanding</h3>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => setActiveTab('people')}
                                        >
                                            <span>Manage People</span>
                                        </button>
                                    </div>

                                    {personSummaries.filter((p) => p.outstanding > 0).length === 0 ? (
                                        <div className="dash-empty-box compact">
                                            No outstanding custody money held for anyone right now.
                                        </div>
                                    ) : (
                                        <div className="cs-people-list">
                                            {personSummaries
                                                .filter((p) => p.outstanding > 0)
                                                .sort((a, b) => b.outstanding - a.outstanding)
                                                .slice(0, 6)
                                                .map((ps) => (
                                                    <div key={ps.person.id} className="cs-people-item">
                                                        <div>
                                                            <button
                                                                type="button"
                                                                className="cs-person-link"
                                                                onClick={() =>
                                                                    setViewingPersonId(ps.person.id)
                                                                }
                                                            >
                                                                {ps.person.name}
                                                            </button>
                                                            <small>
                                                                Cash:{' '}
                                                                {formatCurrency(ps.cashHeld)} • Bank:{' '}
                                                                {formatCurrency(ps.bankHeld)}
                                                            </small>
                                                        </div>
                                                        <div className="cs-people-right">
                                                            <strong className="warn">
                                                                {formatCurrency(ps.outstanding)}
                                                            </strong>
                                                            <button
                                                                type="button"
                                                                className="dash-btn-outline sp-xs-btn"
                                                                onClick={() => {
                                                                    setPreselectPersonId(
                                                                        ps.person.id
                                                                    );
                                                                    setPreselectHoldingId(undefined);
                                                                    setActiveTab('return');
                                                                }}
                                                            >
                                                                Return
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    )}
                                </article>
                            </section>

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <span className="dash-icon-title">
                                        <HandCoins size={16} />
                                        <h3>Recent Custody Activities</h3>
                                    </span>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => setActiveTab('history')}
                                    >
                                        <span>View Full History</span>
                                    </button>
                                </div>

                                {transactions.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No custody activities recorded yet. Click{' '}
                                        <b>Receive Money</b> to get started.
                                    </div>
                                ) : (
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Date</th>
                                                    <th>Person</th>
                                                    <th>Activity</th>
                                                    <th>Location</th>
                                                    <th>Notes</th>
                                                    <th className="align-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {transactions.slice(0, 7).map((tx) => {
                                                    const pName = tx.person_id
                                                        ? peopleMap.get(tx.person_id)?.name ??
                                                          'Unknown'
                                                        : 'Custody Pool';
                                                    const isRec =
                                                        tx.transaction_type === 'money_received';
                                                    const isRet =
                                                        tx.transaction_type === 'money_returned';
                                                    return (
                                                        <tr key={tx.id}>
                                                            <td>
                                                                {formatShortDate(
                                                                    tx.transaction_date
                                                                )}
                                                            </td>
                                                            <td className="tx-name">{pName}</td>
                                                            <td>
                                                                {getCustodyTxTypeLabel(
                                                                    tx.transaction_type
                                                                )}
                                                                {tx.is_reversed && (
                                                                    <span className="cs-rev-badge">
                                                                        Reversed
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td>
                                                                {getCustodyStorageLabel(
                                                                    tx.storage_location
                                                                )}
                                                            </td>
                                                            <td className="sp-desc-cell">
                                                                {tx.notes || '—'}
                                                            </td>
                                                            <td
                                                                className={`align-right tx-amt ${
                                                                    isRec
                                                                        ? 'income'
                                                                        : isRet
                                                                          ? 'expense'
                                                                          : ''
                                                                }`}
                                                            >
                                                                {isRec ? '+' : isRet ? '−' : ''}
                                                                {formatCurrency(Number(tx.amount))}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </>
                    )}

                    {/* TAB 2: PEOPLE MANAGEMENT */}
                    {activeTab === 'people' && (
                        <section className="dash-card">
                            <div className="dash-card-head dash-card-head-wrap">
                                <h3>Custody People ({filteredPersonSummaries.length})</h3>
                                <div className="sp-header-actions">
                                    <label className="cs-archive-toggle">
                                        <input
                                            type="checkbox"
                                            checked={showArchived}
                                            onChange={(e) => setShowArchived(e.target.checked)}
                                        />
                                        <span>Show Archived</span>
                                    </label>
                                    <button
                                        type="button"
                                        className="dash-btn-primary sp-sm-btn"
                                        onClick={openAddPersonModal}
                                    >
                                        <Plus size={14} />
                                        <span>Add Person</span>
                                    </button>
                                </div>
                            </div>

                            <div className="cal-filter-bar" style={{ marginBottom: 14 }}>
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search name, phone, email, address..."
                                        value={peopleSearch}
                                        onChange={(e) => setPeopleSearch(e.target.value)}
                                    />
                                </div>
                            </div>

                            {filteredPersonSummaries.length === 0 ? (
                                <div className="dash-empty-box">
                                    No custody people match your filter. Add a person to record
                                    entrusted money.
                                </div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap cs-desktop-table">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Name</th>
                                                    <th>Contact</th>
                                                    <th className="align-right">Received</th>
                                                    <th className="align-right">Returned</th>
                                                    <th className="align-right">Outstanding</th>
                                                    <th className="align-right">Cash</th>
                                                    <th className="align-right">Bank</th>
                                                    <th className="align-right">Active</th>
                                                    <th className="align-right">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredPersonSummaries.map((ps) => (
                                                    <tr key={ps.person.id}>
                                                        <td className="tx-name">
                                                            <button
                                                                type="button"
                                                                className="cs-person-link"
                                                                onClick={() =>
                                                                    setViewingPersonId(ps.person.id)
                                                                }
                                                            >
                                                                {ps.person.name}
                                                            </button>
                                                            {ps.person.is_archived && (
                                                                <span className="cs-rev-badge">
                                                                    Archived
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="sp-desc-cell">
                                                            {ps.person.phone ||
                                                                ps.person.email ||
                                                                '—'}
                                                        </td>
                                                        <td className="align-right tx-amt">
                                                            {formatCurrency(ps.totalReceived)}
                                                        </td>
                                                        <td className="align-right tx-amt income">
                                                            {formatCurrency(ps.totalReturned)}
                                                        </td>
                                                        <td className="align-right tx-amt warn">
                                                            {formatCurrency(ps.outstanding)}
                                                        </td>
                                                        <td className="align-right tx-amt">
                                                            {formatCurrency(ps.cashHeld)}
                                                        </td>
                                                        <td className="align-right tx-amt">
                                                            {formatCurrency(ps.bankHeld)}
                                                        </td>
                                                        <td className="align-right">
                                                            {ps.activeHoldingsCount}
                                                        </td>
                                                        <td className="align-right">
                                                            <div className="cal-row-actions">
                                                                <button
                                                                    type="button"
                                                                    title="View Person Details"
                                                                    onClick={() =>
                                                                        setViewingPersonId(
                                                                            ps.person.id
                                                                        )
                                                                    }
                                                                >
                                                                    <Eye size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    title="Edit Person"
                                                                    onClick={() =>
                                                                        openEditPersonModal(
                                                                            ps.person
                                                                        )
                                                                    }
                                                                >
                                                                    <Pencil size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    title={
                                                                        ps.person.is_archived
                                                                            ? 'Restore Person'
                                                                            : 'Archive Person (preserves history)'
                                                                    }
                                                                    onClick={() =>
                                                                        handleToggleArchive(
                                                                            ps.person
                                                                        )
                                                                    }
                                                                >
                                                                    {ps.person.is_archived ? (
                                                                        <ArchiveRestore size={13} />
                                                                    ) : (
                                                                        <Archive size={13} />
                                                                    )}
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <div className="cs-mobile-cards">
                                        {filteredPersonSummaries.map((ps) => (
                                            <div key={ps.person.id} className="cs-mobile-card">
                                                <div className="cs-mobile-top">
                                                    <div>
                                                        <strong>{ps.person.name}</strong>
                                                        <small>
                                                            {ps.person.phone ||
                                                                ps.person.email ||
                                                                'No contact'}
                                                            {ps.person.is_archived
                                                                ? ' • Archived'
                                                                : ''}
                                                        </small>
                                                    </div>
                                                    <strong className="warn">
                                                        {formatCurrency(ps.outstanding)}
                                                    </strong>
                                                </div>
                                                <div className="cs-mobile-stats">
                                                    <div>
                                                        <span>Received</span>
                                                        <strong>
                                                            {formatCurrency(ps.totalReceived)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Returned</span>
                                                        <strong className="income">
                                                            {formatCurrency(ps.totalReturned)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Cash / Bank</span>
                                                        <strong>
                                                            {formatCurrency(ps.cashHeld)} /{' '}
                                                            {formatCurrency(ps.bankHeld)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Active Holdings</span>
                                                        <strong>{ps.activeHoldingsCount}</strong>
                                                    </div>
                                                </div>
                                                <div className="cs-mobile-foot">
                                                    <div className="cs-mobile-actions">
                                                        <button
                                                            type="button"
                                                            className="dash-btn-outline sp-sm-btn"
                                                            onClick={() =>
                                                                setViewingPersonId(ps.person.id)
                                                            }
                                                        >
                                                            Details
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="dash-btn-outline sp-sm-btn"
                                                            onClick={() =>
                                                                openEditPersonModal(ps.person)
                                                            }
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="dash-btn-outline sp-sm-btn"
                                                            onClick={() =>
                                                                handleToggleArchive(ps.person)
                                                            }
                                                        >
                                                            {ps.person.is_archived
                                                                ? 'Restore'
                                                                : 'Archive'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </section>
                    )}

                    {/* TAB 3: RECEIVE MONEY */}
                    {activeTab === 'receive' && (
                        <CustodyReceiveForm
                            key={preselectPersonId ?? 'default'}
                            userId={userId}
                            people={people}
                            accounts={accounts}
                            tablesMissing={tablesMissing}
                            preselectedPersonId={preselectPersonId}
                            onPersonCreated={(p) =>
                                setPeople((prev) =>
                                    [...prev, p].sort((a, b) => a.name.localeCompare(b.name))
                                )
                            }
                            onSuccess={(msg) => {
                                setPreselectPersonId(undefined);
                                refreshAll(msg);
                                setActiveTab('holdings');
                            }}
                        />
                    )}

                    {/* TAB 4: RETURN MONEY & CASH <-> BANK TRANSFERS */}
                    {activeTab === 'return' && (
                        <div className="sp-analytics-stack">
                            <CustodyReturnForm
                                key={`${preselectPersonId ?? 'any'}-${preselectHoldingId ?? 'any'}`}
                                people={people}
                                openHoldings={openHoldings}
                                accounts={accounts}
                                tablesMissing={tablesMissing}
                                preselectedPersonId={preselectPersonId}
                                preselectedHoldingId={preselectHoldingId}
                                onOpenTransfer={(hid) => {
                                    setTransferModalHoldingId(hid);
                                    setTransferModalOpen(true);
                                }}
                                onSuccess={(msg) => {
                                    setPreselectPersonId(undefined);
                                    setPreselectHoldingId(undefined);
                                    refreshAll(msg);
                                    setActiveTab('holdings');
                                }}
                            />

                            <CustodyTransferCard
                                openHoldings={openHoldings}
                                accounts={accounts}
                                totalCustodyCash={overview.cashHeld}
                                totalCustodyBank={overview.bankHeld}
                                tablesMissing={tablesMissing}
                                onSuccess={(msg) => refreshAll(msg)}
                            />
                        </div>
                    )}

                    {/* TAB 5: ACTIVE HOLDINGS */}
                    {activeTab === 'holdings' && (
                        <CustodyHoldingsTable
                            holdings={enrichedHoldings}
                            onReturnHolding={(h) => {
                                setPreselectPersonId(h.person_id);
                                setPreselectHoldingId(h.id);
                                setActiveTab('return');
                            }}
                            onTransferHolding={(h) => {
                                setTransferModalHoldingId(h.id);
                                setTransferModalOpen(true);
                            }}
                            onViewPerson={(pid) => setViewingPersonId(pid)}
                        />
                    )}

                    {/* TAB 6: TRANSACTION HISTORY */}
                    {activeTab === 'history' && (
                        <CustodyTransactionsView
                            transactions={transactions}
                            people={people}
                            accounts={accounts}
                            onViewTx={(tx) => setViewingTx(tx)}
                            onRequestReverse={(tx) => {
                                setReversingTx(tx);
                                setReverseReason('');
                                setReverseError('');
                                setReverseIdemKey(generateIdempotencyKey());
                            }}
                        />
                    )}

                    {/* TAB 7: REPORTS */}
                    {activeTab === 'reports' && (
                        <CustodyReportsView
                            holdings={enrichedHoldings}
                            transactions={transactions}
                            peopleMap={peopleMap}
                        />
                    )}
                </main>
            </div>

            {/* MODAL: ADD / EDIT PERSON */}
            {personModalOpen && (
                <div className="cal-modal-backdrop" onClick={() => setPersonModalOpen(false)}>
                    <div
                        className="cal-modal sp-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <h3>{editingPerson ? 'Edit Person' : 'Add Custody Person'}</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setPersonModalOpen(false)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form className="sp-form" onSubmit={handleSavePerson}>
                            <label>
                                Full Name *
                                <input
                                    type="text"
                                    placeholder="e.g., Arun Kumar"
                                    value={pName}
                                    onChange={(e) => setPName(e.target.value)}
                                    required
                                />
                            </label>
                            <div className="sp-form-grid">
                                <label>
                                    Phone Number (Optional)
                                    <input
                                        type="text"
                                        placeholder="e.g., +91 9876543210"
                                        value={pPhone}
                                        onChange={(e) => setPPhone(e.target.value)}
                                    />
                                </label>
                                <label>
                                    Email (Optional)
                                    <input
                                        type="email"
                                        placeholder="e.g., arun@example.com"
                                        value={pEmail}
                                        onChange={(e) => setPEmail(e.target.value)}
                                    />
                                </label>
                            </div>
                            <label>
                                Address (Optional)
                                <input
                                    type="text"
                                    placeholder="City / Address"
                                    value={pAddress}
                                    onChange={(e) => setPAddress(e.target.value)}
                                />
                            </label>
                            <label>
                                Notes (Optional)
                                <textarea
                                    rows={2}
                                    placeholder="Relationship or arrangement notes..."
                                    value={pNotes}
                                    onChange={(e) => setPNotes(e.target.value)}
                                />
                            </label>

                            {personFormError && (
                                <div className="sp-alert error">{personFormError}</div>
                            )}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setPersonModalOpen(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={savingPerson}
                                >
                                    <CheckCircle2 size={14} />
                                    <span>
                                        {savingPerson
                                            ? 'Saving...'
                                            : editingPerson
                                              ? 'Update Person'
                                              : 'Add Person'}
                                    </span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: PERSON DETAILS */}
            {viewingPersonSummary && (
                <div className="cal-modal-backdrop" onClick={() => setViewingPersonId(null)}>
                    <div
                        className="cal-modal sp-modal cs-detail-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <div>
                                <h3>{viewingPersonSummary.person.name}</h3>
                                <small>
                                    {viewingPersonSummary.person.phone || 'No phone'} •{' '}
                                    {viewingPersonSummary.person.email || 'No email'}
                                </small>
                            </div>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingPersonId(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="cs-person-kpis">
                            <div>
                                <span>Total Received</span>
                                <strong>{formatCurrency(viewingPersonSummary.totalReceived)}</strong>
                            </div>
                            <div>
                                <span>Total Returned</span>
                                <strong className="income">
                                    {formatCurrency(viewingPersonSummary.totalReturned)}
                                </strong>
                            </div>
                            <div>
                                <span>Outstanding</span>
                                <strong className="warn">
                                    {formatCurrency(viewingPersonSummary.outstanding)}
                                </strong>
                            </div>
                            <div>
                                <span>Cash Held</span>
                                <strong>{formatCurrency(viewingPersonSummary.cashHeld)}</strong>
                            </div>
                            <div>
                                <span>Bank Held</span>
                                <strong>{formatCurrency(viewingPersonSummary.bankHeld)}</strong>
                            </div>
                            <div>
                                <span>Active Holdings</span>
                                <strong>{viewingPersonSummary.activeHoldingsCount}</strong>
                            </div>
                        </div>

                        {(viewingPersonSummary.person.address ||
                            viewingPersonSummary.person.notes) && (
                            <p className="sp-modal-text">
                                {viewingPersonSummary.person.address && (
                                    <span>
                                        <b>Address:</b> {viewingPersonSummary.person.address}{' '}
                                    </span>
                                )}
                                {viewingPersonSummary.person.notes && (
                                    <span>
                                        <b>Notes:</b> {viewingPersonSummary.person.notes}
                                    </span>
                                )}
                            </p>
                        )}

                        <h4 className="cs-modal-subhead">
                            Holdings ({viewingPersonSummary.holdings.length})
                        </h4>
                        {viewingPersonSummary.holdings.length === 0 ? (
                            <div className="dash-empty-box compact">No holdings yet.</div>
                        ) : (
                            <div className="cs-modal-list">
                                {viewingPersonSummary.holdings.map((h) => (
                                    <div key={h.id} className="cs-modal-row">
                                        <div>
                                            <strong>
                                                {h.purpose || 'Safe-keeping'} (
                                                {getCustodyStatusLabel(h.effectiveStatus)})
                                            </strong>
                                            <small>
                                                {formatShortDate(h.received_date)} • Orig:{' '}
                                                {formatCurrency(Number(h.original_amount))} • Ret:{' '}
                                                {formatCurrency(Number(h.returned_amount))} • Cash:{' '}
                                                {formatCurrency(Number(h.cash_held))} • Bank:{' '}
                                                {formatCurrency(Number(h.bank_held))}
                                            </small>
                                        </div>
                                        <strong className="warn">
                                            {formatCurrency(h.outstandingAmount)}
                                        </strong>
                                    </div>
                                ))}
                            </div>
                        )}

                        <h4 className="cs-modal-subhead" style={{ marginTop: 12 }}>
                            Transaction History ({viewingPersonSummary.transactions.length})
                        </h4>
                        {viewingPersonSummary.transactions.length === 0 ? (
                            <div className="dash-empty-box compact">No transactions yet.</div>
                        ) : (
                            <div className="cs-modal-list">
                                {viewingPersonSummary.transactions.slice(0, 12).map((tx) => (
                                    <div key={tx.id} className="cs-modal-row">
                                        <div>
                                            <strong>
                                                {getCustodyTxTypeLabel(tx.transaction_type)}
                                                {tx.is_reversed ? ' (Reversed)' : ''}
                                            </strong>
                                            <small>
                                                {formatShortDate(tx.transaction_date)} •{' '}
                                                {getCustodyStorageLabel(tx.storage_location)}
                                                {tx.notes ? ` • ${tx.notes}` : ''}
                                            </small>
                                        </div>
                                        <strong>{formatCurrency(Number(tx.amount))}</strong>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="cal-modal-actions" style={{ marginTop: 14 }}>
                            {!viewingPersonSummary.person.is_archived && (
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={() => {
                                        setPreselectPersonId(viewingPersonSummary.person.id);
                                        setViewingPersonId(null);
                                        setActiveTab('receive');
                                    }}
                                >
                                    Receive Money
                                </button>
                            )}
                            {viewingPersonSummary.outstanding > 0 && (
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => {
                                        setPreselectPersonId(viewingPersonSummary.person.id);
                                        setPreselectHoldingId(undefined);
                                        setViewingPersonId(null);
                                        setActiveTab('return');
                                    }}
                                >
                                    Return Money
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: CASH <-> BANK TRANSFER */}
            {transferModalOpen && (
                <div
                    className="cal-modal-backdrop"
                    onClick={() => setTransferModalOpen(false)}
                >
                    <div
                        className="cal-modal sp-modal cs-transfer-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <h3>Custody Cash ↔ Bank Transfer</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setTransferModalOpen(false)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <CustodyTransferCard
                            key={transferModalHoldingId ?? 'pool'}
                            openHoldings={openHoldings}
                            accounts={accounts}
                            totalCustodyCash={overview.cashHeld}
                            totalCustodyBank={overview.bankHeld}
                            tablesMissing={tablesMissing}
                            initialHoldingId={transferModalHoldingId}
                            onSuccess={(msg) => {
                                setTransferModalOpen(false);
                                refreshAll(msg);
                            }}
                        />
                    </div>
                </div>
            )}

            {/* MODAL: TRANSACTION DETAILS */}
            {viewingTx && (
                <div className="cal-modal-backdrop" onClick={() => setViewingTx(null)}>
                    <div
                        className="cal-modal sp-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <h3>Custody Transaction Details</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingTx(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="cal-detail-body">
                            <p className="cal-detail-date">
                                Transaction ID: <code>{viewingTx.id}</code>
                            </p>
                            <p className="cal-detail-date">
                                Person:{' '}
                                <b>
                                    {viewingTx.person_id
                                        ? peopleMap.get(viewingTx.person_id)?.name ?? 'Unknown'
                                        : 'Custody Pool'}
                                </b>{' '}
                                • Type: <b>{getCustodyTxTypeLabel(viewingTx.transaction_type)}</b>
                            </p>
                            <p className="cal-detail-amount">
                                Amount: <b>{formatCurrency(Number(viewingTx.amount))}</b>
                            </p>
                            <p className="cal-detail-date">
                                Storage Location:{' '}
                                <b>{getCustodyStorageLabel(viewingTx.storage_location)}</b> • Date:{' '}
                                <b>{formatShortDate(viewingTx.transaction_date)}</b>
                            </p>
                            <p className="cal-detail-date">
                                Status:{' '}
                                <b>{viewingTx.is_reversed ? 'Reversed' : 'Completed'}</b> •
                                Linked Account:{' '}
                                <b>
                                    {viewingTx.account_id
                                        ? accountsMap.get(viewingTx.account_id)?.account_type ===
                                          'bank'
                                            ? 'Bank Account'
                                            : 'Cash Wallet'
                                        : '—'}
                                </b>
                            </p>
                            {viewingTx.notes && (
                                <p className="cal-detail-desc">{viewingTx.notes}</p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: REVERSE TRANSACTION */}
            {reversingTx && (
                <div className="cal-modal-backdrop" onClick={() => setReversingTx(null)}>
                    <div
                        className="cal-modal sp-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <h3>Reverse Custody Transaction</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setReversingTx(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <p className="sp-modal-text">
                            Reversing{' '}
                            <b>{getCustodyTxTypeLabel(reversingTx.transaction_type)}</b> of{' '}
                            <b>{formatCurrency(Number(reversingTx.amount))}</b> preserves audit
                            history by logging a compensatory reversal entry and restoring affected
                            Cash/Bank balances atomically.
                        </p>

                        <form className="sp-form" onSubmit={handleConfirmReverse}>
                            <label>
                                Reversal Reason (Optional)
                                <input
                                    type="text"
                                    placeholder="e.g., Entered wrong amount or wrong person"
                                    value={reverseReason}
                                    onChange={(e) => setReverseReason(e.target.value)}
                                />
                            </label>

                            {reverseError && <div className="sp-alert error">{reverseError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setReversingTx(null)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={reversing}
                                >
                                    <RotateCcw size={14} />
                                    <span>{reversing ? 'Reversing...' : 'Confirm Reversal'}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {!tablesMissing && people.length === 0 && !loading && activeTab === 'overview' && (
                <div className="cs-helper-footer" style={{ display: 'none' }}>
                    <ShieldCheck size={14} />
                </div>
            )}
        </div>
    );
}
