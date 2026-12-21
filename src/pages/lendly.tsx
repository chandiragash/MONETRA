import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    Ban,
    CalendarDays,
    CheckCircle2,
    Pencil,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import LendlyPeople from '../components/lendly/LendlyPeople';
import Sidebar from '../components/Sidebar';
import { fetchDashboardDataset } from '../services/dashboardService';
import {
    cancelLendingRecord,
    createLendingPerson,
    createLendingRecord,
    deleteLendingRecord,
    deriveLendingStatus,
    fetchLendlyData,
    getStatusLabel,
    recordLendingRepayment,
    updateLendingRecord,
    type LendingPersonRow,
    type LendingRecordRow,
    type LendingRepaymentRow,
    type LendingStatus,
} from '../services/lendlyService';
import {
    PAYMENT_METHOD_OPTIONS,
    type PaymentMethodId,
} from '../services/spendlyService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type AccountKind,
    type AccountRecord,
    type DashboardDataset,
} from '../utils/financialCalculations';
import {
    computeLendlySummary,
    computeMonthlyLendingTrends,
    computePersonStandings,
} from '../utils/lendlyAnalytics';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/lendly.css';

type LendlyTab = 'overview' | 'add' | 'people' | 'analytics';

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const PAGE_SIZE = 8;

export default function Lendly() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<LendlyTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [toast, setToast] = useState('');

    const [people, setPeople] = useState<LendingPersonRow[]>([]);
    const [records, setRecords] = useState<LendingRecordRow[]>([]);
    const [repayments, setRepayments] = useState<LendingRepaymentRow[]>([]);
    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);

    // History Filters & Pagination
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<LendingStatus | 'all'>('all');
    const [personFilter, setPersonFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [page, setPage] = useState(1);

    // Add / Edit Lending Form
    const todayIso = new Date().toISOString().slice(0, 10);
    const [editingRecord, setEditingRecord] = useState<LendingRecordRow | null>(null);
    const [selectedPersonId, setSelectedPersonId] = useState('');
    const [borrowerInput, setBorrowerInput] = useState('');
    const [amountLent, setAmountLent] = useState('');
    const [lendingDate, setLendingDate] = useState(todayIso);
    const [expectedReturnDate, setExpectedReturnDate] = useState('');
    const [interestRate, setInterestRate] = useState('');
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('cash');
    const [accountType, setAccountType] = useState<AccountKind | 'none'>('cash');
    const [notes, setNotes] = useState('');
    const [formError, setFormError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    // Repayment Modal
    const [repayTarget, setRepayTarget] = useState<LendingRecordRow | null>(null);
    const [repayMode, setRepayMode] = useState<'full' | 'partial'>('partial');
    const [repayAmount, setRepayAmount] = useState('');
    const [repayDate, setRepayDate] = useState(todayIso);
    const [repayMethod, setRepayMethod] = useState<PaymentMethodId>('cash');
    const [repayAccount, setRepayAccount] = useState<AccountKind | 'none'>('cash');
    const [repayNotes, setRepayNotes] = useState('');
    const [repayError, setRepayError] = useState('');
    const [repaySaving, setRepaySaving] = useState(false);

    // Delete Modal
    const [deletingRecord, setDeletingRecord] = useState<LendingRecordRow | null>(null);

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

            const [lnRes, dashRes] = await Promise.all([
                fetchLendlyData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            if (lnRes.error) {
                setError(lnRes.error);
            } else {
                setPeople(lnRes.people);
                setRecords(lnRes.records);
                setRepayments(lnRes.repayments);
                setAccounts(lnRes.accounts);
                setTablesMissing(lnRes.tablesMissing);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load Lendly data. Please try again.');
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
        if (nav === 'lendly') return;
        if (nav === 'calendar') {
            navigate('/calendar');
            return;
        }
        if (nav === 'spendly') {
            navigate('/spendly');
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
    const summary = useMemo(() => computeLendlySummary(records), [records]);
    const standings = useMemo(
        () => computePersonStandings(people, records),
        [people, records]
    );
    const monthlyTrends = useMemo(
        () => computeMonthlyLendingTrends(records, repayments),
        [records, repayments]
    );

    const filteredRecords = useMemo(() => {
        const q = search.trim().toLowerCase();
        return records.filter((rec) => {
            const st = deriveLendingStatus(rec);
            if (statusFilter !== 'all' && st !== statusFilter) return false;
            if (
                personFilter !== 'all' &&
                rec.borrower_name.trim().toLowerCase() !== personFilter.toLowerCase()
            ) {
                return false;
            }
            if (dateFrom && rec.lending_date < dateFrom) return false;
            if (dateTo && rec.lending_date > dateTo) return false;
            if (
                q &&
                !rec.borrower_name.toLowerCase().includes(q) &&
                !(rec.notes || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });
    }, [records, search, statusFilter, personFilter, dateFrom, dateTo]);

    const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pagedRecords = filteredRecords.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE
    );

    const overdueRecords = useMemo(
        () => records.filter((r) => deriveLendingStatus(r) === 'overdue'),
        [records]
    );

    const cashBal = accounts.find((a) => a.account_type === 'cash')?.balance ?? 0;
    const bankBal = accounts.find((a) => a.account_type === 'bank')?.balance ?? 0;

    const resetLendingForm = () => {
        setEditingRecord(null);
        setSelectedPersonId('');
        setBorrowerInput('');
        setAmountLent('');
        setLendingDate(todayIso);
        setExpectedReturnDate('');
        setInterestRate('');
        setPaymentMethod('cash');
        setAccountType('cash');
        setNotes('');
        setFormError('');
    };

    const startEditRecord = (rec: LendingRecordRow) => {
        setEditingRecord(rec);
        setSelectedPersonId(rec.person_id ?? '');
        setBorrowerInput(rec.borrower_name);
        setAmountLent(String(rec.amount_lent));
        setLendingDate(rec.lending_date.slice(0, 10));
        setExpectedReturnDate(rec.expected_return_date?.slice(0, 10) ?? '');
        setInterestRate(rec.interest_rate !== null ? String(rec.interest_rate) : '');
        setPaymentMethod((rec.payment_method as PaymentMethodId) ?? 'cash');
        setAccountType(rec.account_type ?? 'none');
        setNotes(rec.notes ?? '');
        setFormError('');
        setActiveTab('add');
    };

    const handleSaveLending = async (e: FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        setFormError('');

        if (tablesMissing) {
            setFormError('Run the Lendly database migration first.');
            return;
        }

        const chosenPerson = people.find((p) => p.id === selectedPersonId);
        const finalName = chosenPerson?.name || borrowerInput.trim();
        if (!finalName) {
            setFormError('Please select or enter a borrower name.');
            return;
        }

        const amt = Number(amountLent);
        if (!Number.isFinite(amt) || amt <= 0) {
            setFormError('Amount must be greater than zero.');
            return;
        }

        const rate = interestRate.trim() ? Number(interestRate) : null;
        if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
            setFormError('Interest rate must be zero or positive.');
            return;
        }

        if (!lendingDate) {
            setFormError('Lending date is required.');
            return;
        }

        setSubmitting(true);

        try {
            let personId = chosenPerson?.id ?? null;
            if (!personId) {
                const existing = people.find(
                    (p) => p.name.trim().toLowerCase() === finalName.toLowerCase()
                );
                if (existing) {
                    personId = existing.id;
                } else {
                    const created = await createLendingPerson(userId, { name: finalName });
                    personId = created.person?.id ?? null;
                }
            }

            const payload = {
                person_id: personId,
                borrower_name: finalName,
                amount_lent: amt,
                lending_date: lendingDate,
                expected_return_date: expectedReturnDate || null,
                interest_rate: rate,
                payment_method: paymentMethod,
                account_type: accountType === 'none' ? null : accountType,
                notes,
            };

            if (editingRecord) {
                const { error: updErr } = await updateLendingRecord(
                    userId,
                    editingRecord,
                    payload
                );
                if (updErr) {
                    setFormError(updErr);
                    return;
                }
                resetLendingForm();
                refreshAll(`Updated lending record for ${finalName}.`);
                setActiveTab('overview');
            } else {
                const { error: crErr } = await createLendingRecord(userId, payload);
                if (crErr) {
                    setFormError(crErr);
                    return;
                }
                resetLendingForm();
                refreshAll(`Recorded lending of ${formatCurrency(amt)} to ${finalName}.`);
                setActiveTab('overview');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const openRepayModal = (rec: LendingRecordRow) => {
        const outstanding = Math.max(0, Number(rec.amount_lent) - Number(rec.amount_repaid));
        setRepayTarget(rec);
        setRepayMode('partial');
        setRepayAmount(String(outstanding));
        setRepayDate(todayIso);
        setRepayMethod('cash');
        setRepayAccount('cash');
        setRepayNotes('');
        setRepayError('');
    };

    const handleRecordRepayment = async (e: FormEvent) => {
        e.preventDefault();
        if (repaySaving || !repayTarget) return;
        setRepayError('');

        const outstanding = Math.max(
            0,
            Number(repayTarget.amount_lent) - Number(repayTarget.amount_repaid)
        );
        const amt = repayMode === 'full' ? outstanding : Number(repayAmount);

        if (!Number.isFinite(amt) || amt <= 0) {
            setRepayError('Repayment amount must be greater than zero.');
            return;
        }
        if (amt > outstanding) {
            setRepayError(
                `Repayment cannot exceed outstanding (${formatCurrency(outstanding)}).`
            );
            return;
        }

        setRepaySaving(true);
        const { error: repErr } = await recordLendingRepayment(userId, {
            lending: repayTarget,
            amount: amt,
            repayment_date: repayDate,
            payment_method: repayMethod,
            account_type: repayAccount === 'none' ? null : repayAccount,
            notes: repayNotes,
        });
        setRepaySaving(false);

        if (repErr) {
            setRepayError(repErr);
            return;
        }

        const name = repayTarget.borrower_name;
        setRepayTarget(null);
        refreshAll(`Recorded repayment of ${formatCurrency(amt)} from ${name}.`);
    };

    const handleDeleteRecord = async () => {
        if (!deletingRecord) return;
        const { error: delErr } = await deleteLendingRecord(userId, deletingRecord);
        setDeletingRecord(null);
        if (delErr) {
            setError(delErr);
            return;
        }
        refreshAll('Lending record deleted.');
    };

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="lendly"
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

                <main className="dash-content ln-content">
                    {/* HEADER & ACTIONS */}
                    <section className="sp-header-row">
                        <div>
                            <h2 className="sp-page-title">Lendly — Personal Lending</h2>
                            <p className="sp-page-sub">
                                Track money lent, borrower balances, partial repayments, and due
                                dates.
                            </p>
                        </div>

                        <div className="sp-quick-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => {
                                    resetLendingForm();
                                    setActiveTab('add');
                                }}
                            >
                                <Plus size={15} />
                                <span>Add Lending</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setActiveTab('people')}
                            >
                                <span>Manage People</span>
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

                    <nav className="sp-tabs" aria-label="Lendly Sections">
                        {(
                            [
                                { id: 'overview', label: 'Overview & History' },
                                { id: 'add', label: editingRecord ? 'Edit Lending' : 'Add Lending' },
                                { id: 'people', label: 'People' },
                                { id: 'analytics', label: 'Analytics & Overdue' },
                            ] as { id: LendlyTab; label: string }[]
                        ).map((t) => (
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
                                Lendly database tables are not yet created in Supabase. Run{' '}
                                <code>supabase/migrations/20261130_create_lendly_tables.sql</code>{' '}
                                in Supabase SQL Editor to enable saving lending records and
                                repayments.
                            </span>
                        </div>
                    )}

                    {/* 6 OVERVIEW CARDS */}
                    <section className="sp-kpi-grid" aria-label="Lending Overview">
                        <article className="sp-kpi-card navy">
                            <span>Total Lent</span>
                            <strong>{formatCurrency(summary.totalLent)}</strong>
                            <small>{records.length} record(s)</small>
                        </article>
                        <article className="sp-kpi-card">
                            <span>Total Returned</span>
                            <strong className="income">
                                {formatCurrency(summary.totalReturned)}
                            </strong>
                            <small>{repayments.length} repayment(s)</small>
                        </article>
                        <article className="sp-kpi-card teal-tint">
                            <span>Outstanding</span>
                            <strong className="warn">{formatCurrency(summary.outstanding)}</strong>
                            <small>Lent − Returned</small>
                        </article>
                        <article className="sp-kpi-card">
                            <span>Active Lending</span>
                            <strong>{summary.activeCount}</strong>
                            <small>Open records</small>
                        </article>
                        <article className="sp-kpi-card">
                            <span>Overdue</span>
                            <strong className="expense">{summary.overdueCount}</strong>
                            <small>{formatCurrency(summary.overdueAmount)} due</small>
                        </article>
                        <article className="sp-kpi-card">
                            <span>This Month</span>
                            <strong>{formatCurrency(summary.thisMonthLent)}</strong>
                            <small>Lent this month</small>
                        </article>
                    </section>

                    {/* TAB 1: OVERVIEW & LENDING HISTORY */}
                    {activeTab === 'overview' && (
                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h3>Lending History ({filteredRecords.length})</h3>
                                <button
                                    type="button"
                                    className="dash-btn-outline sp-sm-btn"
                                    onClick={() => {
                                        setSearch('');
                                        setStatusFilter('all');
                                        setPersonFilter('all');
                                        setDateFrom('');
                                        setDateTo('');
                                        setPage(1);
                                    }}
                                >
                                    Clear Filters
                                </button>
                            </div>

                            <div className="ln-filters-grid">
                                <div className="cal-search-box">
                                    <Search size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search borrower or notes..."
                                        value={search}
                                        onChange={(e) => {
                                            setSearch(e.target.value);
                                            setPage(1);
                                        }}
                                    />
                                </div>

                                <select
                                    className="cal-filter-select"
                                    value={statusFilter}
                                    onChange={(e) => {
                                        setStatusFilter(e.target.value as LendingStatus | 'all');
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="active">Active</option>
                                    <option value="partially_paid">Partially Paid</option>
                                    <option value="fully_paid">Fully Paid</option>
                                    <option value="overdue">Overdue</option>
                                    <option value="cancelled">Cancelled</option>
                                </select>

                                <select
                                    className="cal-filter-select"
                                    value={personFilter}
                                    onChange={(e) => {
                                        setPersonFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All People</option>
                                    {standings.map((st) => (
                                        <option key={st.name} value={st.name}>
                                            {st.name}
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
                                        aria-label="Lending date from"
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
                                        aria-label="Lending date to"
                                    />
                                </label>
                            </div>

                            {loading ? (
                                <div className="dash-skel" style={{ height: '200px' }} />
                            ) : pagedRecords.length === 0 ? (
                                <div className="dash-empty-box">
                                    No lending records found.
                                </div>
                            ) : (
                                <>
                                    <div className="dash-table-wrap">
                                        <table className="dash-table">
                                            <thead>
                                                <tr>
                                                    <th>Person</th>
                                                    <th className="align-right">Original</th>
                                                    <th className="align-right">Returned</th>
                                                    <th className="align-right">Outstanding</th>
                                                    <th>Lending Date</th>
                                                    <th>Return Date</th>
                                                    <th>Status</th>
                                                    <th className="align-right">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedRecords.map((rec) => {
                                                    const status = deriveLendingStatus(rec);
                                                    const outstanding = Math.max(
                                                        0,
                                                        Number(rec.amount_lent) -
                                                            Number(rec.amount_repaid)
                                                    );
                                                    const canRepay =
                                                        outstanding > 0 && status !== 'cancelled';

                                                    return (
                                                        <tr key={rec.id}>
                                                            <td className="tx-name">
                                                                {rec.borrower_name}
                                                            </td>
                                                            <td className="align-right tx-amt">
                                                                {formatCurrency(
                                                                    Number(rec.amount_lent)
                                                                )}
                                                            </td>
                                                            <td className="align-right tx-amt income">
                                                                {formatCurrency(
                                                                    Number(rec.amount_repaid)
                                                                )}
                                                            </td>
                                                            <td className="align-right tx-amt warn">
                                                                {formatCurrency(outstanding)}
                                                            </td>
                                                            <td>
                                                                {formatShortDate(rec.lending_date)}
                                                            </td>
                                                            <td>
                                                                {rec.expected_return_date
                                                                    ? formatShortDate(
                                                                          rec.expected_return_date
                                                                      )
                                                                    : '—'}
                                                            </td>
                                                            <td>
                                                                <span
                                                                    className={`ln-status-pill ${status}`}
                                                                >
                                                                    {getStatusLabel(status)}
                                                                </span>
                                                            </td>
                                                            <td className="align-right">
                                                                <div className="cal-row-actions">
                                                                    {canRepay && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                openRepayModal(rec)
                                                                            }
                                                                            title="Record repayment"
                                                                        >
                                                                            <CheckCircle2
                                                                                size={13}
                                                                            />
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            startEditRecord(rec)
                                                                        }
                                                                        title="Edit lending"
                                                                    >
                                                                        <Pencil size={13} />
                                                                    </button>
                                                                    {status !== 'cancelled' &&
                                                                        outstanding > 0 && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={async () => {
                                                                                    await cancelLendingRecord(
                                                                                        userId,
                                                                                        rec
                                                                                    );
                                                                                    refreshAll(
                                                                                        'Lending marked cancelled.'
                                                                                    );
                                                                                }}
                                                                                title="Cancel lending"
                                                                            >
                                                                                <Ban size={13} />
                                                                            </button>
                                                                        )}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setDeletingRecord(rec)
                                                                        }
                                                                        title="Delete lending"
                                                                    >
                                                                        <Trash2 size={13} />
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

                    {/* TAB 2: ADD / EDIT LENDING */}
                    {activeTab === 'add' && (
                        <section className="dash-card sp-form-card">
                            <div className="dash-card-head">
                                <h3>
                                    {editingRecord ? 'Edit Lending Record' : 'Add Lending Record'}
                                </h3>
                                {editingRecord && (
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-sm-btn"
                                        onClick={() => {
                                            resetLendingForm();
                                            setActiveTab('overview');
                                        }}
                                    >
                                        Cancel Edit
                                    </button>
                                )}
                            </div>

                            <form onSubmit={handleSaveLending} className="sp-form">
                                <div className="sp-form-grid">
                                    <label>
                                        Select Existing Person
                                        <select
                                            value={selectedPersonId}
                                            onChange={(e) => {
                                                setSelectedPersonId(e.target.value);
                                                const p = people.find(
                                                    (x) => x.id === e.target.value
                                                );
                                                if (p) setBorrowerInput(p.name);
                                            }}
                                        >
                                            <option value="">— Enter new name below —</option>
                                            {people.map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>

                                    <label>
                                        Borrower Name *
                                        <input
                                            type="text"
                                            placeholder="e.g., Arun"
                                            value={borrowerInput}
                                            onChange={(e) => {
                                                setBorrowerInput(e.target.value);
                                                setSelectedPersonId('');
                                            }}
                                            required
                                        />
                                    </label>

                                    <label>
                                        Amount Lent (₹) *
                                        <input
                                            type="number"
                                            min="1"
                                            step="0.01"
                                            placeholder="0.00"
                                            value={amountLent}
                                            onChange={(e) => setAmountLent(e.target.value)}
                                            required
                                        />
                                    </label>

                                    <label>
                                        Lending Date *
                                        <input
                                            type="date"
                                            value={lendingDate}
                                            onChange={(e) => setLendingDate(e.target.value)}
                                            required
                                        />
                                    </label>

                                    <label>
                                        Expected Return Date
                                        <input
                                            type="date"
                                            value={expectedReturnDate}
                                            onChange={(e) => setExpectedReturnDate(e.target.value)}
                                        />
                                    </label>

                                    <label>
                                        Interest Rate (% Optional)
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.1"
                                            placeholder="e.g., 0 or 5"
                                            value={interestRate}
                                            onChange={(e) => setInterestRate(e.target.value)}
                                        />
                                    </label>

                                    <label>
                                        Payment Method *
                                        <select
                                            value={paymentMethod}
                                            onChange={(e) => {
                                                const pm = e.target.value as PaymentMethodId;
                                                setPaymentMethod(pm);
                                                const opt = PAYMENT_METHOD_OPTIONS.find(
                                                    (o) => o.id === pm
                                                );
                                                setAccountType(opt?.defaultAccount ?? 'none');
                                            }}
                                            required
                                        >
                                            {PAYMENT_METHOD_OPTIONS.map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.label}
                                                </option>
                                            ))}
                                        </select>
                                    </label>

                                    <label>
                                        Deduct From Account
                                        <select
                                            value={accountType}
                                            onChange={(e) =>
                                                setAccountType(
                                                    e.target.value as AccountKind | 'none'
                                                )
                                            }
                                        >
                                            <option value="cash">
                                                Cash ({formatCurrency(Number(cashBal))})
                                            </option>
                                            <option value="bank">
                                                Bank ({formatCurrency(Number(bankBal))})
                                            </option>
                                            <option value="none">No Account Deduction</option>
                                        </select>
                                    </label>
                                </div>

                                <label>
                                    Notes (Optional)
                                    <textarea
                                        rows={2}
                                        placeholder="Purpose or repayment terms..."
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                    />
                                </label>

                                {formError && <div className="sp-alert error">{formError}</div>}

                                <div className="sp-form-actions">
                                    <button
                                        type="submit"
                                        className="dash-btn-primary"
                                        disabled={submitting}
                                    >
                                        {submitting
                                            ? 'Saving...'
                                            : editingRecord
                                              ? 'Update Lending'
                                              : 'Save Lending'}
                                    </button>
                                </div>
                            </form>
                        </section>
                    )}

                    {/* TAB 3: PEOPLE MANAGEMENT */}
                    {activeTab === 'people' && (
                        <LendlyPeople
                            userId={userId}
                            people={people}
                            records={records}
                            standings={standings}
                            tablesMissing={tablesMissing}
                            onRefresh={refreshAll}
                            onFilterByPerson={(name) => {
                                setPersonFilter(name);
                                setPage(1);
                                setActiveTab('overview');
                            }}
                        />
                    )}

                    {/* TAB 4: ANALYTICS & OVERDUE */}
                    {activeTab === 'analytics' && (
                        <div className="sp-two-col">
                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Monthly Lending vs Repayment</h3>
                                    <small>Last 6 Months</small>
                                </div>
                                <div className="ln-trend-list">
                                    {monthlyTrends.map((m) => (
                                        <div key={m.label} className="ln-trend-row">
                                            <span className="ln-trend-month">{m.label}</span>
                                            <div className="ln-trend-bars">
                                                <div className="ln-bar-pair">
                                                    <div
                                                        className="ln-bar lent"
                                                        style={{ width: `${m.maxPctLent}%` }}
                                                    />
                                                    <small>Lent: {formatCurrency(m.lent)}</small>
                                                </div>
                                                <div className="ln-bar-pair">
                                                    <div
                                                        className="ln-bar repaid"
                                                        style={{ width: `${m.maxPctRepaid}%` }}
                                                    />
                                                    <small>
                                                        Returned: {formatCurrency(m.repaid)}
                                                    </small>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            <section className="dash-card">
                                <div className="dash-card-head">
                                    <h3>Paid vs Pending &amp; Overdue Report</h3>
                                    <small>{overdueRecords.length} overdue</small>
                                </div>

                                <div className="dash-stat-list" style={{ marginBottom: '14px' }}>
                                    <div>
                                        <span>Total Lent</span>
                                        <strong>{formatCurrency(summary.totalLent)}</strong>
                                    </div>
                                    <div>
                                        <span>Total Paid</span>
                                        <strong className="income">
                                            {formatCurrency(summary.totalReturned)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Total Pending</span>
                                        <strong className="warn">
                                            {formatCurrency(summary.outstanding)}
                                        </strong>
                                    </div>
                                </div>

                                <h4 className="cal-panel-subhead">Overdue Records</h4>
                                {overdueRecords.length === 0 ? (
                                    <div className="dash-empty-box compact">
                                        No overdue lending records.
                                    </div>
                                ) : (
                                    <ul className="cal-event-list">
                                        {overdueRecords.map((rec) => {
                                            const out = Math.max(
                                                0,
                                                Number(rec.amount_lent) -
                                                    Number(rec.amount_repaid)
                                            );
                                            return (
                                                <li key={rec.id} className="cal-event-row">
                                                    <div className="cal-event-info">
                                                        <strong>{rec.borrower_name}</strong>
                                                        <small>
                                                            Due:{' '}
                                                            {rec.expected_return_date
                                                                ? formatShortDate(
                                                                      rec.expected_return_date
                                                                  )
                                                                : '—'}
                                                        </small>
                                                    </div>
                                                    <strong className="expense">
                                                        {formatCurrency(out)}
                                                    </strong>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>
                        </div>
                    )}
                </main>
            </div>

            {/* REPAYMENT MODAL */}
            {repayTarget && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Record Repayment — {repayTarget.borrower_name}</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setRepayTarget(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleRecordRepayment} className="cal-form">
                            <p className="sp-modal-text">
                                Outstanding Balance:{' '}
                                <b>
                                    {formatCurrency(
                                        Math.max(
                                            0,
                                            Number(repayTarget.amount_lent) -
                                                Number(repayTarget.amount_repaid)
                                        )
                                    )}
                                </b>
                            </p>

                            <div className="cal-form-row">
                                <label>
                                    Repayment Type
                                    <select
                                        value={repayMode}
                                        onChange={(e) => {
                                            const mode = e.target.value as 'full' | 'partial';
                                            setRepayMode(mode);
                                            if (mode === 'full') {
                                                const out = Math.max(
                                                    0,
                                                    Number(repayTarget.amount_lent) -
                                                        Number(repayTarget.amount_repaid)
                                                );
                                                setRepayAmount(String(out));
                                            }
                                        }}
                                    >
                                        <option value="partial">Partial Repayment</option>
                                        <option value="full">Full Repayment</option>
                                    </select>
                                </label>

                                <label>
                                    Amount (₹) *
                                    <input
                                        type="number"
                                        min="1"
                                        step="0.01"
                                        value={repayAmount}
                                        disabled={repayMode === 'full'}
                                        onChange={(e) => setRepayAmount(e.target.value)}
                                        required
                                    />
                                </label>
                            </div>

                            <div className="cal-form-row">
                                <label>
                                    Repayment Date *
                                    <input
                                        type="date"
                                        value={repayDate}
                                        onChange={(e) => setRepayDate(e.target.value)}
                                        required
                                    />
                                </label>

                                <label>
                                    Payment Method
                                    <select
                                        value={repayMethod}
                                        onChange={(e) => {
                                            const pm = e.target.value as PaymentMethodId;
                                            setRepayMethod(pm);
                                            const opt = PAYMENT_METHOD_OPTIONS.find(
                                                (o) => o.id === pm
                                            );
                                            setRepayAccount(opt?.defaultAccount ?? 'none');
                                        }}
                                    >
                                        {PAYMENT_METHOD_OPTIONS.map((m) => (
                                            <option key={m.id} value={m.id}>
                                                {m.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            <label>
                                Credit To Account
                                <select
                                    value={repayAccount}
                                    onChange={(e) =>
                                        setRepayAccount(e.target.value as AccountKind | 'none')
                                    }
                                >
                                    <option value="cash">Cash</option>
                                    <option value="bank">Bank</option>
                                    <option value="none">No Account Credit</option>
                                </select>
                            </label>

                            <label>
                                Notes (Optional)
                                <input
                                    type="text"
                                    placeholder="Repayment notes..."
                                    value={repayNotes}
                                    onChange={(e) => setRepayNotes(e.target.value)}
                                />
                            </label>

                            {repayError && <div className="cal-form-error">{repayError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setRepayTarget(null)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={repaySaving}
                                >
                                    {repaySaving ? 'Saving...' : 'Confirm Repayment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* DELETE CONFIRMATION */}
            {deletingRecord && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Confirm Delete Lending</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingRecord(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <p className="sp-modal-text">
                            Delete lending record for <b>{deletingRecord.borrower_name}</b> (
                            {formatCurrency(Number(deletingRecord.amount_lent))})? Any remaining
                            unreturned balance will be restored to your account.
                        </p>
                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setDeletingRecord(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleDeleteRecord}
                            >
                                Delete Record
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
