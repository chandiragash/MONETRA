import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    Archive,
    ArchiveRestore,
    ArrowLeftRight,
    Banknote,
    CalendarClock,
    CheckCircle2,
    Eye,
    HandCoins,
    History,
    Landmark,
    Pencil,
    Plus,
    RefreshCw,
    RotateCcw,
    Search,
    Trash2,
    Undo2,
    Wallet,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import {
    CustodyBorrowForm,
    CustodyRepaymentForm,
} from '../components/custody/CustodyBorrowingForms';
import {
    CustodyReceiveForm,
    CustodyReturnForm,
    CustodyTransferCard,
} from '../components/custody/CustodyForms';
import {
    CustodyHoldingsTable,
    CustodyLoansTable,
    CustodyReportsView,
    CustodyTransactionsView,
} from '../components/custody/CustodyTablesAndReports';
import {
    createCustodyPerson,
    deleteCustodyTransaction,
    editCustodyTransaction,
    fetchCustodyData,
    generateIdempotencyKey,
    getCustodyStatusLabel,
    getCustodyStorageLabel,
    getCustodyTxTypeLabel,
    reverseCustodyTransaction,
    setCustodyPersonArchived,
    updateCustodyPerson,
    type CustodyAuditLogRow,
    type CustodyBorrowedExpenseRow,
    type CustodyHoldingRow,
    type CustodyLoanRow,
    type CustodyPersonRow,
    type CustodyRepaymentRow,
    type CustodyTransactionRow,
} from '../services/custodyService';
import { fetchDashboardDataset } from '../services/dashboardService';
import { supabase } from '../services/supabase';
import {
    buildUnifiedCustodyActivities,
    computeCustodyOverview,
    computePersonSummaries,
    enrichCustodyHoldings,
    enrichCustodyLoans,
    type PersonCustodySummary,
    type UnifiedCustodyActivity,
} from '../utils/custodyAnalytics';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type AccountKind,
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
    | 'held'
    | 'borrowed'
    | 'return'
    | 'repay'
    | 'history'
    | 'reports';

const CUSTODY_TABS: { id: CustodyTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'people', label: 'People' },
    { id: 'held', label: 'Money Held for Others' },
    { id: 'borrowed', label: 'Money Borrowed' },
    { id: 'return', label: 'Return Money' },
    { id: 'repay', label: 'Loan Repayment' },
    { id: 'history', label: 'Transaction History' },
    { id: 'reports', label: 'Reports' },
];

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
    custodyHoldings: [],
    custodyLoans: [],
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
    const [holdings, setHoldings] = useState<CustodyHoldingRow[]>([]);
    const [loans, setLoans] = useState<CustodyLoanRow[]>([]);
    const [repayments, setRepayments] = useState<CustodyRepaymentRow[]>([]);
    const [borrowedExpenses, setBorrowedExpenses] = useState<CustodyBorrowedExpenseRow[]>([]);
    const [transactions, setTransactions] = useState<CustodyTransactionRow[]>([]);
    const [auditLogs, setAuditLogs] = useState<CustodyAuditLogRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // Quick pre-selections when navigating from cards/rows
    const [preselectPersonId, setPreselectPersonId] = useState<string | undefined>(undefined);
    const [preselectHoldingId, setPreselectHoldingId] = useState<string | undefined>(undefined);
    const [preselectLoanId, setPreselectLoanId] = useState<string | undefined>(undefined);
    const [transferModalOpen, setTransferModalOpen] = useState(false);
    const [transferModalHoldingId, setTransferModalHoldingId] = useState<string | undefined>(
        undefined
    );

    // People search, filter & modal state
    const [peopleSearch, setPeopleSearch] = useState('');
    const [peopleActivityFilter, setPeopleActivityFilter] = useState<
        'all' | 'holding' | 'borrowing'
    >('all');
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

    // Edit & Delete Transaction modals
    const [editingActivity, setEditingActivity] = useState<UnifiedCustodyActivity | null>(null);
    const [edPersonId, setEdPersonId] = useState('');
    const [edAmount, setEdAmount] = useState('');
    const [edInterest, setEdInterest] = useState('');
    const [edDate, setEdDate] = useState('');
    const [edLocation, setEdLocation] = useState<AccountKind>('cash');
    const [edAccountId, setEdAccountId] = useState('');
    const [edPurpose, setEdPurpose] = useState('');
    const [edNotes, setEdNotes] = useState('');
    const [edTitle, setEdTitle] = useState('');
    const [edCategory, setEdCategory] = useState('');
    const [edError, setEdError] = useState('');
    const [savingEdit, setSavingEdit] = useState(false);

    const [deletingActivity, setDeletingActivity] = useState<UnifiedCustodyActivity | null>(null);
    const [deleteReason, setDeleteReason] = useState('');
    const [deleteError, setDeleteError] = useState('');
    const [deletingTx, setDeletingTx] = useState(false);

    const showToast = (msg: string) => {
        setToast(msg);
        window.setTimeout(() => {
            setToast((prev) => (prev === msg ? '' : prev));
        }, 3800);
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
            setLoans(csRes.loans);
            setRepayments(csRes.repayments);
            setBorrowedExpenses(csRes.borrowedExpenses);
            setTransactions(csRes.transactions);
            setAuditLogs(csRes.auditLogs);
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
        else if (nav === 'finsight') navigate('/finsight');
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
    const enrichedLoans = useMemo(
        () => enrichCustodyLoans(loans, peopleMap),
        [loans, peopleMap]
    );
    const openHoldings = useMemo(
        () =>
            enrichedHoldings.filter(
                (h) => h.effectiveStatus !== 'reversed' && h.outstandingAmount > 0
            ),
        [enrichedHoldings]
    );
    const openLoans = useMemo(
        () =>
            enrichedLoans.filter(
                (l) =>
                    l.effectiveStatus !== 'reversed' &&
                    (l.outstandingPrincipal > 0 || l.remainingExplicitInterest > 0)
            ),
        [enrichedLoans]
    );
    const loansMap = useMemo(
        () => new Map(enrichedLoans.map((l) => [l.id, l])),
        [enrichedLoans]
    );
    const unifiedActivities = useMemo(
        () =>
            buildUnifiedCustodyActivities(
                transactions,
                borrowedExpenses,
                loansMap,
                peopleMap,
                accountsMap
            ),
        [transactions, borrowedExpenses, loansMap, peopleMap, accountsMap]
    );
    const overview = useMemo(
        () =>
            computeCustodyOverview(
                people,
                enrichedHoldings,
                enrichedLoans,
                repayments,
                transactions
            ),
        [people, enrichedHoldings, enrichedLoans, repayments, transactions]
    );
    const personSummaries = useMemo(
        () =>
            computePersonSummaries(
                people,
                enrichedHoldings,
                enrichedLoans,
                unifiedActivities
            ),
        [people, enrichedHoldings, enrichedLoans, unifiedActivities]
    );

    const upcomingDeadlines = useMemo(() => {
        const items: {
            id: string;
            kind: 'holding' | 'loan';
            personId: string;
            personName: string;
            purpose: string;
            date: string;
            amount: number;
            isOverdue: boolean;
        }[] = [];

        for (const h of openHoldings) {
            if (!h.expected_return_date) continue;
            items.push({
                id: `h-${h.id}`,
                kind: 'holding',
                personId: h.person_id,
                personName: h.personName,
                purpose: h.purpose || 'Safekeeping return',
                date: h.expected_return_date,
                amount: h.outstandingAmount,
                isOverdue: h.effectiveStatus === 'overdue',
            });
        }

        for (const l of openLoans) {
            if (!l.expected_repayment_date || l.outstandingPrincipal <= 0) continue;
            items.push({
                id: `l-${l.id}`,
                kind: 'loan',
                personId: l.person_id,
                personName: l.personName,
                purpose: l.purpose || 'Loan repayment',
                date: l.expected_repayment_date,
                amount: l.outstandingPrincipal,
                isOverdue: l.effectiveStatus === 'overdue',
            });
        }

        return items.sort((a, b) => a.date.localeCompare(b.date));
    }, [openHoldings, openLoans]);

    const filteredPersonSummaries = useMemo(() => {
        const q = peopleSearch.trim().toLowerCase();
        return personSummaries.filter((ps) => {
            if (!showArchived && ps.person.is_archived) return false;
            if (peopleActivityFilter === 'holding' && ps.totalReceived <= 0) return false;
            if (peopleActivityFilter === 'borrowing' && ps.totalBorrowed <= 0) return false;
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
    }, [personSummaries, peopleSearch, peopleActivityFilter, showArchived]);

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
                : 'Transaction reversed and balances reconciled.'
        );
    };

    const openEditActivity = (act: UnifiedCustodyActivity) => {
        setEditingActivity(act);
        setEdError('');
        setEdDate(act.date || new Date().toISOString().slice(0, 10));
        setEdAmount(String(act.amount));

        if (act.sourceKind === 'spendly_borrowed' && act.rawExpense) {
            const exp = act.rawExpense;
            setEdTitle(exp.title);
            setEdCategory(exp.category);
            setEdLocation(exp.account_type === 'bank' ? 'bank' : 'cash');
            setEdNotes(exp.description || '');
            setEdPersonId('');
            setEdInterest('');
            setEdAccountId('');
            setEdPurpose('');
            return;
        }

        const raw = act.rawTx;
        if (!raw) return;

        setEdPersonId(raw.person_id || '');
        setEdLocation(raw.storage_location === 'bank' ? 'bank' : 'cash');
        setEdAccountId(raw.account_id || '');
        setEdNotes(raw.notes || '');
        setEdTitle('');
        setEdCategory('');

        if (raw.transaction_type === 'money_received' && raw.holding_id) {
            const h = holdings.find((item) => item.id === raw.holding_id);
            setEdPurpose(h?.purpose || '');
            setEdInterest('');
        } else if (raw.transaction_type === 'money_borrowed' && raw.loan_id) {
            const l = loans.find((item) => item.id === raw.loan_id);
            setEdPurpose(l?.purpose || '');
            setEdInterest('');
        } else if (raw.transaction_type === 'loan_repayment' && raw.repayment_id) {
            const r = repayments.find((item) => item.id === raw.repayment_id);
            setEdInterest(r ? String(Number(r.interest_paid || 0)) : '0');
            setEdPurpose('');
        } else {
            setEdPurpose('');
            setEdInterest('');
        }
    };

    const handleSaveEditActivity = async (e: FormEvent) => {
        e.preventDefault();
        if (!editingActivity || savingEdit) return;
        setEdError('');

        const parsedAmt = Number(edAmount);
        const parsedInt = edInterest.trim() ? Number(edInterest) : 0;

        if (editingActivity.txType === 'loan_repayment') {
            if (!Number.isFinite(parsedAmt) || parsedAmt < 0 || !Number.isFinite(parsedInt) || parsedInt < 0 || parsedAmt + parsedInt <= 0) {
                setEdError('Enter a valid positive principal and/or interest payment.');
                return;
            }
        } else if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
            setEdError('Amount must be greater than zero.');
            return;
        }

        if (!edDate) {
            setEdError('Date is required.');
            return;
        }

        setSavingEdit(true);
        const bankAcctId =
            edLocation === 'bank'
                ? edAccountId || accounts.find((a) => a.account_type === 'bank')?.id || null
                : accounts.find((a) => a.account_type === 'cash')?.id || null;

        const isMoneyHeldType =
            editingActivity.txType === 'money_received' ||
            editingActivity.txType === 'money_returned' ||
            editingActivity.txType === 'cash_to_bank' ||
            editingActivity.txType === 'bank_to_cash';

        const res = await editCustodyTransaction({
            transactionId: editingActivity.originalId,
            sourceKind: editingActivity.sourceKind,
            personId: edPersonId || null,
            amount: parsedAmt,
            interestPaid:
                editingActivity.txType === 'loan_repayment' ? parsedInt : undefined,
            date: edDate,
            storageLocation:
                editingActivity.txType === 'cash_to_bank' ||
                editingActivity.txType === 'bank_to_cash'
                    ? undefined
                    : edLocation,
            accountId: isMoneyHeldType ? null : bankAcctId,
            purpose:
                editingActivity.txType === 'money_received' ||
                editingActivity.txType === 'money_borrowed'
                    ? edPurpose
                    : null,
            notes: edNotes,
            title:
                editingActivity.sourceKind === 'spendly_borrowed' ? edTitle : null,
            category:
                editingActivity.sourceKind === 'spendly_borrowed' ? edCategory : null,
        });
        setSavingEdit(false);

        if (res.error) {
            setEdError(res.error);
            return;
        }

        setEditingActivity(null);
        refreshAll('Updated transaction and recalculated balances atomically.');
    };

    const handleConfirmDeleteActivity = async (e: FormEvent) => {
        e.preventDefault();
        if (!deletingActivity || deletingTx) return;
        setDeleteError('');
        setDeletingTx(true);

        const res = await deleteCustodyTransaction(
            deletingActivity.originalId,
            deletingActivity.sourceKind,
            deleteReason
        );
        setDeletingTx(false);

        if (res.error) {
            setDeleteError(res.error);
            return;
        }

        setDeletingActivity(null);
        setDeleteReason('');
        refreshAll('Transaction deleted and all affected balances updated.');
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
                            <h2 className="sp-page-title">Custody</h2>
                            <p className="sp-page-sub cs-tagline">
                                MANAGE WHAT YOU OWE. TRACK WHAT YOU HOLD.
                            </p>
                        </div>
                        <div className="sp-header-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => setActiveTab('held')}
                            >
                                <Plus size={15} />
                                <span>Receive Money to Keep</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('borrowed')}
                            >
                                <HandCoins size={15} />
                                <span>Borrow Money</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('return')}
                            >
                                <Undo2 size={15} />
                                <span>Return Held</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('repay')}
                            >
                                <Wallet size={15} />
                                <span>Repay Loan</span>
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
                                Custody tables &amp; borrowing RPCs are not yet up to date in
                                Supabase. Run{' '}
                                <code>
                                    supabase/migrations/20261219_upgrade_custody_borrowing_and_integrations.sql
                                </code>{' '}
                                in Supabase SQL Editor.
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
                                    <span>Total Money Held for Others</span>
                                    <strong>
                                        {loading ? '—' : formatCurrency(overview.totalMoneyHeld)}
                                    </strong>
                                    <small>
                                        Cash {formatCurrency(overview.cashHeld)} • Bank{' '}
                                        {formatCurrency(overview.bankHeld)}
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Money Borrowed Outstanding</span>
                                    <strong className="expense">
                                        {loading
                                            ? '—'
                                            : formatCurrency(overview.totalMoneyBorrowedOutstanding)}
                                    </strong>
                                    <small>
                                        {overview.activeLoansCount} active loan(s) •{' '}
                                        {formatCurrency(overview.totalBorrowedSpent)} spent
                                    </small>
                                </article>
                                <article className="sp-kpi-card teal-tint">
                                    <span>Total Amount Returned</span>
                                    <strong className="income">
                                        {loading ? '—' : formatCurrency(overview.totalReturned)}
                                    </strong>
                                    <small>
                                        Cash {formatCurrency(overview.returnedCash)} • Bank{' '}
                                        {formatCurrency(overview.returnedBank)}
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Total Loan Repaid</span>
                                    <strong className="income">
                                        {loading ? '—' : formatCurrency(overview.totalLoanRepaid)}
                                    </strong>
                                    <small>
                                        Cash {formatCurrency(overview.repaidCash)} • Bank{' '}
                                        {formatCurrency(overview.repaidBank)}
                                        {overview.totalInterestPaid > 0
                                            ? ` • Int. ${formatCurrency(overview.totalInterestPaid)}`
                                            : ''}
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Active People</span>
                                    <strong>{loading ? '—' : overview.activePeopleCount}</strong>
                                    <small>
                                        {overview.activeHoldingsCount} held •{' '}
                                        {overview.activeLoansCount} borrowed
                                    </small>
                                </article>
                                <article className="sp-kpi-card">
                                    <span>Overdue Amount</span>
                                    <strong
                                        className={overview.overdueAmount > 0 ? 'expense' : ''}
                                    >
                                        {loading ? '—' : formatCurrency(overview.overdueAmount)}
                                    </strong>
                                    <small>
                                        {overview.overdueHoldingsCount} held •{' '}
                                        {overview.overdueLoansCount} loan(s) overdue
                                    </small>
                                </article>
                            </section>

                            <section className="sp-two-col">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Money Held — Separate Custody Balance</h3>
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
                                                style={{ width: `${overview.cashHeldPct}%` }}
                                                title={`Cash Held: ${overview.cashHeldPct}%`}
                                            />
                                            <div
                                                className="cs-dist-bank"
                                                style={{ width: `${overview.bankHeldPct}%` }}
                                                title={`Bank Held: ${overview.bankHeldPct}%`}
                                            />
                                        </div>

                                        <div className="dash-stat-list">
                                            <div>
                                                <span>Total Money Held for Others</span>
                                                <strong className="warn">
                                                    {formatCurrency(overview.totalMoneyHeld)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="cs-dot-label">
                                                    <Banknote size={14} /> Cash Held for Others
                                                </span>
                                                <strong>
                                                    {formatCurrency(overview.cashHeld)} (
                                                    {overview.cashHeldPct}%)
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="cs-dot-label">
                                                    <Landmark size={14} /> Bank Held for Others
                                                </span>
                                                <strong>
                                                    {formatCurrency(overview.bankHeld)} (
                                                    {overview.bankHeldPct}%)
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Amount Returned</span>
                                                <strong className="income">
                                                    {formatCurrency(overview.totalReturned)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Remaining Amount to Return</span>
                                                <strong className="warn">
                                                    {formatCurrency(overview.totalMoneyHeld)}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Personal Cash / Bank (Separate)</span>
                                                <strong>
                                                    {formatCurrency(physicalCash)} /{' '}
                                                    {formatCurrency(physicalBank)}
                                                </strong>
                                            </div>
                                        </div>
                                    </div>
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Money Borrowed &amp; Net Personal Standing</h3>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => setActiveTab('borrowed')}
                                        >
                                            <span>Manage Loans</span>
                                        </button>
                                    </div>

                                    <div className="dash-stat-list">
                                        <div>
                                            <span>Borrowed Received (Cash / Bank)</span>
                                            <strong>
                                                {formatCurrency(overview.borrowedReceivedCash)} /{' '}
                                                {formatCurrency(overview.borrowedReceivedBank)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Borrowed Outstanding (Cash / Bank)</span>
                                            <strong className="expense">
                                                {formatCurrency(overview.borrowedCashOutstanding)} /{' '}
                                                {formatCurrency(overview.borrowedBankOutstanding)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Borrowed Funds Spent (Spendly)</span>
                                            <strong>
                                                {formatCurrency(overview.totalBorrowedSpent)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Available to Spend (Personal + Borrowed)</span>
                                            <strong className="income">
                                                {formatCurrency(dashSummary.availableToSpend)}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Net Personal Money (After Debt)</span>
                                            <strong
                                                className={
                                                    dashSummary.netPersonalMoney < 0
                                                        ? 'expense'
                                                        : 'income'
                                                }
                                            >
                                                {formatCurrency(dashSummary.netPersonalMoney)}
                                            </strong>
                                        </div>
                                    </div>
                                </article>
                            </section>

                            <section className="sp-two-col">
                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <h3>Person-Wise Outstanding Balances</h3>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => setActiveTab('people')}
                                        >
                                            <span>All People</span>
                                        </button>
                                    </div>

                                    {personSummaries.filter(
                                        (p) => p.outstandingHeld > 0 || p.outstandingBorrowed > 0
                                    ).length === 0 ? (
                                        <div className="dash-empty-box compact">
                                            No outstanding held funds or borrowed loans right now.
                                        </div>
                                    ) : (
                                        <div className="cs-people-list">
                                            {personSummaries
                                                .filter(
                                                    (p) =>
                                                        p.outstandingHeld > 0 ||
                                                        p.outstandingBorrowed > 0
                                                )
                                                .sort(
                                                    (a, b) =>
                                                        b.outstandingHeld +
                                                        b.outstandingBorrowed -
                                                        (a.outstandingHeld + a.outstandingBorrowed)
                                                )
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
                                                                {ps.outstandingHeld > 0
                                                                    ? `Held: ${formatCurrency(
                                                                          ps.outstandingHeld
                                                                      )}`
                                                                    : ''}
                                                                {ps.outstandingHeld > 0 &&
                                                                ps.outstandingBorrowed > 0
                                                                    ? ' • '
                                                                    : ''}
                                                                {ps.outstandingBorrowed > 0
                                                                    ? `Loan Owed: ${formatCurrency(
                                                                          ps.outstandingBorrowed
                                                                      )}`
                                                                    : ''}
                                                            </small>
                                                        </div>
                                                        <div className="cs-people-right">
                                                            {ps.outstandingHeld > 0 && (
                                                                <button
                                                                    type="button"
                                                                    className="dash-btn-outline sp-xs-btn"
                                                                    onClick={() => {
                                                                        setPreselectPersonId(
                                                                            ps.person.id
                                                                        );
                                                                        setPreselectHoldingId(
                                                                            undefined
                                                                        );
                                                                        setActiveTab('return');
                                                                    }}
                                                                >
                                                                    Return
                                                                </button>
                                                            )}
                                                            {ps.outstandingBorrowed > 0 && (
                                                                <button
                                                                    type="button"
                                                                    className="dash-btn-outline sp-xs-btn"
                                                                    onClick={() => {
                                                                        setPreselectPersonId(
                                                                            ps.person.id
                                                                        );
                                                                        setPreselectLoanId(
                                                                            undefined
                                                                        );
                                                                        setActiveTab('repay');
                                                                    }}
                                                                >
                                                                    Repay
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    )}
                                </article>

                                <article className="dash-card">
                                    <div className="dash-card-head">
                                        <span className="dash-icon-title">
                                            <CalendarClock size={16} />
                                            <h3>Upcoming Collection &amp; Repayment Dates</h3>
                                        </span>
                                        <button
                                            type="button"
                                            className="dash-link-btn"
                                            onClick={() => navigate('/calendar')}
                                        >
                                            <span>Open Calendar</span>
                                        </button>
                                    </div>

                                    {upcomingDeadlines.length === 0 ? (
                                        <div className="dash-empty-box compact">
                                            No scheduled collection or loan repayment dates set.
                                        </div>
                                    ) : (
                                        <div className="cs-people-list">
                                            {upcomingDeadlines.slice(0, 6).map((item) => (
                                                <div key={item.id} className="cs-people-item">
                                                    <div>
                                                        <strong>
                                                            {item.personName} —{' '}
                                                            {item.kind === 'holding'
                                                                ? 'Return Held'
                                                                : 'Repay Loan'}
                                                        </strong>
                                                        <small>
                                                            {formatShortDate(item.date)} •{' '}
                                                            {item.purpose}
                                                            {item.isOverdue ? ' • Overdue' : ''}
                                                        </small>
                                                    </div>
                                                    <div className="cs-people-right">
                                                        <strong
                                                            className={
                                                                item.isOverdue ? 'expense' : 'warn'
                                                            }
                                                        >
                                                            {formatCurrency(item.amount)}
                                                        </strong>
                                                        <button
                                                            type="button"
                                                            className="dash-btn-outline sp-xs-btn"
                                                            onClick={() => {
                                                                setPreselectPersonId(item.personId);
                                                                setActiveTab(
                                                                    item.kind === 'holding'
                                                                        ? 'return'
                                                                        : 'repay'
                                                                );
                                                            }}
                                                        >
                                                            {item.kind === 'holding'
                                                                ? 'Return'
                                                                : 'Repay'}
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
                                        <h3>Recent Custody &amp; Borrowing Transactions</h3>
                                    </span>
                                    <button
                                        type="button"
                                        className="dash-link-btn"
                                        onClick={() => setActiveTab('history')}
                                    >
                                        <span>View Full History</span>
                                    </button>
                                </div>

                                {unifiedActivities.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No Custody or Borrowing transactions recorded yet.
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
                                                {unifiedActivities.slice(0, 7).map((a) => {
                                                    const isIn =
                                                        a.txType === 'money_received' ||
                                                        a.txType === 'money_borrowed';
                                                    const isOut =
                                                        a.txType === 'money_returned' ||
                                                        a.txType === 'loan_repayment' ||
                                                        a.txType === 'borrowed_spending' ||
                                                        a.txType === 'interest_payment';
                                                    return (
                                                        <tr key={a.id}>
                                                            <td>{formatShortDate(a.date)}</td>
                                                            <td className="tx-name">{a.personName}</td>
                                                            <td>
                                                                {a.typeLabel}
                                                                {a.isReversed && (
                                                                    <span className="cs-rev-badge">
                                                                        Reversed
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td>{a.storageLabel}</td>
                                                            <td className="sp-desc-cell">
                                                                {a.notes || '—'}
                                                            </td>
                                                            <td
                                                                className={`align-right tx-amt ${
                                                                    isIn
                                                                        ? 'income'
                                                                        : isOut
                                                                          ? 'expense'
                                                                          : ''
                                                                }`}
                                                            >
                                                                {isIn ? '+' : isOut ? '−' : ''}
                                                                {formatCurrency(a.amount)}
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

                            <div className="cs-filter-row">
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search name, phone, email, address..."
                                        value={peopleSearch}
                                        onChange={(e) => setPeopleSearch(e.target.value)}
                                    />
                                </div>

                                <select
                                    className="cal-filter-select"
                                    value={peopleActivityFilter}
                                    onChange={(e) =>
                                        setPeopleActivityFilter(
                                            e.target.value as 'all' | 'holding' | 'borrowing'
                                        )
                                    }
                                >
                                    <option value="all">All Activities</option>
                                    <option value="holding">Money Held for Others</option>
                                    <option value="borrowing">Money Borrowed (Lenders)</option>
                                </select>
                            </div>

                            {filteredPersonSummaries.length === 0 ? (
                                <div className="dash-empty-box">
                                    No contacts match your filter. Add a person to track safekeeping
                                    holdings or borrowed loans.
                                </div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap cs-desktop-table">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Name</th>
                                                    <th>Contact</th>
                                                    <th className="align-right">Held Out (Cash/Bank)</th>
                                                    <th className="align-right">Loan Out (Cash/Bank)</th>
                                                    <th className="align-right">Borrowed Spent</th>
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
                                                        <td className="align-right tx-amt warn">
                                                            {formatCurrency(ps.outstandingHeld)}
                                                            <div className="cs-sub-muted">
                                                                {formatCurrency(ps.cashHeld)} /{' '}
                                                                {formatCurrency(ps.bankHeld)}
                                                            </div>
                                                        </td>
                                                        <td className="align-right tx-amt expense">
                                                            {formatCurrency(ps.outstandingBorrowed)}
                                                            <div className="cs-sub-muted">
                                                                Total:{' '}
                                                                {formatCurrency(ps.totalBorrowed)} •
                                                                Repaid:{' '}
                                                                {formatCurrency(ps.totalLoanRepaid)}
                                                            </div>
                                                        </td>
                                                        <td className="align-right tx-amt">
                                                            {formatCurrency(ps.borrowedSpent)}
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
                                                        {formatCurrency(
                                                            ps.outstandingHeld +
                                                                ps.outstandingBorrowed
                                                        )}
                                                    </strong>
                                                </div>
                                                <div className="cs-mobile-stats">
                                                    <div>
                                                        <span>Held Outstanding</span>
                                                        <strong className="warn">
                                                            {formatCurrency(ps.outstandingHeld)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Held Cash / Bank</span>
                                                        <strong>
                                                            {formatCurrency(ps.cashHeld)} /{' '}
                                                            {formatCurrency(ps.bankHeld)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Loan Outstanding</span>
                                                        <strong className="expense">
                                                            {formatCurrency(ps.outstandingBorrowed)}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Borrowed / Spent</span>
                                                        <strong>
                                                            {formatCurrency(ps.totalBorrowed)} /{' '}
                                                            {formatCurrency(ps.borrowedSpent)}
                                                        </strong>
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

                    {/* TAB 3: MONEY HELD FOR OTHERS */}
                    {activeTab === 'held' && (
                        <div className="sp-analytics-stack">
                            <CustodyReceiveForm
                                key={preselectPersonId ?? 'default-held'}
                                userId={userId}
                                people={people}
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
                                }}
                            />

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
                        </div>
                    )}

                    {/* TAB 4: MONEY BORROWED */}
                    {activeTab === 'borrowed' && (
                        <div className="sp-analytics-stack">
                            <CustodyBorrowForm
                                key={preselectPersonId ?? 'default-borrow'}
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
                                }}
                            />

                            <CustodyLoansTable
                                loans={enrichedLoans}
                                onRepayLoan={(l) => {
                                    setPreselectPersonId(l.person_id);
                                    setPreselectLoanId(l.id);
                                    setActiveTab('repay');
                                }}
                                onSpendInSpendly={() => navigate('/spendly')}
                                onViewPerson={(pid) => setViewingPersonId(pid)}
                            />
                        </div>
                    )}

                    {/* TAB 5: RETURN MONEY (HELD FOR OTHERS) & CASH <-> BANK TRANSFERS */}
                    {activeTab === 'return' && (
                        <div className="sp-analytics-stack">
                            <CustodyReturnForm
                                key={`${preselectPersonId ?? 'any'}-${preselectHoldingId ?? 'any'}`}
                                people={people}
                                openHoldings={openHoldings}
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
                                }}
                            />

                            <CustodyTransferCard
                                openHoldings={openHoldings}
                                totalCustodyCash={overview.cashHeld}
                                totalCustodyBank={overview.bankHeld}
                                tablesMissing={tablesMissing}
                                onSuccess={(msg) => refreshAll(msg)}
                            />
                        </div>
                    )}

                    {/* TAB 6: LOAN REPAYMENT */}
                    {activeTab === 'repay' && (
                        <div className="sp-analytics-stack">
                            <CustodyRepaymentForm
                                key={`${preselectPersonId ?? 'any'}-${preselectLoanId ?? 'any'}`}
                                people={people}
                                openLoans={openLoans}
                                accounts={accounts}
                                tablesMissing={tablesMissing}
                                preselectedPersonId={preselectPersonId}
                                preselectedLoanId={preselectLoanId}
                                onSuccess={(msg) => {
                                    setPreselectPersonId(undefined);
                                    setPreselectLoanId(undefined);
                                    refreshAll(msg);
                                }}
                            />

                            <CustodyLoansTable
                                loans={enrichedLoans}
                                onRepayLoan={(l) => {
                                    setPreselectPersonId(l.person_id);
                                    setPreselectLoanId(l.id);
                                }}
                                onSpendInSpendly={() => navigate('/spendly')}
                                onViewPerson={(pid) => setViewingPersonId(pid)}
                            />
                        </div>
                    )}

                    {/* TAB 7: TRANSACTION HISTORY */}
                    {activeTab === 'history' && (
                        <div className="sp-analytics-stack">
                            <CustodyTransactionsView
                                activities={unifiedActivities}
                                people={people}
                                onViewTx={(tx) => setViewingTx(tx)}
                                onEditActivity={openEditActivity}
                                onDeleteActivity={(act) => {
                                    setDeletingActivity(act);
                                    setDeleteReason('');
                                    setDeleteError('');
                                }}
                                onRequestReverse={(tx) => {
                                    setReversingTx(tx);
                                    setReverseReason('');
                                    setReverseError('');
                                    setReverseIdemKey(generateIdempotencyKey());
                                }}
                            />

                            {auditLogs.length > 0 && (
                                <section className="dash-card">
                                    <div className="dash-card-head">
                                        <span className="dash-icon-title">
                                            <History size={16} />
                                            <h3>Recent Corrections &amp; Deletions Audit Trail</h3>
                                        </span>
                                        <small>{auditLogs.length} recent record(s)</small>
                                    </div>
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Action</th>
                                                    <th>Entry Type</th>
                                                    <th>Tx Ref</th>
                                                    <th>Reason / Details</th>
                                                    <th>Timestamp</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {auditLogs.slice(0, 12).map((log) => (
                                                    <tr key={log.id}>
                                                        <td>
                                                            <span
                                                                className={`cs-status-pill ${
                                                                    log.action === 'delete'
                                                                        ? 'overdue'
                                                                        : log.action === 'edit'
                                                                          ? 'partially_returned'
                                                                          : log.action === 'repair'
                                                                            ? 'active'
                                                                            : 'reversed'
                                                                }`}
                                                            >
                                                                {log.action.toUpperCase()}
                                                            </span>
                                                        </td>
                                                        <td>{log.entity_type.replace(/_/g, ' ')}</td>
                                                        <td>
                                                            <code className="cs-id-chip">
                                                                {log.transaction_id
                                                                    .slice(0, 8)
                                                                    .toUpperCase()}
                                                            </code>
                                                        </td>
                                                        <td className="sp-desc-cell">
                                                            {log.reason || 'Recorded correction'}
                                                        </td>
                                                        <td>
                                                            {formatShortDate(
                                                                log.created_at.slice(0, 10)
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </section>
                            )}
                        </div>
                    )}

                    {/* TAB 8: REPORTS */}
                    {activeTab === 'reports' && (
                        <CustodyReportsView
                            holdings={enrichedHoldings}
                            loans={enrichedLoans}
                            activities={unifiedActivities}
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

            {/* MODAL: PERSON DETAILS (HELD + BORROWED + HISTORY) */}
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

                        <h4 className="cs-modal-subhead">Money Held for This Person</h4>
                        <div className="cs-person-kpis">
                            <div>
                                <span>Given to Keep</span>
                                <strong>{formatCurrency(viewingPersonSummary.totalReceived)}</strong>
                            </div>
                            <div>
                                <span>Returned</span>
                                <strong className="income">
                                    {formatCurrency(viewingPersonSummary.totalReturned)}
                                </strong>
                            </div>
                            <div>
                                <span>Outstanding Held</span>
                                <strong className="warn">
                                    {formatCurrency(viewingPersonSummary.outstandingHeld)}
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

                        <h4 className="cs-modal-subhead">Money Borrowed from This Person</h4>
                        <div className="cs-person-kpis">
                            <div>
                                <span>Total Borrowed</span>
                                <strong>{formatCurrency(viewingPersonSummary.totalBorrowed)}</strong>
                            </div>
                            <div>
                                <span>Loan Repaid</span>
                                <strong className="income">
                                    {formatCurrency(viewingPersonSummary.totalLoanRepaid)}
                                </strong>
                            </div>
                            <div>
                                <span>Loan Outstanding</span>
                                <strong className="expense">
                                    {formatCurrency(viewingPersonSummary.outstandingBorrowed)}
                                </strong>
                            </div>
                            <div>
                                <span>Borrowed (Cash / Bank)</span>
                                <strong>
                                    {formatCurrency(viewingPersonSummary.borrowedCashReceived)} /{' '}
                                    {formatCurrency(viewingPersonSummary.borrowedBankReceived)}
                                </strong>
                            </div>
                            <div>
                                <span>Spent (Spendly)</span>
                                <strong>{formatCurrency(viewingPersonSummary.borrowedSpent)}</strong>
                            </div>
                            <div>
                                <span>Interest Paid</span>
                                <strong>{formatCurrency(viewingPersonSummary.interestPaid)}</strong>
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
                            <div className="dash-empty-box compact">No safekeeping holdings.</div>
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
                            Loans ({viewingPersonSummary.loans.length})
                        </h4>
                        {viewingPersonSummary.loans.length === 0 ? (
                            <div className="dash-empty-box compact">No borrowed loans.</div>
                        ) : (
                            <div className="cs-modal-list">
                                {viewingPersonSummary.loans.map((l) => (
                                    <div key={l.id} className="cs-modal-row">
                                        <div>
                                            <strong>
                                                {l.purpose || 'Borrowed loan'} (
                                                {getCustodyStatusLabel(l.effectiveStatus)})
                                            </strong>
                                            <small>
                                                {formatShortDate(l.borrowed_date)} •{' '}
                                                {l.storage_location === 'cash' ? 'Cash' : 'Bank'} •
                                                Borrowed:{' '}
                                                {formatCurrency(Number(l.principal_amount))} •
                                                Spent: {formatCurrency(Number(l.amount_spent))} •
                                                Repaid: {formatCurrency(Number(l.repaid_amount))}
                                            </small>
                                        </div>
                                        <strong className="expense">
                                            {formatCurrency(l.outstandingPrincipal)}
                                        </strong>
                                    </div>
                                ))}
                            </div>
                        )}

                        <h4 className="cs-modal-subhead" style={{ marginTop: 12 }}>
                            Complete History ({viewingPersonSummary.activities.length})
                        </h4>
                        {viewingPersonSummary.activities.length === 0 ? (
                            <div className="dash-empty-box compact">No activities yet.</div>
                        ) : (
                            <div className="cs-modal-list">
                                {viewingPersonSummary.activities.slice(0, 15).map((a) => (
                                    <div key={a.id} className="cs-modal-row">
                                        <div>
                                            <strong>
                                                {a.typeLabel}
                                                {a.isReversed ? ' (Reversed)' : ''}
                                            </strong>
                                            <small>
                                                {formatShortDate(a.date)} • {a.storageLabel}
                                                {a.notes ? ` • ${a.notes}` : ''}
                                            </small>
                                        </div>
                                        <strong>{formatCurrency(a.amount)}</strong>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="cal-modal-actions" style={{ marginTop: 14 }}>
                            {!viewingPersonSummary.person.is_archived && (
                                <>
                                    <button
                                        type="button"
                                        className="dash-btn-primary"
                                        onClick={() => {
                                            setPreselectPersonId(viewingPersonSummary.person.id);
                                            setViewingPersonId(null);
                                            setActiveTab('held');
                                        }}
                                    >
                                        Receive Money
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline"
                                        onClick={() => {
                                            setPreselectPersonId(viewingPersonSummary.person.id);
                                            setViewingPersonId(null);
                                            setActiveTab('borrowed');
                                        }}
                                    >
                                        Borrow Money
                                    </button>
                                </>
                            )}
                            {viewingPersonSummary.outstandingHeld > 0 && (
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
                                    Return Held
                                </button>
                            )}
                            {viewingPersonSummary.outstandingBorrowed > 0 && (
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => {
                                        setPreselectPersonId(viewingPersonSummary.person.id);
                                        setPreselectLoanId(undefined);
                                        setViewingPersonId(null);
                                        setActiveTab('repay');
                                    }}
                                >
                                    Repay Loan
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
                            Cash/Bank balances, holdings, or loans atomically.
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

            {/* MODAL: EDIT TRANSACTION */}
            {editingActivity && (
                <div
                    className="cal-modal-backdrop"
                    onClick={() => setEditingActivity(null)}
                >
                    <div
                        className="cal-modal sp-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <div>
                                <h3>Edit {editingActivity.typeLabel}</h3>
                                <small>
                                    {editingActivity.personName} • Updates balances and recalculates
                                    outstanding totals atomically
                                </small>
                            </div>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setEditingActivity(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form className="sp-form" onSubmit={handleSaveEditActivity}>
                            {editingActivity.sourceKind === 'spendly_borrowed' && (
                                <div className="sp-form-grid">
                                    <label>
                                        Expense Title *
                                        <input
                                            type="text"
                                            value={edTitle}
                                            onChange={(e) => setEdTitle(e.target.value)}
                                            required
                                        />
                                    </label>
                                    <label>
                                        Category *
                                        <input
                                            type="text"
                                            value={edCategory}
                                            onChange={(e) => setEdCategory(e.target.value)}
                                            required
                                        />
                                    </label>
                                </div>
                            )}

                            {(editingActivity.txType === 'money_received' ||
                                editingActivity.txType === 'money_borrowed') && (
                                <label>
                                    {editingActivity.txType === 'money_borrowed'
                                        ? 'Lender / Person *'
                                        : 'Person *'}
                                    <select
                                        value={edPersonId}
                                        onChange={(e) => setEdPersonId(e.target.value)}
                                        required
                                    >
                                        {people.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}

                            <div className="sp-form-grid">
                                <label>
                                    {editingActivity.txType === 'loan_repayment'
                                        ? 'Principal Repayment (₹) *'
                                        : 'Amount (₹) *'}
                                    <input
                                        type="number"
                                        min={
                                            editingActivity.txType === 'loan_repayment'
                                                ? '0'
                                                : '0.01'
                                        }
                                        step="0.01"
                                        value={edAmount}
                                        onChange={(e) => setEdAmount(e.target.value)}
                                        required
                                    />
                                </label>

                                {editingActivity.txType === 'loan_repayment' && (
                                    <label>
                                        Interest Paid (Optional, ₹)
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={edInterest}
                                            onChange={(e) => setEdInterest(e.target.value)}
                                        />
                                    </label>
                                )}

                                <label>
                                    Date *
                                    <input
                                        type="date"
                                        value={edDate}
                                        onChange={(e) => setEdDate(e.target.value)}
                                        required
                                    />
                                </label>

                                {editingActivity.txType !== 'cash_to_bank' &&
                                    editingActivity.txType !== 'bank_to_cash' && (
                                        <label>
                                            {editingActivity.txType === 'money_received' ||
                                            editingActivity.txType === 'money_returned'
                                                ? 'Custody Location *'
                                                : 'Account *'}
                                            <select
                                                value={edLocation}
                                                onChange={(e) =>
                                                    setEdLocation(e.target.value as AccountKind)
                                                }
                                            >
                                                <option value="cash">Cash</option>
                                                <option value="bank">Bank</option>
                                            </select>
                                        </label>
                                    )}
                            </div>

                            {(editingActivity.txType === 'money_received' ||
                                editingActivity.txType === 'money_borrowed') && (
                                <label>
                                    Purpose (Optional)
                                    <input
                                        type="text"
                                        value={edPurpose}
                                        onChange={(e) => setEdPurpose(e.target.value)}
                                    />
                                </label>
                            )}

                            <label>
                                Notes (Optional)
                                <textarea
                                    rows={2}
                                    value={edNotes}
                                    onChange={(e) => setEdNotes(e.target.value)}
                                />
                            </label>

                            {edError && <div className="sp-alert error">{edError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setEditingActivity(null)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={savingEdit}
                                >
                                    <CheckCircle2 size={14} />
                                    <span>
                                        {savingEdit ? 'Saving...' : 'Save Changes'}
                                    </span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: DELETE TRANSACTION CONFIRMATION */}
            {deletingActivity && (
                <div
                    className="cal-modal-backdrop"
                    onClick={() => setDeletingActivity(null)}
                >
                    <div
                        className="cal-modal sp-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="cal-modal-head">
                            <h3>Delete {deletingActivity.typeLabel}?</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingActivity(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <p className="sp-modal-text">
                            Deleting this <b>{deletingActivity.typeLabel}</b> of{' '}
                            <b>{formatCurrency(deletingActivity.amount)}</b> (
                            {deletingActivity.personName}) will reverse its financial impact, update
                            all affected balances, and write an audit log entry. Deletion is blocked
                            automatically if dependent returns, repayments, transfers, or Spendly
                            expenses exist.
                        </p>

                        <form className="sp-form" onSubmit={handleConfirmDeleteActivity}>
                            <label>
                                Deletion Reason (Optional)
                                <input
                                    type="text"
                                    placeholder="e.g., Duplicate entry or wrong transaction"
                                    value={deleteReason}
                                    onChange={(e) => setDeleteReason(e.target.value)}
                                />
                            </label>

                            {deleteError && <div className="sp-alert error">{deleteError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setDeletingActivity(null)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary cs-danger-btn"
                                    disabled={deletingTx}
                                >
                                    <Trash2 size={14} />
                                    <span>
                                        {deletingTx ? 'Deleting...' : 'Confirm Delete'}
                                    </span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
