import { useMemo, useState } from 'react';
import {
    ArrowLeftRight,
    Download,
    Eye,
    Paperclip,
    Pencil,
    Printer,
    RotateCcw,
    Search,
    ShoppingBag,
    Trash2,
    Undo2,
    User,
    Wallet,
} from 'lucide-react';
import {
    getCustodyAttachmentSignedUrl,
    getCustodyStatusLabel,
    type CustodyHoldingStatus,
    type CustodyLoanStatus,
    type CustodyPersonRow,
    type CustodyTransactionRow,
    type CustodyTxType,
} from '../../services/custodyService';
import {
    computeCustodyReport,
    exportCustodyHoldingsToCsv,
    exportCustodyLoansToCsv,
    exportCustodyReportToCsv,
    exportCustodyTransactionsToCsv,
    type EnrichedCustodyHolding,
    type EnrichedCustodyLoan,
    type UnifiedCustodyActivity,
} from '../../utils/custodyAnalytics';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';

const PAGE_SIZE = 10;

async function openAttachment(path: string): Promise<void> {
    const url = await getCustodyAttachmentSignedUrl(path);
    if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
    }
}

/* =========================================================
   1. ACTIVE HOLDINGS TABLE VIEW (MONEY HELD FOR OTHERS)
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
                                    <th>Expected Collection</th>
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
                                                {h.receipt_path && (
                                                    <button
                                                        type="button"
                                                        title="Open Receipt Attachment"
                                                        onClick={() =>
                                                            void openAttachment(h.receipt_path!)
                                                        }
                                                    >
                                                        <Paperclip size={13} />
                                                    </button>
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
                                    <div className="cs-mobile-actions">
                                        {h.receipt_path && (
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-sm-btn"
                                                onClick={() => void openAttachment(h.receipt_path!)}
                                            >
                                                Receipt
                                            </button>
                                        )}
                                        {h.outstandingAmount > 0 &&
                                            h.effectiveStatus !== 'reversed' && (
                                                <>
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
                                                </>
                                            )}
                                    </div>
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
   2. BORROWED LOANS TABLE VIEW (MONEY BORROWED FROM OTHERS)
   ========================================================= */
interface CustodyLoansTableProps {
    loans: EnrichedCustodyLoan[];
    onRepayLoan: (loan: EnrichedCustodyLoan) => void;
    onSpendInSpendly: () => void;
    onViewPerson: (personId: string) => void;
}

export function CustodyLoansTable({
    loans,
    onRepayLoan,
    onSpendInSpendly,
    onViewPerson,
}: CustodyLoansTableProps) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | CustodyLoanStatus>('all');
    const [sortBy, setSortBy] = useState<
        'newest' | 'oldest' | 'highest_out' | 'lowest_out' | 'due_date'
    >('newest');
    const [page, setPage] = useState(1);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const rows = loans.filter((l) => {
            if (statusFilter !== 'all' && l.effectiveStatus !== statusFilter) return false;
            if (q) {
                const hay = [l.personName, l.purpose || '', l.notes || '']
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        return [...rows].sort((a, b) => {
            if (sortBy === 'oldest') return a.borrowed_date.localeCompare(b.borrowed_date);
            if (sortBy === 'highest_out') return b.outstandingPrincipal - a.outstandingPrincipal;
            if (sortBy === 'lowest_out') return a.outstandingPrincipal - b.outstandingPrincipal;
            if (sortBy === 'due_date') {
                const da = a.expected_repayment_date || '9999-12-31';
                const db = b.expected_repayment_date || '9999-12-31';
                return da.localeCompare(db);
            }
            return b.borrowed_date.localeCompare(a.borrowed_date);
        });
    }, [loans, search, statusFilter, sortBy]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    return (
        <section className="dash-card">
            <div className="dash-card-head dash-card-head-wrap">
                <h3>Borrowed Loans ({filtered.length})</h3>
                <button
                    type="button"
                    className="dash-btn-outline sp-sm-btn"
                    onClick={() => exportCustodyLoansToCsv(filtered)}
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
                        placeholder="Search lender, purpose, notes..."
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
                        setStatusFilter(e.target.value as 'all' | CustodyLoanStatus);
                        setPage(1);
                    }}
                >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="partially_repaid">Partially Repaid</option>
                    <option value="fully_repaid">Fully Repaid</option>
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
                    <option value="newest">Newest Borrowed</option>
                    <option value="oldest">Oldest Borrowed</option>
                    <option value="highest_out">Highest Outstanding</option>
                    <option value="lowest_out">Lowest Outstanding</option>
                    <option value="due_date">Expected Repayment Date</option>
                </select>
            </div>

            {paged.length === 0 ? (
                <div className="dash-empty-box">No matching borrowed loan records found.</div>
            ) : (
                <>
                    <div className="dash-table-wrap cs-desktop-table">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Lender</th>
                                    <th className="align-right">Borrowed</th>
                                    <th className="align-right">Spent (Spendly)</th>
                                    <th className="align-right">Repaid</th>
                                    <th className="align-right">Outstanding</th>
                                    <th className="align-right">Interest Paid</th>
                                    <th>Received Into</th>
                                    <th>Borrowed Date</th>
                                    <th>Expected Repay</th>
                                    <th>Status</th>
                                    <th className="align-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paged.map((l) => (
                                    <tr key={l.id}>
                                        <td className="tx-name">
                                            <button
                                                type="button"
                                                className="cs-person-link"
                                                onClick={() => onViewPerson(l.person_id)}
                                            >
                                                {l.personName}
                                            </button>
                                            {l.purpose && (
                                                <div className="cs-sub-muted">{l.purpose}</div>
                                            )}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(l.principal_amount))}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(l.amount_spent))}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(Number(l.repaid_amount))}
                                        </td>
                                        <td className="align-right tx-amt expense">
                                            {formatCurrency(l.outstandingPrincipal)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(Number(l.interest_paid))}
                                        </td>
                                        <td>
                                            {l.storage_location === 'cash' ? 'Cash' : 'Bank'}
                                        </td>
                                        <td>{formatShortDate(l.borrowed_date)}</td>
                                        <td>
                                            {l.expected_repayment_date
                                                ? formatShortDate(l.expected_repayment_date)
                                                : '—'}
                                        </td>
                                        <td>
                                            <span
                                                className={`cs-status-pill ${l.effectiveStatus}`}
                                            >
                                                {getCustodyStatusLabel(l.effectiveStatus)}
                                            </span>
                                        </td>
                                        <td className="align-right">
                                            <div className="cal-row-actions">
                                                {l.outstandingPrincipal > 0 &&
                                                    l.effectiveStatus !== 'reversed' && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                title="Repay Loan"
                                                                onClick={() => onRepayLoan(l)}
                                                            >
                                                                <Wallet size={13} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                title="Spend Using Borrowed Funds in Spendly"
                                                                onClick={onSpendInSpendly}
                                                            >
                                                                <ShoppingBag size={13} />
                                                            </button>
                                                        </>
                                                    )}
                                                {l.attachment_path && (
                                                    <button
                                                        type="button"
                                                        title="Open Loan Attachment"
                                                        onClick={() =>
                                                            void openAttachment(l.attachment_path!)
                                                        }
                                                    >
                                                        <Paperclip size={13} />
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    title="View Lender"
                                                    onClick={() => onViewPerson(l.person_id)}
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
                        {paged.map((l) => (
                            <div key={l.id} className="cs-mobile-card">
                                <div className="cs-mobile-top">
                                    <div>
                                        <strong>{l.personName}</strong>
                                        <small>
                                            {l.purpose || 'Borrowed Loan'} •{' '}
                                            {l.storage_location === 'cash' ? 'Cash' : 'Bank'}
                                        </small>
                                    </div>
                                    <span className={`cs-status-pill ${l.effectiveStatus}`}>
                                        {getCustodyStatusLabel(l.effectiveStatus)}
                                    </span>
                                </div>
                                <div className="cs-mobile-stats">
                                    <div>
                                        <span>Borrowed</span>
                                        <strong>
                                            {formatCurrency(Number(l.principal_amount))}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Spent</span>
                                        <strong>{formatCurrency(Number(l.amount_spent))}</strong>
                                    </div>
                                    <div>
                                        <span>Repaid</span>
                                        <strong className="income">
                                            {formatCurrency(Number(l.repaid_amount))}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Outstanding</span>
                                        <strong className="expense">
                                            {formatCurrency(l.outstandingPrincipal)}
                                        </strong>
                                    </div>
                                </div>
                                <div className="cs-mobile-foot">
                                    <small>
                                        Borrowed: {formatShortDate(l.borrowed_date)}
                                        {l.expected_repayment_date
                                            ? ` • Due: ${formatShortDate(l.expected_repayment_date)}`
                                            : ''}
                                    </small>
                                    <div className="cs-mobile-actions">
                                        {l.attachment_path && (
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-sm-btn"
                                                onClick={() =>
                                                    void openAttachment(l.attachment_path!)
                                                }
                                            >
                                                File
                                            </button>
                                        )}
                                        {l.outstandingPrincipal > 0 &&
                                            l.effectiveStatus !== 'reversed' && (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="dash-btn-outline sp-sm-btn"
                                                        onClick={() => onRepayLoan(l)}
                                                    >
                                                        Repay
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="dash-btn-outline sp-sm-btn"
                                                        onClick={onSpendInSpendly}
                                                    >
                                                        Spendly
                                                    </button>
                                                </>
                                            )}
                                    </div>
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
   3. UNIFIED CUSTODY TRANSACTION HISTORY VIEW
   ========================================================= */
interface CustodyTransactionsViewProps {
    activities: UnifiedCustodyActivity[];
    people: CustodyPersonRow[];
    onViewTx: (tx: CustodyTransactionRow) => void;
    onEditActivity: (activity: UnifiedCustodyActivity) => void;
    onDeleteActivity: (activity: UnifiedCustodyActivity) => void;
    onRequestReverse: (tx: CustodyTransactionRow) => void;
}

export function CustodyTransactionsView({
    activities,
    people,
    onViewTx,
    onEditActivity,
    onDeleteActivity,
    onRequestReverse,
}: CustodyTransactionsViewProps) {
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<'all' | CustodyTxType>('all');
    const [locFilter, setLocFilter] = useState<'all' | 'cash' | 'bank'>('all');
    const [personFilter, setPersonFilter] = useState('all');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [page, setPage] = useState(1);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return activities.filter((a) => {
            if (typeFilter !== 'all' && a.txType !== typeFilter) return false;
            if (locFilter !== 'all') {
                const lowerStorage = a.storageLabel.toLowerCase();
                if (locFilter === 'cash' && !lowerStorage.includes('cash')) return false;
                if (locFilter === 'bank' && !lowerStorage.includes('bank')) return false;
            }
            if (personFilter !== 'all' && a.personId !== personFilter) return false;
            if (dateFrom && a.date < dateFrom) return false;
            if (dateTo && a.date > dateTo) return false;
            if (q) {
                const hay = [a.originalId, a.personName, a.typeLabel, a.notes || '']
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [activities, typeFilter, locFilter, personFilter, dateFrom, dateTo, search]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    return (
        <section className="dash-card">
            <div className="dash-card-head dash-card-head-wrap">
                <h3>Custody &amp; Borrowing Transaction History ({filtered.length})</h3>
                <button
                    type="button"
                    className="dash-btn-outline sp-sm-btn"
                    onClick={() => exportCustodyTransactionsToCsv(filtered)}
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
                    <option value="money_received">Money Received for Safekeeping</option>
                    <option value="money_returned">Money Returned to Owner</option>
                    <option value="money_borrowed">Money Borrowed</option>
                    <option value="borrowed_spending">Borrowed Money Spending</option>
                    <option value="loan_repayment">Loan Repayment</option>
                    <option value="interest_payment">Interest Payment</option>
                    <option value="cash_to_bank">Cash to Bank Transfer</option>
                    <option value="bank_to_cash">Bank to Cash Transfer</option>
                    <option value="adjustment">Adjustment</option>
                    <option value="reversal">Reversal</option>
                </select>

                <select
                    className="cal-filter-select"
                    value={locFilter}
                    onChange={(e) => {
                        setLocFilter(e.target.value as 'all' | 'cash' | 'bank');
                        setPage(1);
                    }}
                >
                    <option value="all">Cash &amp; Bank</option>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank</option>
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
                <div className="dash-empty-box">No transactions match your filters.</div>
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
                                    <th>Location</th>
                                    <th>Account / Source</th>
                                    <th>Notes</th>
                                    <th className="align-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paged.map((a) => {
                                    const isInflow =
                                        a.txType === 'money_received' ||
                                        a.txType === 'money_borrowed';
                                    const isOutflow =
                                        a.txType === 'money_returned' ||
                                        a.txType === 'loan_repayment' ||
                                        a.txType === 'borrowed_spending' ||
                                        a.txType === 'interest_payment';
                                    const raw = a.rawTx;
                                    const canEdit =
                                        !a.isReversed &&
                                        a.txType !== 'reversal' &&
                                        a.txType !== 'adjustment' &&
                                        a.txType !== 'interest_payment';
                                    const canDelete =
                                        !a.isReversed &&
                                        a.txType !== 'reversal' &&
                                        a.txType !== 'adjustment';
                                    const canReverse =
                                        Boolean(raw) &&
                                        !a.isReversed &&
                                        a.txType !== 'reversal' &&
                                        a.txType !== 'adjustment' &&
                                        a.txType !== 'interest_payment';

                                    return (
                                        <tr
                                            key={a.id}
                                            className={a.isReversed ? 'cs-row-reversed' : ''}
                                        >
                                            <td>
                                                <code className="cs-id-chip" title={a.originalId}>
                                                    {a.sourceKind === 'spendly_borrowed' ? 'SP' : 'CT'}-
                                                    {a.originalId.slice(0, 8).toUpperCase()}
                                                </code>
                                            </td>
                                            <td>{formatShortDate(a.date)}</td>
                                            <td className="tx-name">{a.personName}</td>
                                            <td>
                                                <span>{a.typeLabel}</span>
                                                {a.isReversed && (
                                                    <span className="cs-rev-badge">Reversed</span>
                                                )}
                                            </td>
                                            <td
                                                className={`align-right tx-amt ${
                                                    isInflow
                                                        ? 'income'
                                                        : isOutflow
                                                          ? 'expense'
                                                          : ''
                                                }`}
                                            >
                                                {isInflow ? '+' : isOutflow ? '−' : ''}
                                                {formatCurrency(a.amount)}
                                            </td>
                                            <td>{a.storageLabel}</td>
                                            <td>{a.accountLabel}</td>
                                            <td className="sp-desc-cell">{a.notes || '—'}</td>
                                            <td className="align-right">
                                                <div className="cal-row-actions">
                                                    {raw && (
                                                        <button
                                                            type="button"
                                                            title="View Transaction Details"
                                                            onClick={() => onViewTx(raw)}
                                                        >
                                                            <Eye size={13} />
                                                        </button>
                                                    )}
                                                    {canEdit && (
                                                        <button
                                                            type="button"
                                                            title="Edit Transaction"
                                                            onClick={() => onEditActivity(a)}
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                    )}
                                                    {canDelete && (
                                                        <button
                                                            type="button"
                                                            title="Delete Transaction"
                                                            onClick={() => onDeleteActivity(a)}
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    )}
                                                    {raw && canReverse && (
                                                        <button
                                                            type="button"
                                                            title="Reverse Transaction (Keep Audit Entry)"
                                                            onClick={() => onRequestReverse(raw)}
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
                        {paged.map((a) => {
                            const raw = a.rawTx;
                            const canEdit =
                                !a.isReversed &&
                                a.txType !== 'reversal' &&
                                a.txType !== 'adjustment' &&
                                a.txType !== 'interest_payment';
                            const canDelete =
                                !a.isReversed &&
                                a.txType !== 'reversal' &&
                                a.txType !== 'adjustment';
                            const canReverse =
                                Boolean(raw) &&
                                !a.isReversed &&
                                a.txType !== 'reversal' &&
                                a.txType !== 'adjustment' &&
                                a.txType !== 'interest_payment';

                            return (
                                <div
                                    key={a.id}
                                    className={`cs-mobile-card ${
                                        a.isReversed ? 'cs-row-reversed' : ''
                                    }`}
                                >
                                    <div className="cs-mobile-top">
                                        <div>
                                            <strong>{a.personName}</strong>
                                            <small>
                                                {a.sourceKind === 'spendly_borrowed' ? 'SP' : 'CT'}-
                                                {a.originalId.slice(0, 8).toUpperCase()} •{' '}
                                                {a.typeLabel}
                                            </small>
                                        </div>
                                        <strong>{formatCurrency(a.amount)}</strong>
                                    </div>
                                    <div className="cs-mobile-foot">
                                        <small>
                                            {formatShortDate(a.date)} • {a.storageLabel}
                                            {a.isReversed ? ' • Reversed' : ''}
                                        </small>
                                        <div className="cs-mobile-actions">
                                            {raw && (
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onViewTx(raw)}
                                                >
                                                    Details
                                                </button>
                                            )}
                                            {canEdit && (
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onEditActivity(a)}
                                                >
                                                    Edit
                                                </button>
                                            )}
                                            {canDelete && (
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onDeleteActivity(a)}
                                                >
                                                    Delete
                                                </button>
                                            )}
                                            {raw && canReverse && (
                                                <button
                                                    type="button"
                                                    className="dash-btn-outline sp-sm-btn"
                                                    onClick={() => onRequestReverse(raw)}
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
   4. CUSTODY & BORROWING REPORTS VIEW
   ========================================================= */
interface CustodyReportsViewProps {
    holdings: EnrichedCustodyHolding[];
    loans: EnrichedCustodyLoan[];
    activities: UnifiedCustodyActivity[];
    peopleMap: Map<string, CustodyPersonRow>;
}

export function CustodyReportsView({
    holdings,
    loans,
    activities,
    peopleMap,
}: CustodyReportsViewProps) {
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    const report = useMemo(
        () => computeCustodyReport(holdings, loans, activities, peopleMap, dateFrom, dateTo),
        [holdings, loans, activities, peopleMap, dateFrom, dateTo]
    );

    return (
        <div className="sp-analytics-stack">
            <section className="dash-card">
                <div className="dash-card-head dash-card-head-wrap">
                    <div>
                        <h3>Custody &amp; Borrowing Audit Report</h3>
                        <small>
                            Separate tracking for money held for others, money borrowed, borrowed
                            Spendly spending, and interest paid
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
                        <span>Held Received (Period)</span>
                        <strong className="income">
                            {formatCurrency(report.totalHeldReceived)}
                        </strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Held Returned (Period)</span>
                        <strong>{formatCurrency(report.totalHeldReturned)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Held Outstanding (Cash / Bank)</span>
                        <strong className="warn">
                            {formatCurrency(report.currentHeldOutstanding)} (
                            {formatCurrency(report.cashHeld)} / {formatCurrency(report.bankHeld)})
                        </strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Borrowed (Period)</span>
                        <strong>{formatCurrency(report.totalBorrowed)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Loan Principal Repaid (Period)</span>
                        <strong className="income">
                            {formatCurrency(report.totalLoanRepaid)}
                        </strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Borrowed Outstanding</span>
                        <strong className="expense">
                            {formatCurrency(report.currentBorrowedOutstanding)}
                        </strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Borrowed Funds Spent (Spendly)</span>
                        <strong>{formatCurrency(report.borrowedSpent)}</strong>
                    </div>
                    <div className="sp-report-item">
                        <span>Interest Paid (Expense)</span>
                        <strong className="expense">{formatCurrency(report.interestPaid)}</strong>
                    </div>
                </div>
            </section>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Monthly Custody &amp; Borrowing Breakdown</h3>
                    <small>{report.monthlyActivities.length} month(s)</small>
                </div>
                {report.monthlyActivities.length === 0 ? (
                    <div className="dash-empty-box compact">No activity in the selected period.</div>
                ) : (
                    <div className="dash-table-wrap">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Month</th>
                                    <th className="align-right">Held Received</th>
                                    <th className="align-right">Held Returned</th>
                                    <th className="align-right">Money Borrowed</th>
                                    <th className="align-right">Borrowed Spent</th>
                                    <th className="align-right">Loan Repaid</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.monthlyActivities.map((m) => (
                                    <tr key={m.ym}>
                                        <td className="tx-name">{m.label}</td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(m.heldReceived)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(m.heldReturned)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(m.borrowed)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(m.borrowedSpent)}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(m.loanRepaid)}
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
                    <h3>Person-Wise Outstanding Balances (Held &amp; Borrowed)</h3>
                    <small>{report.personWiseSummary.length} person(s)</small>
                </div>
                {report.personWiseSummary.length === 0 ? (
                    <div className="dash-empty-box compact">No person balances yet.</div>
                ) : (
                    <div className="dash-table-wrap">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Person</th>
                                    <th className="align-right">Held Recv</th>
                                    <th className="align-right">Held Ret</th>
                                    <th className="align-right">Held Out (Cash/Bank)</th>
                                    <th className="align-right">Borrowed</th>
                                    <th className="align-right">Spent</th>
                                    <th className="align-right">Loan Repaid</th>
                                    <th className="align-right">Loan Out</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.personWiseSummary.map((row) => (
                                    <tr key={row.personId}>
                                        <td className="tx-name">{row.personName}</td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.heldReceived)}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(row.heldReturned)}
                                        </td>
                                        <td className="align-right tx-amt warn">
                                            {formatCurrency(row.heldOutstanding)} (
                                            {formatCurrency(row.cashHeld)}/
                                            {formatCurrency(row.bankHeld)})
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.borrowedPrincipal)}
                                        </td>
                                        <td className="align-right tx-amt">
                                            {formatCurrency(row.borrowedSpent)}
                                        </td>
                                        <td className="align-right tx-amt income">
                                            {formatCurrency(row.loanRepaid)}
                                        </td>
                                        <td className="align-right tx-amt expense">
                                            {formatCurrency(row.borrowedOutstanding)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <div className="sp-two-col">
                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>Overdue Holdings ({report.overdueHoldings.length})</h3>
                        <small>Collection date passed</small>
                    </div>
                    {report.overdueHoldings.length === 0 ? (
                        <div className="dash-empty-box compact">No overdue held funds.</div>
                    ) : (
                        <div className="dash-table-wrap">
                            <table className="dash-table">
                                <thead>
                                    <tr>
                                        <th>Person</th>
                                        <th>Expected Collection</th>
                                        <th className="align-right">Outstanding</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.overdueHoldings.map((h) => (
                                        <tr key={h.id}>
                                            <td className="tx-name">{h.personName}</td>
                                            <td>
                                                {h.expected_return_date
                                                    ? formatShortDate(h.expected_return_date)
                                                    : '—'}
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

                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>Overdue Loans ({report.overdueLoans.length})</h3>
                        <small>Repayment date passed</small>
                    </div>
                    {report.overdueLoans.length === 0 ? (
                        <div className="dash-empty-box compact">No overdue loan repayments.</div>
                    ) : (
                        <div className="dash-table-wrap">
                            <table className="dash-table">
                                <thead>
                                    <tr>
                                        <th>Lender</th>
                                        <th>Expected Repay</th>
                                        <th className="align-right">Outstanding</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.overdueLoans.map((l) => (
                                        <tr key={l.id}>
                                            <td className="tx-name">{l.personName}</td>
                                            <td>
                                                {l.expected_repayment_date
                                                    ? formatShortDate(l.expected_repayment_date)
                                                    : '—'}
                                            </td>
                                            <td className="align-right tx-amt expense">
                                                {formatCurrency(l.outstandingPrincipal)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
