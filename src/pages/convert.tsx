import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeftRight,
    ArrowRight,
    Banknote,
    Check,
    CheckCircle2,
    Copy,
    Info,
    Landmark,
    RefreshCw,
    Search,
    ShieldCheck,
    Wallet,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import {
    executeAccountCashConversion,
    fetchConversionPageData,
    type AccountConversionRow,
    type ConversionDirection,
    type ConversionEntryMode,
} from '../services/conversionService';
import { fetchDashboardDataset } from '../services/dashboardService';
import { supabase } from '../services/supabase';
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

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

function createClientRequestId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function formatDateTime(iso: string): string {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return formatShortDate(iso);
    const datePart = formatShortDate(iso);
    const timePart = dt.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    });
    return `${datePart} • ${timePart}`;
}

export default function AccountConvert() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [accounts, setAccounts] = useState<AccountRecord[]>([]);
    const [conversions, setConversions] = useState<AccountConversionRow[]>([]);
    const [dashDataset, setDashDataset] = useState<DashboardDataset>(EMPTY_DATASET);
    const [tablesMissing, setTablesMissing] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState('');

    // Form state
    const [entryMode, setEntryMode] = useState<ConversionEntryMode>('internal_conversion');
    const [direction, setDirection] = useState<ConversionDirection>('account_to_cash');
    const [amountInput, setAmountInput] = useState('');
    const [notes, setNotes] = useState('');
    const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [formError, setFormError] = useState('');
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [clientRequestId, setClientRequestId] = useState<string>(() => createClientRequestId());
    const [lastCompleted, setLastCompleted] = useState<AccountConversionRow | null>(null);

    // History filters
    const [historySearch, setHistorySearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<'all' | ConversionDirection>('all');
    const [modeFilter, setModeFilter] = useState<'all' | ConversionEntryMode>('all');
    const [copiedId, setCopiedId] = useState<string | null>(null);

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

            const [convRes, dashRes] = await Promise.all([
                fetchConversionPageData(user.id),
                fetchDashboardDataset(user.id),
            ]);

            if (!isActive()) return;

            setAccounts(convRes.accounts);
            setConversions(convRes.conversions);
            setTablesMissing(convRes.tablesMissing);

            if (convRes.error) {
                setError(convRes.error);
            }
            setDashDataset(dashRes.dataset);
        } catch {
            if (isActive()) {
                setError('Failed to load conversion data. Please try again.');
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

    const refreshAll = useCallback(
        (successMsg?: string) => {
            if (!userId) return;
            if (successMsg) {
                setToast(successMsg);
                window.setTimeout(() => setToast(''), 3400);
            }
            setError(null);
            void fetchAndApply(() => true);
        },
        [userId, fetchAndApply]
    );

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
        if (nav === 'convert') return;
        if (nav === 'calendar') navigate('/calendar');
        else if (nav === 'spendly') navigate('/spendly');
        else if (nav === 'lendly') navigate('/lendly');
        else if (nav === 'inflow') navigate('/inflow');
        else if (nav === 'saveora') navigate('/saveora');
        else if (nav === 'custody') navigate('/custody');
        else if (nav === 'finsight') navigate('/finsight');
        else if (nav === 'reports') navigate('/reports');
        else if (nav === 'settings') navigate('/settings');
        else navigate('/dashboard', { state: { section: nav } });
    };

    const dashSummary = useMemo(() => computeFinancialSummary(dashDataset), [dashDataset]);

    const bankBalance = useMemo(
        () =>
            accounts
                .filter((a) => a.account_type === 'bank')
                .reduce((sum, a) => sum + Number(a.balance || 0), 0),
        [accounts]
    );

    const cashBalance = useMemo(
        () =>
            accounts
                .filter((a) => a.account_type === 'cash')
                .reduce((sum, a) => sum + Number(a.balance || 0), 0),
        [accounts]
    );

    const totalLiquidity = bankBalance + cashBalance;

    const isAccountToCash = direction === 'account_to_cash';
    const sourceLabel = isAccountToCash ? 'Account Balance' : 'Cash Balance';
    const destLabel = isAccountToCash ? 'Cash Balance' : 'Account Balance';
    const availableSourceBalance = isAccountToCash ? bankBalance : cashBalance;
    const currentDestBalance = isAccountToCash ? cashBalance : bankBalance;

    const numericAmount = useMemo(() => {
        const parsed = Number(amountInput);
        if (!Number.isFinite(parsed) || parsed <= 0) return 0;
        return Math.round(parsed * 100) / 100;
    }, [amountInput]);

    const isAmountValid =
        numericAmount > 0 && numericAmount <= availableSourceBalance && availableSourceBalance > 0;

    const projectedSource =
        numericAmount > 0 ? Math.max(0, availableSourceBalance - numericAmount) : availableSourceBalance;
    const projectedDest =
        numericAmount > 0 ? currentDestBalance + numericAmount : currentDestBalance;

    const projectedBank = isAccountToCash ? projectedSource : projectedDest;
    const projectedCash = isAccountToCash ? projectedDest : projectedSource;

    const handleSwapDirection = () => {
        setFormError('');
        setDirection((prev) => (prev === 'account_to_cash' ? 'cash_to_account' : 'account_to_cash'));
    };

    const applyPresetPct = (pct: number) => {
        setFormError('');
        if (availableSourceBalance <= 0) return;
        const val =
            pct === 100
                ? availableSourceBalance
                : Math.floor(availableSourceBalance * (pct / 100) * 100) / 100;
        if (val > 0) {
            setAmountInput(String(val));
        }
    };

    const handleOpenConfirm = (e: FormEvent) => {
        e.preventDefault();
        setFormError('');

        if (tablesMissing) {
            setFormError(
                'Conversion database migration has not been run yet. Execute supabase/migrations/20261219_create_account_conversions.sql in Supabase first.'
            );
            return;
        }
        if (numericAmount <= 0) {
            setFormError('Please enter a valid conversion amount greater than zero.');
            return;
        }
        if (availableSourceBalance <= 0) {
            setFormError(`No funds available in your ${sourceLabel} to convert.`);
            return;
        }
        if (numericAmount > availableSourceBalance) {
            setFormError(
                `Insufficient ${sourceLabel}. Maximum available to convert is ${formatCurrency(
                    availableSourceBalance
                )}.`
            );
            return;
        }

        setShowConfirmModal(true);
    };

    const handleConfirmConversion = async () => {
        if (submitting) return;
        setSubmitting(true);
        setFormError('');

        const res = await executeAccountCashConversion({
            direction,
            amount: numericAmount,
            entryMode,
            notes,
            clientRequestId,
            transactionDate: entryMode === 'real_world_tracking' ? txDate : undefined,
        });

        setSubmitting(false);

        if (res.error) {
            setShowConfirmModal(false);
            setFormError(res.error);
            if (res.tablesMissing) setTablesMissing(true);
            return;
        }

        setShowConfirmModal(false);
        setLastCompleted(res.conversion);
        setAmountInput('');
        setNotes('');
        setClientRequestId(createClientRequestId());
        refreshAll(
            res.duplicate
                ? 'Duplicate request prevented — original conversion shown.'
                : `${sourceLabel} → ${destLabel} conversion completed (${formatCurrency(
                      numericAmount
                  )}).`
        );
    };

    const handleCopyRef = (id: string, text: string) => {
        if (!navigator.clipboard) return;
        void navigator.clipboard.writeText(text).then(() => {
            setCopiedId(id);
            window.setTimeout(() => setCopiedId(null), 1800);
        });
    };

    const filteredConversions = useMemo(() => {
        const q = historySearch.trim().toLowerCase();
        return conversions.filter((row) => {
            if (typeFilter !== 'all' && row.conversion_type !== typeFilter) return false;
            if (modeFilter !== 'all' && row.entry_mode !== modeFilter) return false;
            if (q) {
                const hay = [
                    row.reference_code,
                    row.id,
                    row.notes || '',
                    row.real_world_type || '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [conversions, historySearch, typeFilter, modeFilter]);

    return (
        <div className="dash-shell">
            <Sidebar
                activeNav="convert"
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

                <main className="dash-content cv-content">
                    <div className="sp-header-row cv-header-row">
                        <div className="cv-header-copy">
                            <h2 className="sp-page-title">Account ↔ Cash Conversion</h2>
                            <p className="sp-page-sub">
                                Transfer internal balances between Account (Bank) and Cash Wallet or
                                track real-world withdrawals and deposits.
                            </p>
                        </div>
                        <button
                            type="button"
                            className="dash-btn-outline cv-header-action"
                            onClick={() => navigate('/reports')}
                        >
                            <span>View All Reports</span>
                        </button>
                    </div>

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
                                Conversion table &amp; atomic RPC are not yet created in Supabase.
                                Run{' '}
                                <code>
                                    supabase/migrations/20261219_create_account_conversions.sql
                                </code>{' '}
                                in Supabase SQL Editor to enable atomic conversions and history.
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

                    {/* LIVE BALANCE CARDS */}
                    <section className="cv-kpi-grid" aria-label="Account and Cash Balances">
                        <article className="sp-kpi-card navy">
                            <span>Account Balance (Bank)</span>
                            <strong>
                                {formatCurrency(bankBalance)}
                                {numericAmount > 0 && isAmountValid && (
                                    <span
                                        className={`cv-kpi-delta ${
                                            isAccountToCash ? 'debit' : 'credit'
                                        }`}
                                    >
                                        {isAccountToCash ? '−' : '+'}
                                        {formatCurrency(numericAmount)}
                                    </span>
                                )}
                            </strong>
                            <small>Linked bank ledger balance</small>
                        </article>

                        <article className="sp-kpi-card teal-tint">
                            <span>Cash Balance (Wallet)</span>
                            <strong>
                                {formatCurrency(cashBalance)}
                                {numericAmount > 0 && isAmountValid && (
                                    <span
                                        className={`cv-kpi-delta ${
                                            isAccountToCash ? 'credit' : 'debit'
                                        }`}
                                    >
                                        {isAccountToCash ? '+' : '−'}
                                        {formatCurrency(numericAmount)}
                                    </span>
                                )}
                            </strong>
                            <small>Physical cash-in-hand ledger</small>
                        </article>

                        <article className="sp-kpi-card">
                            <span>Total Money (Unchanged)</span>
                            <strong>{formatCurrency(totalLiquidity)}</strong>
                            <small>
                                Reserved Savings: {formatCurrency(dashSummary.reservedSavings)} •{' '}
                                {conversions.length} conversion(s)
                            </small>
                        </article>
                    </section>

                    {/* CONVERSION FORM + LIVE SUMMARY */}
                    <section className="cv-workspace">
                        <div className="dash-card cv-workspace-card">
                            {lastCompleted ? (
                                <div className="cv-success-card" role="status">
                                    <div className="cv-success-badge">
                                        <CheckCircle2 size={30} strokeWidth={2.2} />
                                    </div>
                                    <h4>Conversion Completed</h4>
                                    <p>
                                        {lastCompleted.conversion_type === 'account_to_cash'
                                            ? 'Account Balance moved to Cash Balance.'
                                            : 'Cash Balance moved to Account Balance.'}{' '}
                                        Balances updated atomically with no duplicate income or
                                        expense impact.
                                    </p>

                                    <div className="cv-receipt-grid">
                                        <div>
                                            <span>Transaction ID</span>
                                            <strong>{lastCompleted.reference_code}</strong>
                                        </div>
                                        <div>
                                            <span>Amount Converted</span>
                                            <strong>
                                                {formatCurrency(Number(lastCompleted.amount))}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>
                                                {lastCompleted.from_account === 'bank'
                                                    ? 'Account Balance'
                                                    : 'Cash Balance'}
                                            </span>
                                            <strong>
                                                {formatCurrency(
                                                    Number(lastCompleted.from_previous_balance)
                                                )}{' '}
                                                →{' '}
                                                {formatCurrency(
                                                    Number(lastCompleted.from_updated_balance)
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>
                                                {lastCompleted.to_account === 'bank'
                                                    ? 'Account Balance'
                                                    : 'Cash Balance'}
                                            </span>
                                            <strong>
                                                {formatCurrency(
                                                    Number(lastCompleted.to_previous_balance)
                                                )}{' '}
                                                →{' '}
                                                {formatCurrency(
                                                    Number(lastCompleted.to_updated_balance)
                                                )}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="cal-modal-actions">
                                        <button
                                            type="button"
                                            className="dash-btn-primary"
                                            onClick={() => setLastCompleted(null)}
                                        >
                                            <ArrowLeftRight size={14} />
                                            <span>New Conversion</span>
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleOpenConfirm} className="sp-form cv-form">
                                    <div className="dash-card-head">
                                        <h3>Convert Balance</h3>
                                        <small>Atomic double-entry balance update</small>
                                    </div>

                                    {/* Mode Selector: Internal vs Real-World */}
                                    <div
                                        className="cv-mode-switch"
                                        role="radiogroup"
                                        aria-label="Conversion Mode"
                                    >
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={entryMode === 'internal_conversion'}
                                            className={`cv-mode-card ${
                                                entryMode === 'internal_conversion' ? 'active' : ''
                                            }`}
                                            onClick={() => setEntryMode('internal_conversion')}
                                        >
                                            <strong>Internal Balance Conversion</strong>
                                            <small>
                                                Rebalance MONETRA Account &amp; Cash ledgers
                                                internally
                                            </small>
                                        </button>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={entryMode === 'real_world_tracking'}
                                            className={`cv-mode-card ${
                                                entryMode === 'real_world_tracking' ? 'active' : ''
                                            }`}
                                            onClick={() => setEntryMode('real_world_tracking')}
                                        >
                                            <strong>Track Real-World Cash Event</strong>
                                            <small>
                                                {isAccountToCash
                                                    ? 'Record an actual ATM / Bank Cash Withdrawal'
                                                    : 'Record an actual Cash Deposit to Bank'}
                                            </small>
                                        </button>
                                    </div>

                                    {/* Direction Picker & Swap Button */}
                                    <div className="cv-direction-strip">
                                        <button
                                            type="button"
                                            className={`cv-endpoint-box source`}
                                            onClick={() => {
                                                if (!isAccountToCash) setDirection('account_to_cash');
                                            }}
                                            title="Switch to Account to Cash"
                                        >
                                            <span className="cv-endpoint-tag">From (Debit)</span>
                                            <span className="cv-endpoint-title">
                                                {isAccountToCash ? (
                                                    <Landmark size={15} />
                                                ) : (
                                                    <Banknote size={15} />
                                                )}
                                                <span>{sourceLabel}</span>
                                            </span>
                                            <span className="cv-endpoint-bal">
                                                Available: {formatCurrency(availableSourceBalance)}
                                            </span>
                                        </button>

                                        <button
                                            type="button"
                                            className="cv-swap-btn"
                                            onClick={handleSwapDirection}
                                            aria-label="Swap conversion direction"
                                            title="Swap Account ↔ Cash direction"
                                        >
                                            <ArrowLeftRight size={17} />
                                        </button>

                                        <button
                                            type="button"
                                            className="cv-endpoint-box"
                                            onClick={() => {
                                                if (isAccountToCash) setDirection('cash_to_account');
                                            }}
                                            title="Switch to Cash to Account"
                                        >
                                            <span className="cv-endpoint-tag">To (Credit)</span>
                                            <span className="cv-endpoint-title">
                                                {isAccountToCash ? (
                                                    <Banknote size={15} />
                                                ) : (
                                                    <Landmark size={15} />
                                                )}
                                                <span>{destLabel}</span>
                                            </span>
                                            <span className="cv-endpoint-bal">
                                                Current: {formatCurrency(currentDestBalance)}
                                            </span>
                                        </button>
                                    </div>

                                    {/* Amount Input + Quick Presets */}
                                    <div>
                                        <div className="cv-amount-head">
                                            <span>Conversion Amount *</span>
                                            <span className="cv-avail-badge">
                                                Available {sourceLabel}:{' '}
                                                {formatCurrency(availableSourceBalance)}
                                            </span>
                                        </div>
                                        <div className="cv-amount-input-wrap">
                                            <span className="cv-currency-prefix">₹</span>
                                            <input
                                                type="number"
                                                min="0.01"
                                                step="0.01"
                                                placeholder="0.00"
                                                value={amountInput}
                                                onChange={(e) => {
                                                    setAmountInput(e.target.value);
                                                    setFormError('');
                                                }}
                                                aria-label="Conversion amount"
                                                required
                                            />
                                        </div>
                                        <div className="cv-preset-row">
                                            {[25, 50, 75, 100].map((pct) => (
                                                <button
                                                    key={pct}
                                                    type="button"
                                                    className="cv-preset-chip"
                                                    disabled={availableSourceBalance <= 0}
                                                    onClick={() => applyPresetPct(pct)}
                                                >
                                                    {pct === 100 ? 'Max (100%)' : `${pct}%`}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="sp-form-grid">
                                        {entryMode === 'real_world_tracking' && (
                                            <label>
                                                {isAccountToCash
                                                    ? 'Withdrawal Date'
                                                    : 'Deposit Date'}
                                                <input
                                                    type="date"
                                                    value={txDate}
                                                    onChange={(e) => setTxDate(e.target.value)}
                                                />
                                            </label>
                                        )}
                                        <label
                                            style={
                                                entryMode === 'internal_conversion'
                                                    ? { gridColumn: '1 / -1' }
                                                    : undefined
                                            }
                                        >
                                            {entryMode === 'real_world_tracking'
                                                ? 'ATM / Bank Reference Note (Optional)'
                                                : 'Conversion Note (Optional)'}
                                            <input
                                                type="text"
                                                placeholder={
                                                    entryMode === 'real_world_tracking'
                                                        ? isAccountToCash
                                                            ? 'e.g., HDFC ATM withdrawal'
                                                            : 'e.g., Branch cash deposit'
                                                        : 'e.g., Petty cash allocation'
                                                }
                                                value={notes}
                                                onChange={(e) => setNotes(e.target.value)}
                                            />
                                        </label>
                                    </div>

                                    <div
                                        className={`cv-disclosure-box ${
                                            entryMode === 'real_world_tracking' ? 'real' : ''
                                        }`}
                                    >
                                        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                                        <span>
                                            {entryMode === 'internal_conversion'
                                                ? 'Internal Balance Conversion only updates your MONETRA Account and Cash balances. Actual bank transfers or ATM withdrawals require a configured banking integration.'
                                                : isAccountToCash
                                                  ? 'Recorded as a Real-World Cash Withdrawal for your tracking ledger. Your MONETRA Account balance decreases and Cash balance increases without counting as an expense.'
                                                  : 'Recorded as a Real-World Cash Deposit to Bank for your tracking ledger. Your Cash balance decreases and Account balance increases without counting as new earned income.'}
                                        </span>
                                    </div>

                                    {formError && <div className="sp-alert error">{formError}</div>}

                                    <div className="sp-form-actions">
                                        <button
                                            type="submit"
                                            className="dash-btn-primary"
                                            disabled={loading || submitting}
                                        >
                                            <ArrowLeftRight size={15} />
                                            <span>
                                                {isAccountToCash
                                                    ? 'Convert Account → Cash'
                                                    : 'Convert Cash → Account'}
                                            </span>
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>

                        {/* LIVE SUMMARY CARD */}
                        <aside className="dash-card cv-summary-card">
                            <div className="dash-card-head">
                                <span className="dash-icon-title">
                                    <ShieldCheck size={16} />
                                    <h3>Conversion Summary</h3>
                                </span>
                                <small>Live Preview</small>
                            </div>

                            <div className="cv-summary-list">
                                <div className="cv-summary-row">
                                    <span>Direction</span>
                                    <strong>
                                        {isAccountToCash
                                            ? 'Account → Cash'
                                            : 'Cash → Account'}
                                    </strong>
                                </div>
                                <div className="cv-summary-row">
                                    <span>Classification</span>
                                    <strong>
                                        {entryMode === 'internal_conversion'
                                            ? 'Internal Balance Conversion'
                                            : isAccountToCash
                                              ? 'Cash Withdrawal (Tracked)'
                                              : 'Cash Deposit (Tracked)'}
                                    </strong>
                                </div>
                                <div className="cv-summary-row">
                                    <span>Conversion Amount</span>
                                    <strong>
                                        {numericAmount > 0 ? formatCurrency(numericAmount) : '—'}
                                    </strong>
                                </div>
                                <div className="cv-summary-row">
                                    <span>Account Balance</span>
                                    <strong className="cv-bal-transition">
                                        <span>{formatCurrency(bankBalance)}</span>
                                        <ArrowRight size={12} className="cv-bal-arrow" />
                                        <span
                                            className={
                                                numericAmount > 0 && isAmountValid
                                                    ? isAccountToCash
                                                        ? 'expense'
                                                        : 'income'
                                                    : ''
                                            }
                                        >
                                            {formatCurrency(
                                                isAmountValid ? projectedBank : bankBalance
                                            )}
                                        </span>
                                    </strong>
                                </div>
                                <div className="cv-summary-row">
                                    <span>Cash Balance</span>
                                    <strong className="cv-bal-transition">
                                        <span>{formatCurrency(cashBalance)}</span>
                                        <ArrowRight size={12} className="cv-bal-arrow" />
                                        <span
                                            className={
                                                numericAmount > 0 && isAmountValid
                                                    ? isAccountToCash
                                                        ? 'income'
                                                        : 'expense'
                                                    : ''
                                            }
                                        >
                                            {formatCurrency(
                                                isAmountValid ? projectedCash : cashBalance
                                            )}
                                        </span>
                                    </strong>
                                </div>
                                <div className="cv-summary-row">
                                    <span>Total Money Impact</span>
                                    <strong>
                                        {formatCurrency(totalLiquidity)} (No Net Change)
                                    </strong>
                                </div>
                            </div>

                            <div className="sv-rule-note">
                                <Wallet
                                    size={13}
                                    style={{ verticalAlign: 'middle', marginRight: 6 }}
                                />
                                Conversions never inflate Earned Income or Expenses, never permit
                                negative balances, and execute inside one atomic Supabase database
                                transaction.
                            </div>
                        </aside>
                    </section>

                    {/* CONVERSION HISTORY */}
                    <section className="dash-card cv-history-card">
                        <div className="dash-card-head">
                            <h3>Conversion History ({filteredConversions.length})</h3>
                            <small>Verified atomic ledger</small>
                        </div>

                        <div className="cv-history-filters">
                            <div className="cal-search-box">
                                <Search size={14} />
                                <input
                                    type="text"
                                    placeholder="Search by Transaction ID (CONV-...) or note..."
                                    value={historySearch}
                                    onChange={(e) => setHistorySearch(e.target.value)}
                                />
                            </div>

                            <select
                                className="cal-filter-select"
                                value={typeFilter}
                                onChange={(e) =>
                                    setTypeFilter(e.target.value as 'all' | ConversionDirection)
                                }
                            >
                                <option value="all">All Directions</option>
                                <option value="account_to_cash">Account → Cash</option>
                                <option value="cash_to_account">Cash → Account</option>
                            </select>

                            <select
                                className="cal-filter-select"
                                value={modeFilter}
                                onChange={(e) =>
                                    setModeFilter(e.target.value as 'all' | ConversionEntryMode)
                                }
                            >
                                <option value="all">All Types</option>
                                <option value="internal_conversion">Internal Conversion</option>
                                <option value="real_world_tracking">Real-World Tracking</option>
                            </select>
                        </div>

                        {loading ? (
                            <div className="dash-skel" style={{ height: '160px' }} />
                        ) : filteredConversions.length === 0 ? (
                            <div className="dash-empty-box">
                                No conversion transactions recorded yet. Convert between Account and
                                Cash above to see full balance audit history.
                            </div>
                        ) : (
                            <>
                                <div className="dash-table-wrap cv-desktop-table">
                                    <table className="dash-table">
                                        <thead>
                                            <tr>
                                                <th>Transaction ID</th>
                                                <th>Conversion Type</th>
                                                <th className="align-right">Amount</th>
                                                <th>Previous Balance</th>
                                                <th>Updated Balance</th>
                                                <th>Date &amp; Time</th>
                                                <th>Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredConversions.map((row) => {
                                                const a2c =
                                                    row.conversion_type === 'account_to_cash';
                                                const isReal =
                                                    row.entry_mode === 'real_world_tracking';
                                                return (
                                                    <tr key={row.id}>
                                                        <td>
                                                            <div className="cv-ref-cell">
                                                                <span className="cv-ref-code">
                                                                    {row.reference_code}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    className="cv-copy-btn"
                                                                    onClick={() =>
                                                                        handleCopyRef(
                                                                            row.id,
                                                                            row.reference_code
                                                                        )
                                                                    }
                                                                    title="Copy Transaction ID"
                                                                    aria-label={`Copy ${row.reference_code}`}
                                                                >
                                                                    {copiedId === row.id ? (
                                                                        <Check size={12} />
                                                                    ) : (
                                                                        <Copy size={12} />
                                                                    )}
                                                                </button>
                                                            </div>
                                                            {row.notes && (
                                                                <small className="dash-muted">
                                                                    {row.notes}
                                                                </small>
                                                            )}
                                                        </td>
                                                        <td>
                                                            <span
                                                                className={`cv-dir-pill ${
                                                                    a2c ? 'a2c' : 'c2a'
                                                                }`}
                                                            >
                                                                {a2c
                                                                    ? 'Account → Cash'
                                                                    : 'Cash → Account'}
                                                            </span>
                                                            <div>
                                                                <span
                                                                    className={`cv-mode-pill ${
                                                                        isReal ? 'real' : ''
                                                                    }`}
                                                                >
                                                                    {isReal
                                                                        ? row.real_world_type ===
                                                                          'cash_withdrawal'
                                                                            ? 'Cash Withdrawal'
                                                                            : 'Cash Deposit'
                                                                        : 'Internal Conversion'}
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className="align-right tx-amt">
                                                            {formatCurrency(Number(row.amount))}
                                                        </td>
                                                        <td>
                                                            <div>
                                                                {a2c ? 'Acct' : 'Cash'}:{' '}
                                                                {formatCurrency(
                                                                    Number(
                                                                        row.from_previous_balance
                                                                    )
                                                                )}
                                                            </div>
                                                            <small className="dash-muted">
                                                                {a2c ? 'Cash' : 'Acct'}:{' '}
                                                                {formatCurrency(
                                                                    Number(row.to_previous_balance)
                                                                )}
                                                            </small>
                                                        </td>
                                                        <td>
                                                            <div>
                                                                {a2c ? 'Acct' : 'Cash'}:{' '}
                                                                <strong>
                                                                    {formatCurrency(
                                                                        Number(
                                                                            row.from_updated_balance
                                                                        )
                                                                    )}
                                                                </strong>
                                                            </div>
                                                            <small className="dash-muted">
                                                                {a2c ? 'Cash' : 'Acct'}:{' '}
                                                                {formatCurrency(
                                                                    Number(row.to_updated_balance)
                                                                )}
                                                            </small>
                                                        </td>
                                                        <td>{formatDateTime(row.converted_at)}</td>
                                                        <td>
                                                            <span
                                                                className={`dash-type-pill ${
                                                                    row.status === 'completed'
                                                                        ? 'income'
                                                                        : 'expense'
                                                                }`}
                                                            >
                                                                {row.status}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile Cards */}
                                <div className="cv-mobile-list">
                                    {filteredConversions.map((row) => {
                                        const a2c = row.conversion_type === 'account_to_cash';
                                        const isReal = row.entry_mode === 'real_world_tracking';
                                        return (
                                            <article key={row.id} className="cv-mobile-item">
                                                <div className="cv-mobile-top">
                                                    <div>
                                                        <span
                                                            className={`cv-dir-pill ${
                                                                a2c ? 'a2c' : 'c2a'
                                                            }`}
                                                        >
                                                            {a2c
                                                                ? 'Account → Cash'
                                                                : 'Cash → Account'}
                                                        </span>
                                                        <span
                                                            className={`cv-mode-pill ${
                                                                isReal ? 'real' : ''
                                                            }`}
                                                            style={{ marginLeft: 6 }}
                                                        >
                                                            {isReal
                                                                ? row.real_world_type ===
                                                                  'cash_withdrawal'
                                                                    ? 'Cash Withdrawal'
                                                                    : 'Cash Deposit'
                                                                : 'Internal'}
                                                        </span>
                                                    </div>
                                                    <strong>
                                                        {formatCurrency(Number(row.amount))}
                                                    </strong>
                                                </div>

                                                <div className="cv-ref-cell">
                                                    <span className="cv-ref-code">
                                                        {row.reference_code}
                                                    </span>
                                                    <span
                                                        className={`dash-type-pill ${
                                                            row.status === 'completed'
                                                                ? 'income'
                                                                : 'expense'
                                                        }`}
                                                    >
                                                        {row.status}
                                                    </span>
                                                </div>

                                                <div className="cv-mobile-meta">
                                                    <div>
                                                        <span>
                                                            Previous ({a2c ? 'Acct' : 'Cash'})
                                                        </span>
                                                        <strong>
                                                            {formatCurrency(
                                                                Number(row.from_previous_balance)
                                                            )}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>
                                                            Updated ({a2c ? 'Acct' : 'Cash'})
                                                        </span>
                                                        <strong>
                                                            {formatCurrency(
                                                                Number(row.from_updated_balance)
                                                            )}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>
                                                            Updated ({a2c ? 'Cash' : 'Acct'})
                                                        </span>
                                                        <strong>
                                                            {formatCurrency(
                                                                Number(row.to_updated_balance)
                                                            )}
                                                        </strong>
                                                    </div>
                                                    <div>
                                                        <span>Date &amp; Time</span>
                                                        <strong>
                                                            {formatDateTime(row.converted_at)}
                                                        </strong>
                                                    </div>
                                                </div>
                                                {row.notes && (
                                                    <small className="dash-muted">
                                                        Note: {row.notes}
                                                    </small>
                                                )}
                                            </article>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                    </section>
                </main>
            </div>

            {/* CONFIRMATION MODAL */}
            {showConfirmModal && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Confirm Conversion</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setShowConfirmModal(false)}
                                disabled={submitting}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <p className="sp-modal-text">
                            Confirm moving <strong>{formatCurrency(numericAmount)}</strong> from{' '}
                            <strong>{sourceLabel}</strong> to <strong>{destLabel}</strong> (
                            {entryMode === 'internal_conversion'
                                ? 'Internal Balance Conversion'
                                : isAccountToCash
                                  ? 'Cash Withdrawal Tracking'
                                  : 'Cash Deposit Tracking'}
                            )?
                        </p>

                        <div className="cv-receipt-grid">
                            <div>
                                <span>{sourceLabel}</span>
                                <strong>
                                    {formatCurrency(availableSourceBalance)} →{' '}
                                    {formatCurrency(projectedSource)}
                                </strong>
                            </div>
                            <div>
                                <span>{destLabel}</span>
                                <strong>
                                    {formatCurrency(currentDestBalance)} →{' '}
                                    {formatCurrency(projectedDest)}
                                </strong>
                            </div>
                        </div>

                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setShowConfirmModal(false)}
                                disabled={submitting}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleConfirmConversion}
                                disabled={submitting}
                            >
                                <CheckCircle2 size={14} />
                                <span>{submitting ? 'Converting...' : 'Confirm & Convert'}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
