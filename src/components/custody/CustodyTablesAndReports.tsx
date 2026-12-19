import { useMemo, useState } from 'react';
import {
    ArrowLeftRight,
    Download,
    Eye,
    Printer,
    RotateCcw,
    Search,
    Undo2,
    User,
} from 'lucide-react';
import {
    getCustodyStatusLabel,
    getCustodyStorageLabel,
    getCustodyTxTypeLabel,
    type CustodyHoldingStatus,
    type CustodyPersonRow,
    type CustodyStorageLocation,
    type CustodyTransactionRow,
    type CustodyTxType,
} from '../../services/custodyService';
import {
    computeCustodyReport,
    exportCustodyHoldingsToCsv,
    exportCustodyReportToCsv,
    exportCustodyTransactionsToCsv,
    type EnrichedCustodyHolding,
} from '../../utils/custodyAnalytics';
import {
    formatCurrency,
    formatShortDate,
    type AccountRecord,
} from '../../utils/financialCalculations';

const PAGE_SIZE = 10;

/* =========================================================
   1. ACTIVE HOLDINGS TABLE VIEW
   ========================================================= */
interface CustodyHoldingsTableProps {
    holdings: EnrichedCustodyHolding[];
    onReturnHolding: (holding: EnrichedCustodyHolding) => void;
    onTransferHolding: (holding: EnrichedCustodyHolding) => void;
    onViewPerson: (personId: string) => void;
}

export function CustodyHoldingsTable({
    holdings,
    onReturnHolding,
    onTransferHolding,
    onViewPerson,
}: CustodyHoldingsTableProps) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | CustodyHoldingStatus>('all');
    const [sortBy, setSortBy] = useState<
        'newest' | 'oldest' | 'highest_out' | 'lowest_out' | 'due_date'
    >('newest');
    const [page, setPage] = useState(1);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const rows = holdings.filter((h) => {
            if (statusFilter !== 'all' && h.effectiveStatus !== statusFilter) return false;
            if (q) {
                const hay = [h.personName, h.purpose || '', h.notes || '']
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        return [...rows].sort((a, b) => {
            if (sortBy === 'oldest') return a.received_date.localeCompare(b.received_date);
            if (sortBy === 'highest_out') return b.outstandingAmount - a.outstandingAmount;
            if (sortBy === 'lowest_out') return a.outstandingAmount - b.outstandingAmount;
            if (sortBy === 'due_date') {
                const da = a.expected_return_date || '9999-12-31';
                const db = b.expected_return_date || '9999-12-31';
                return da.localeCompare(db);
            }
            return b.received_date.localeCompare(a.received_date);
        });
    }, [holdings, search, statusFilter, sortBy]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    return (
        <section className="dash-card">
            <div className="dash-card-head dash-card-head-wrap">
                <h3>Custody Holdings ({filtered.length})</h3>
                <button
                    type="button"
                    className="dash-btn-outline sp-sm-btn"
                    onClick={() => exportCustodyHoldingsToCsv(filtered)}
                    disabled={filtered.length === 0}
                >
                    <Download size={14} />
                    <span>Export CSV</span>
                </button>
            </div>

            <div className="cs-filter-row">
                <div className="cal-search-box">
                    <Search size={14} />
                    <input
                        type="text"
                        placeholder="Search person, purpose, notes..."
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
                        setStatusFilter(e.target.value as 'all' | CustodyHoldingStatus);
                        setPage(1);
                    }}
                >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="partially_returned">Partially Returned</option>
                    <option value="fully_returned">Fully Returned</option>
                    <option value="overdue">Overdue</option>
                    <option value="reversed">Reversed</option>
                </select>

                <select
                    className="cal-filter-select"
                    value={sortBy}
                    onChange={(e) =>
                        setSortBy(
                            e.target.value as
                                | 'newest'
                                | 'oldest'
                                | 'highest_out'
                                | 'lowest_out'
                                | 'due_date'
                        )
                    }
                >
                    <option value="newest">Newest Received</option>
                    <option value="oldest">Oldest Received</option>
                    <option value="highest_out">Highest Outstanding</option>
                    <option value="lowest_out">Lowest Outstanding</option>
                    <option value="due_date">Expected Return Date</option>
                </select>
            </div>

            {paged.length === 0 ? (
                <div className="dash-empty-box">No matching custody holdings found.</div>
            ) : (
                <>
                    <div className="dash-table-wrap cs-desktop-table">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Person Name</th>
                                    <th className="align-right">Original</th>
                                    <th className="align-right">Returned</th>
                                    <th className="align-right">Outstanding</th>
                                    <th className="align-right">Cash Held</th>
                                    <th className="align-right">Bank Held</th>
                                    <th>Received Date</th>
                                    <th>Expected Return</th>
                                    <th>Status</th>
                                    <th className="align-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paged.map((h) => (
                                    <tr key={h.id}>
                                        <td className="tx-name">
                                            <button
                                                type="button"
                                                className="cs-person-link"
                                                onClick={() => onViewPerson(h.person_id)}
                                            >
                                                {h.personName}
                                            </button>
                                            {h.purpose && (
                                                <div className="cs-sub-muted">{h.purpose}</div>
                                            )}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(h.original_amount))}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(Number(h.returned_amount))}
                                        </td>
                                        <td className="align-right tx-amt warn">
                                            {formatCurrency(h.outstandingAmount)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(h.cash_held))}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(h.bank_held))}
                                        </td>
                                        <td>{formatShortDate(h.received_date)}</td>
                                        <td>
                                            {h.expected_return_date
                                                ? formatShortDate(h.expected_return_date)
                                                : '—'}
                                        </td>
                                        <td>
                                            <span
                                                className={`cs-status-pill ${h.effectiveStatus}`}
                                            >
                                                {getCustodyStatusLabel(h.effectiveStatus)}
                                            </span>
                                        </td>
                                        <td className="align-right">
                                            <div className="cal-row-actions">
                                                {h.outstandingAmount > 0 &&
                                                    h.effectiveStatus !== 'reversed' && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                title="Return Money"
                                                                onClick={() => onReturnHolding(h)}
                                                            >
                                                                <Undo2 size={13} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                title="Transfer Cash ↔ Bank"
                                                                onClick={() => onTransferHolding(h)}
                                                            >
                                                                <ArrowLeftRight size={13} />
                                                            </button>
                                                        </>
                                                    )}
                                                <button
                                                    type="button"
                                                    title="View Person"
                                                    onClick={() => onViewPerson(h.person_id)}
                                                >
                                                    <User size={13} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="cs-mobile-cards">
                        {paged.map((h) => (
                            <div key={h.id} className="cs-mobile-card">
                                <div className="cs-mobile-top">
                                    <div>
                                        <strong>{h.personName}</strong>
                                        <small>{h.purpose || 'Safe-keeping'}</small>
                                    </div>
                                    <span className={`cs-status-pill ${h.effectiveStatus}`}>
                                        {getCustodyStatusLabel(h.effectiveStatus)}
                                    </span>
                                </div>
                                <div className="cs-mobile-stats">
                                    <div>
                                        <span>Original</span>
                                        <strong>{formatCurrency(Number(h.original_amount))}</strong>
                                    </div>
                                    <div>
                                        <span>Returned</span>
                                        <strong className="income">
                                            {formatCurrency(Number(h.returned_amount))}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Outstanding</span>
                                        <strong className="warn">
                                            {formatCurrency(h.outstandingAmount)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Cash / Bank</span>
                                        <strong>
                                            {formatCurrency(Number(h.cash_held))} /{' '}
                                            {formatCurrency(Number(h.bank_held))}
                                        </strong>
                                    </div>
                                </div>
                                <div className="cs-mobile-foot">
                                    <small>
                                        Received: {formatShortDate(h.received_date)}
                                        {h.expected_return_date
                                            ? ` • Due: ${formatShortDate(h.expected_return_date)}`
                                            : ''}
                                    </small>
                                    {h.outstandingAmount > 0 &&
                                        h.effectiveStatus !== 'reversed' && (
                                            <div className="cs-mobile-actions">
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onReturnHolding(h)}
                                                >
                                                    Return
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onTransferHolding(h)}
                                                >
                                                    Transfer
                                                </button>
                                            </div>
                                        )}
                                </div>
                            </div>
                        ))}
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
    );
}

/* =========================================================
   2. CUSTODY TRANSACTION HISTORY VIEW
   ========================================================= */
interface CustodyTransactionsViewProps {
    transactions: CustodyTransactionRow[];
    people: CustodyPersonRow[];
    accounts: AccountRecord[];
    onViewTx: (tx: CustodyTransactionRow) => void;
    onRequestReverse: (tx: CustodyTransactionRow) => void;
}

export function CustodyTransactionsView({
    transactions,
    people,
    accounts,
    onViewTx,
    onRequestReverse,
}: CustodyTransactionsViewProps) {
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<'all' | CustodyTxType>('all');
    const [locFilter, setLocFilter] = useState<'all' | CustodyStorageLocation>('all');
    const [personFilter, setPersonFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [page, setPage] = useState(1);

    const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
    const accountsMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return transactions.filter((tx) => {
            if (typeFilter !== 'all' && tx.transaction_type !== typeFilter) return false;
            if (locFilter !== 'all' && tx.storage_location !== locFilter) return false;
            if (personFilter !== 'all' && tx.person_id !== personFilter) return false;
            if (dateFrom && tx.transaction_date < dateFrom) return false;
            if (dateTo && tx.transaction_date > dateTo) return false;
            if (q) {
                const personName = tx.person_id ? peopleMap.get(tx.person_id)?.name ?? '' : '';
                const hay = [tx.id, personName, tx.notes || '', tx.transaction_type]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [transactions, typeFilter, locFilter, personFilter, dateFrom, dateTo, search, peopleMap]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    const getAcctLabel = (tx: CustodyTransactionRow): string => {
        const acct = tx.account_id ? accountsMap.get(tx.account_id) : undefined;
        if (!acct) {
            return tx.storage_location === 'cash'
                ? 'Cash'
                : tx.storage_location === 'bank'
                  ? 'Bank'
                  : 'Cash ↔ Bank';
        }
        return acct.account_type === 'bank' ? 'Bank Account' : 'Cash Wallet';
    };

    return (
        <section className="dash-card">
            <div className="dash-card-head dash-card-head-wrap">
                <h3>Custody Transaction History ({filtered.length})</h3>
                <button
                    type="button"
                    className="dash-btn-outline sp-sm-btn"
                    onClick={() =>
                        exportCustodyTransactionsToCsv(filtered, peopleMap, accountsMap)
                    }
                    disabled={filtered.length === 0}
                >
                    <Download size={14} />
                    <span>Export CSV</span>
                </button>
            </div>

            <div className="cs-tx-filters">
                <div className="cal-search-box">
                    <Search size={14} />
                    <input
                        type="text"
                        placeholder="Search ID, person, notes..."
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(1);
                        }}
                    />
                </div>

                <select
                    className="cal-filter-select"
                    value={typeFilter}
                    onChange={(e) => {
                        setTypeFilter(e.target.value as 'all' | CustodyTxType);
                        setPage(1);
                    }}
                >
                    <option value="all">All Types</option>
                    <option value="money_received">Money Received</option>
                    <option value="money_returned">Money Returned</option>
                    <option value="cash_to_bank">Cash to Bank Transfer</option>
                    <option value="bank_to_cash">Bank to Cash Transfer</option>
                    <option value="adjustment">Adjustment</option>
                    <option value="reversal">Reversal</option>
                </select>

                <select
                    className="cal-filter-select"
                    value={locFilter}
                    onChange={(e) => {
                        setLocFilter(e.target.value as 'all' | CustodyStorageLocation);
                        setPage(1);
                    }}
                >
                    <option value="all">All Locations</option>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank</option>
                    <option value="cash_to_bank">Cash → Bank</option>
                    <option value="bank_to_cash">Bank → Cash</option>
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
                    {people.map((p) => (
                        <option key={p.id} value={p.id}>
                            {p.name}
                        </option>
                    ))}
                </select>

                <label className="sp-date-filter">
                    <span>From</span>
                    <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => {
                            setDateFrom(e.target.value);
                            setPage(1);
                        }}
                    />
                </label>
                <label className="sp-date-filter">
                    <span>To</span>
                    <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => {
                            setDateTo(e.target.value);
                            setPage(1);
                        }}
                    />
                </label>
            </div>

            {paged.length === 0 ? (
                <div className="dash-empty-box">No custody transactions match your filters.</div>
            ) : (
                <>
                    <div className="dash-table-wrap cs-desktop-table">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Transaction ID</th>
                                    <th>Date</th>
                                    <th>Person</th>
                                    <th>Transaction Type</th>
                                    <th className="align-right">Amount</th>
                                    <th>Storage Location</th>
                                    <th>Account</th>
                                    <th>Notes</th>
                                    <th className="align-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paged.map((tx) => {
                                    const personName = tx.person_id
                                        ? peopleMap.get(tx.person_id)?.name ?? 'Unknown'
                                        : 'Custody Pool';
                                    const isReceipt = tx.transaction_type === 'money_received';
                                    const isReturn = tx.transaction_type === 'money_returned';
                                    const canReverse =
                                        !tx.is_reversed &&
                                        tx.transaction_type !== 'reversal' &&
                                        tx.transaction_type !== 'adjustment';

                                    return (
                                        <tr
                                            key={tx.id}
                                            className={tx.is_reversed ? 'cs-row-reversed' : ''}
                                        >
                                            <td>
                                                <code className="cs-id-chip" title={tx.id}>
                                                    CT-{tx.id.slice(0, 8).toUpperCase()}
                                                </code>
                                            </td>
                                            <td>{formatShortDate(tx.transaction_date)}</td>
                                            <td className="tx-name">{personName}</td>
                                            <td>
                                                <span>
                                                    {getCustodyTxTypeLabel(tx.transaction_type)}
                                                </span>
                                                {tx.is_reversed && (
                                                    <span className="cs-rev-badge">Reversed</span>
                                                )}
                                            </td>
                                            <td
                                                className={`align-right tx-amt ${
                                                    isReceipt
                                                        ? 'income'
                                                        : isReturn
                                                          ? 'expense'
                                                          : ''
                                                }`}
                                            >
                                                {isReceipt ? '+' : isReturn ? '−' : ''}
                                                {formatCurrency(Number(tx.amount))}
                                            </td>
                                            <td>{getCustodyStorageLabel(tx.storage_location)}</td>
                                            <td>{getAcctLabel(tx)}</td>
                                            <td className="sp-desc-cell">{tx.notes || '—'}</td>
                                            <td className="align-right">
                                                <div className="cal-row-actions">
                                                    <button
                                                        type="button"
                                                        title="View Transaction Details"
                                                        onClick={() => onViewTx(tx)}
                                                    >
                                                        <Eye size={13} />
                                                    </button>
                                                    {canReverse && (
                                                        <button
                                                            type="button"
                                                            title="Reverse Transaction"
                                                            onClick={() => onRequestReverse(tx)}
                                                        >
                                                            <RotateCcw size={13} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <div className="cs-mobile-cards">
                        {paged.map((tx) => {
                            const personName = tx.person_id
                                ? peopleMap.get(tx.person_id)?.name ?? 'Unknown'
                                : 'Custody Pool';
                            const canReverse =
                                !tx.is_reversed &&
                                tx.transaction_type !== 'reversal' &&
                                tx.transaction_type !== 'adjustment';

                            return (
                                <div
                                    key={tx.id}
                                    className={`cs-mobile-card ${
                                        tx.is_reversed ? 'cs-row-reversed' : ''
                                    }`}
                                >
                                    <div className="cs-mobile-top">
                                        <div>
                                            <strong>{personName}</strong>
                                            <small>
                                                CT-{tx.id.slice(0, 8).toUpperCase()} •{' '}
                                                {getCustodyTxTypeLabel(tx.transaction_type)}
                                            </small>
                                        </div>
                                        <strong>{formatCurrency(Number(tx.amount))}</strong>
                                    </div>
                                    <div className="cs-mobile-foot">
                                        <small>
                                            {formatShortDate(tx.transaction_date)} •{' '}
                                            {getCustodyStorageLabel(tx.storage_location)}
                                            {tx.is_reversed ? ' • Reversed' : ''}
                                        </small>
                                        <div className="cs-mobile-actions">
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-sm-btn"
                                                onClick={() => onViewTx(tx)}
                                            >
                                                Details
                                            </button>
                                            {canReverse && (
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onRequestReverse(tx)}
                                                >
                                                    Reverse
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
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
    );
}

/* =========================================================
   3. CUSTODY REPORTS VIEW
   ========================================================= */
interface CustodyReportsViewProps {
    holdings: EnrichedCustodyHolding[];
    transactions: CustodyTransactionRow[];
    peopleMap: Map<string, CustodyPersonRow>;
}

export function CustodyReportsView({
    holdings,
    transactions,
    peopleMap,
}: CustodyReportsViewProps) {
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    const report = useMemo(
        () => computeCustodyReport(holdings, transactions, peopleMap, dateFrom, dateTo),
        [holdings, transactions, peopleMap, dateFrom, dateTo]
    );

    return (
        <div className="sp-analytics-stack">
            <section className="dash-card">
                <div className="dash-card-head dash-card-head-wrap">
                    <div>
                        <h3>Custody Summary &amp; Audit Report</h3>
                        <small>
                            Filter receipts/returns by date range and export reconciliation sheets
                        </small>
                    </div>
                    <div className="sp-report-actions">
                        <button
                            type="button"
                            className="dash-btn-outline sp-sm-btn"
                            onClick={() => exportCustodyReportToCsv(report, dateFrom, dateTo)}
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
                            <span>Print Report</span>
                        </button>
                    </div>
                </div>

                <div className="sp-custom-range" style={{ marginBottom: 14 }}>
                    <label className="sp-date-filter">
                        <span>From Date</span>
                        <input
                            type="date"
                            value={dateFrom}
                            onChange={(e) => setDateFrom(e.target.value)}
                        />
                    </label>
                    <label className="sp-date-filter">
                        <span>To Date</span>
                        <input
                            type="date"
                            value={dateTo}
                            onChange={(e) => setDateTo(e.target.value)}
                        />
                    </label>
                    {(dateFrom || dateTo) && (
                        <button
                            type="button"
                            className="dash-btn-ghost sp-sm-btn"
                            onClick={() => {
                                setDateFrom('');
                                setDateTo('');
                            }}
                        >
                            Clear Dates
                        </button>
                    )}
                </div>

                <div className="cs-report-kpis">
                    <div className="sp-report-item">
                        <span>Total Received (Period)</span>
                        <strong className="income">{formatCurrency(report.totalReceived)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Total Returned (Period)</span>
                        <strong>{formatCurrency(report.totalReturned)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Current Outstanding</span>
                        <strong className="warn">{formatCurrency(report.currentOutstanding)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Cash Held</span>
                        <strong>{formatCurrency(report.cashHeld)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Bank Held</span>
                        <strong>{formatCurrency(report.bankHeld)}</strong>
                    </div>
                </div>
            </section>

            <div className="sp-two-col">
                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>Monthly Receipts</h3>
                        <small>{report.monthlyReceipts.length} month(s)</small>
                    </div>
                    {report.monthlyReceipts.length === 0 ? (
                        <div className="dash-empty-box compact">No custody receipts in period.</div>
                    ) : (
                        <div className="dash-stat-list">
                            {report.monthlyReceipts.map((m) => (
                                <div key={m.ym}>
                                    <span>{m.label}</span>
                                    <strong className="income">{formatCurrency(m.amount)}</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>Monthly Returns</h3>
                        <small>{report.monthlyReturns.length} month(s)</small>
                    </div>
                    {report.monthlyReturns.length === 0 ? (
                        <div className="dash-empty-box compact">No custody returns in period.</div>
                    ) : (
                        <div className="dash-stat-list">
                            {report.monthlyReturns.map((m) => (
                                <div key={m.ym}>
                                    <span>{m.label}</span>
                                    <strong>{formatCurrency(m.amount)}</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Person-Wise Outstanding Breakdown</h3>
                    <small>{report.personWiseOutstanding.length} person(s)</small>
                </div>
                {report.personWiseOutstanding.length === 0 ? (
                    <div className="dash-empty-box compact">No person custody balances yet.</div>
                ) : (
                    <div className="dash-table-wrap">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Person</th>
                                    <th className="align-right">Total Received</th>
                                    <th className="align-right">Total Returned</th>
                                    <th className="align-right">Cash Held</th>
                                    <th className="align-right">Bank Held</th>
                                    <th className="align-right">Current Outstanding</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.personWiseOutstanding.map((row) => (
                                    <tr key={row.personId}>
                                        <td className="tx-name">{row.personName}</td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.received)}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(row.returned)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.cashHeld)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.bankHeld)}
                                        </td>
                                        <td className="align-right tx-amt warn">
                                            {formatCurrency(row.outstanding)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Overdue Holdings ({report.overdueHoldings.length})</h3>
                    <small>Expected return date passed with remaining balance</small>
                </div>
                {report.overdueHoldings.length === 0 ? (
                    <div className="dash-empty-box compact">No overdue custody holdings.</div>
                ) : (
                    <div className="dash-table-wrap">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Person</th>
                                    <th>Purpose</th>
                                    <th>Expected Return</th>
                                    <th className="align-right">Cash Held</th>
                                    <th className="align-right">Bank Held</th>
                                    <th className="align-right">Outstanding</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.overdueHoldings.map((h) => (
                                    <tr key={h.id}>
                                        <td className="tx-name">{h.personName}</td>
                                        <td>{h.purpose || '—'}</td>
                                        <td>
                                            {h.expected_return_date
                                                ? formatShortDate(h.expected_return_date)
                                                : '—'}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(h.cash_held))}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(h.bank_held))}
                                        </td>
                                        <td className="align-right tx-amt expense">
                                            {formatCurrency(h.outstandingAmount)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}
