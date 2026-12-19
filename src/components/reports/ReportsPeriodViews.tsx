import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type {
    SourceModule,
    UnifiedReportTransaction,
    UnifiedTxType,
} from '../../services/reportsService';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';
import {
    computeMonthlyReport,
    computeYearlyReport,
    exportUnifiedToCsv,
} from '../../utils/reportsAnalytics';

interface ReportsPeriodViewsProps {
    mode: 'monthly' | 'yearly' | 'custom';
    unified: UnifiedReportTransaction[];
}

export default function ReportsPeriodViews({ mode, unified }: ReportsPeriodViewsProps) {
    const now = new Date();
    const [selMonth, setSelMonth] = useState(now.getMonth() + 1);
    const [selYear, setSelYear] = useState(now.getFullYear());

    // Custom report filters
    const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const todayIso = now.toISOString().slice(0, 10);

    const [customStart, setCustomStart] = useState(firstOfMonth);
    const [customEnd, setCustomEnd] = useState(todayIso);
    const [customType, setCustomType] = useState<UnifiedTxType | 'all'>('all');
    const [customModule, setCustomModule] = useState<SourceModule | 'all'>('all');
    const [customCategory, setCustomCategory] = useState('all');
    const [customAccount, setCustomAccount] = useState('all');
    const [customMethod, setCustomMethod] = useState('all');
    const [customStatus, setCustomStatus] = useState('all');
    const [customError, setCustomError] = useState('');
    const [generatedRows, setGeneratedRows] = useState<UnifiedReportTransaction[] | null>(null);

    const monthly = useMemo(
        () => computeMonthlyReport(unified, selYear, selMonth),
        [unified, selYear, selMonth]
    );

    const yearly = useMemo(
        () => computeYearlyReport(unified, selYear),
        [unified, selYear]
    );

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

    const handleGenerateCustom = () => {
        setCustomError('');
        if (!customStart || !customEnd) {
            setCustomError('Please select both start date and end date.');
            return;
        }
        if (customStart > customEnd) {
            setCustomError('Start date cannot be after end date.');
            return;
        }

        const matched = unified.filter((r) => {
            if (r.date < customStart || r.date > customEnd) return false;
            if (customType !== 'all' && r.transactionType !== customType) return false;
            if (customModule !== 'all' && r.sourceModule !== customModule) return false;
            if (customCategory !== 'all' && r.category !== customCategory) return false;
            if (customAccount !== 'all' && r.account !== customAccount) return false;
            if (customMethod !== 'all' && r.paymentMethod !== customMethod) return false;
            if (customStatus !== 'all' && r.status !== customStatus) return false;
            return true;
        });

        setGeneratedRows(matched);
    };

    if (mode === 'monthly') {
        const expCats = Array.from(monthly.current.expCats.entries()).sort((a, b) => b[1] - a[1]);
        const incCats = Array.from(monthly.current.incCats.entries()).sort((a, b) => b[1] - a[1]);
        const methods = Array.from(monthly.current.methods.entries()).sort((a, b) => b[1] - a[1]);

        return (
            <div className="sp-analytics-stack">
                <section className="dash-card">
                    <div className="dash-card-head dash-card-head-wrap">
                        <h3>Monthly Report — {monthly.ym}</h3>
                        <div className="sp-report-actions">
                            <select
                                className="cal-filter-select"
                                value={selMonth}
                                onChange={(e) => setSelMonth(Number(e.target.value))}
                            >
                                {Array.from({ length: 12 }).map((_, idx) => (
                                    <option key={idx + 1} value={idx + 1}>
                                        {new Date(2026, idx, 1).toLocaleDateString('en-IN', {
                                            month: 'long',
                                        })}
                                    </option>
                                ))}
                            </select>
                            <select
                                className="cal-filter-select"
                                value={selYear}
                                onChange={(e) => setSelYear(Number(e.target.value))}
                            >
                                {[2024, 2025, 2026, 2027].map((yr) => (
                                    <option key={yr} value={yr}>
                                        {yr}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                className="dash-btn-outline sp-sm-btn"
                                onClick={() =>
                                    exportUnifiedToCsv(
                                        monthly.current.scoped,
                                        `monetra-monthly-${monthly.ym}`
                                    )
                                }
                                disabled={monthly.current.scoped.length === 0}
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

                    <div className="sp-report-grid">
                        <div className="sp-report-item">
                            <span>Earned Income</span>
                            <strong className="income">
                                {formatCurrency(monthly.current.income)}
                            </strong>
                            {monthly.incomePct && <small>{monthly.incomePct} vs prev</small>}
                        </div>
                        <div className="sp-report-item">
                            <span>Total Expenses</span>
                            <strong className="expense">
                                {formatCurrency(monthly.current.expenses)}
                            </strong>
                            {monthly.expensePct && <small>{monthly.expensePct} vs prev</small>}
                        </div>
                        <div className="sp-report-item">
                            <span>Net Cash Flow</span>
                            <strong>
                                {monthly.current.netCashFlow >= 0 ? '+' : '−'}
                                {formatCurrency(Math.abs(monthly.current.netCashFlow))}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Savings Contributions</span>
                            <strong className="teal">
                                {formatCurrency(monthly.current.savingsContrib)}
                            </strong>
                            {monthly.savingsPct && <small>{monthly.savingsPct} vs prev</small>}
                        </div>
                        <div className="sp-report-item">
                            <span>Savings Withdrawals</span>
                            <strong>{formatCurrency(monthly.current.savingsWithdraw)}</strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Lending Activity</span>
                            <strong>{formatCurrency(monthly.current.lending)}</strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Borrowing Activity</span>
                            <strong>{formatCurrency(monthly.current.borrowing)}</strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Previous Month Net Flow</span>
                            <strong>
                                {monthly.previous.netCashFlow >= 0 ? '+' : '−'}
                                {formatCurrency(Math.abs(monthly.previous.netCashFlow))}
                            </strong>
                        </div>
                    </div>
                </section>

                <section className="sp-two-col">
                    <article className="dash-card">
                        <div className="dash-card-head">
                            <h3>Expense Category Breakdown</h3>
                        </div>
                        {expCats.length === 0 ? (
                            <div className="dash-empty-box compact">No expenses this month.</div>
                        ) : (
                            <div className="dash-stat-list">
                                {expCats.map(([cat, amt]) => (
                                    <div key={cat}>
                                        <span>{cat}</span>
                                        <strong className="expense">{formatCurrency(amt)}</strong>
                                    </div>
                                ))}
                            </div>
                        )}
                    </article>

                    <article className="dash-card">
                        <div className="dash-card-head">
                            <h3>Income Sources &amp; Payment Methods</h3>
                        </div>
                        <div className="dash-stat-list">
                            {incCats.length === 0 && methods.length === 0 ? (
                                <div className="dash-empty-box compact">No activity this month.</div>
                            ) : (
                                <>
                                    {incCats.map(([cat, amt]) => (
                                        <div key={`i-${cat}`}>
                                            <span>Source: {cat}</span>
                                            <strong className="income">
                                                +{formatCurrency(amt)}
                                            </strong>
                                        </div>
                                    ))}
                                    {methods.map(([m, amt]) => (
                                        <div key={`m-${m}`}>
                                            <span>Method: {m}</span>
                                            <strong>{formatCurrency(amt)}</strong>
                                        </div>
                                    ))}
                                </>
                            )}
                        </div>
                    </article>
                </section>
            </div>
        );
    }

    if (mode === 'yearly') {
        const maxMonthVal = Math.max(
            1,
            ...yearly.months.map((m) => Math.max(m.income, m.expense))
        );

        return (
            <div className="sp-analytics-stack">
                <section className="dash-card">
                    <div className="dash-card-head dash-card-head-wrap">
                        <h3>Yearly Report — {selYear}</h3>
                        <div className="sp-report-actions">
                            <select
                                className="cal-filter-select"
                                value={selYear}
                                onChange={(e) => setSelYear(Number(e.target.value))}
                            >
                                {[2024, 2025, 2026, 2027].map((yr) => (
                                    <option key={yr} value={yr}>
                                        {yr}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                className="dash-btn-outline sp-sm-btn"
                                onClick={() =>
                                    exportUnifiedToCsv(
                                        unified.filter((r) => r.date.startsWith(String(selYear))),
                                        `monetra-yearly-${selYear}`
                                    )
                                }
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

                    <div className="sp-report-grid">
                        <div className="sp-report-item">
                            <span>Annual Income</span>
                            <strong className="income">
                                {formatCurrency(yearly.annualIncome)}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Annual Expenses</span>
                            <strong className="expense">
                                {formatCurrency(yearly.annualExpenses)}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Net Annual Cash Flow</span>
                            <strong>
                                {yearly.netAnnualCashFlow >= 0 ? '+' : '−'}
                                {formatCurrency(Math.abs(yearly.netAnnualCashFlow))}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Savings Contributions</span>
                            <strong className="teal">
                                {formatCurrency(yearly.savingsContrib)}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Savings Withdrawals</span>
                            <strong>{formatCurrency(yearly.savingsWithdraw)}</strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Highest Income Month</span>
                            <strong>
                                {yearly.highestIncomeMonth
                                    ? `${yearly.highestIncomeMonth.label} (${formatCurrency(
                                          yearly.highestIncomeMonth.amount
                                      )})`
                                    : 'None'}
                            </strong>
                        </div>
                        <div className="sp-report-item">
                            <span>Highest Expense Month</span>
                            <strong>
                                {yearly.highestExpenseMonth
                                    ? `${yearly.highestExpenseMonth.label} (${formatCurrency(
                                          yearly.highestExpenseMonth.amount
                                      )})`
                                    : 'None'}
                            </strong>
                        </div>
                    </div>
                </section>

                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>Month-by-Month Comparison ({selYear})</h3>
                    </div>
                    <div className="rp-year-chart">
                        {yearly.months.map((m) => (
                            <div key={m.ym} className="rp-year-col">
                                <div className="rp-year-bars">
                                    <div
                                        className="rp-bar inc"
                                        style={{
                                            height: `${
                                                m.income > 0
                                                    ? Math.max(6, Math.round((m.income / maxMonthVal) * 100))
                                                    : 0
                                            }%`,
                                        }}
                                        title={`Income: ${formatCurrency(m.income)}`}
                                    />
                                    <div
                                        className="rp-bar exp"
                                        style={{
                                            height: `${
                                                m.expense > 0
                                                    ? Math.max(
                                                          6,
                                                          Math.round((m.expense / maxMonthVal) * 100)
                                                      )
                                                    : 0
                                            }%`,
                                        }}
                                        title={`Expense: ${formatCurrency(m.expense)}`}
                                    />
                                </div>
                                <small>{m.label}</small>
                            </div>
                        ))}
                    </div>
                </section>
            </div>
        );
    }

    // CUSTOM REPORT
    const customIncome = (generatedRows ?? [])
        .filter((r) => r.transactionType === 'Income')
        .reduce((s, r) => s + r.amount, 0);
    const customExpense = (generatedRows ?? [])
        .filter((r) => r.transactionType === 'Expense')
        .reduce((s, r) => s + r.amount, 0);

    return (
        <div className="sp-analytics-stack">
            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Custom Report Builder</h3>
                </div>

                <div className="rp-custom-filters">
                    <label>
                        Start Date
                        <input
                            type="date"
                            value={customStart}
                            onChange={(e) => setCustomStart(e.target.value)}
                        />
                    </label>
                    <label>
                        End Date
                        <input
                            type="date"
                            value={customEnd}
                            onChange={(e) => setCustomEnd(e.target.value)}
                        />
                    </label>
                    <label>
                        Transaction Type
                        <select
                            value={customType}
                            onChange={(e) =>
                                setCustomType(e.target.value as UnifiedTxType | 'all')
                            }
                        >
                            <option value="all">All Types</option>
                            <option value="Income">Income</option>
                            <option value="Expense">Expense</option>
                            <option value="Lending">Lending</option>
                            <option value="Borrowing">Borrowing</option>
                            <option value="Lending Repayment">Lending Repayment</option>
                            <option value="Borrowing Repayment">Borrowing Repayment</option>
                            <option value="Savings Contribution">Savings Contribution</option>
                            <option value="Savings Withdrawal">Savings Withdrawal</option>
                            <option value="Money Received for Safekeeping">
                                Money Received for Safekeeping
                            </option>
                            <option value="Money Returned to Owner">
                                Money Returned to Owner
                            </option>
                            <option value="Money Borrowed">Money Borrowed</option>
                            <option value="Loan Repayment">Loan Repayment</option>
                            <option value="Custody Transfer">Custody Transfer</option>
                            <option value="Custody Reversal">Custody Reversal</option>
                            <option value="Internal Transfer">Internal Transfer</option>
                            <option value="Other Receipts">Other Receipts</option>
                        </select>
                    </label>
                    <label>
                        Source Module
                        <select
                            value={customModule}
                            onChange={(e) =>
                                setCustomModule(e.target.value as SourceModule | 'all')
                            }
                        >
                            <option value="all">All Modules</option>
                            <option value="Spendly">Spendly</option>
                            <option value="Inflow">Inflow</option>
                            <option value="Lendly">Lendly</option>
                            <option value="Borrowing">Borrowing</option>
                            <option value="Saveora">Saveora</option>
                            <option value="Custody">Custody</option>
                            <option value="Account Converter">Account Converter</option>
                        </select>
                    </label>
                    <label>
                        Category
                        <select
                            value={customCategory}
                            onChange={(e) => setCustomCategory(e.target.value)}
                        >
                            <option value="all">All Categories</option>
                            {allCategories.map((c) => (
                                <option key={c} value={c}>
                                    {c}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Account
                        <select
                            value={customAccount}
                            onChange={(e) => setCustomAccount(e.target.value)}
                        >
                            <option value="all">All Accounts</option>
                            {allAccounts.map((a) => (
                                <option key={a} value={a}>
                                    {a}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Payment Method
                        <select
                            value={customMethod}
                            onChange={(e) => setCustomMethod(e.target.value)}
                        >
                            <option value="all">All Methods</option>
                            {allMethods.map((m) => (
                                <option key={m} value={m}>
                                    {m}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Status
                        <select
                            value={customStatus}
                            onChange={(e) => setCustomStatus(e.target.value)}
                        >
                            <option value="all">All Statuses</option>
                            <option value="Completed">Completed</option>
                            <option value="Active">Active</option>
                            <option value="Overdue">Overdue</option>
                        </select>
                    </label>
                </div>

                {customError && <div className="sp-alert error">{customError}</div>}

                <div className="sp-report-actions" style={{ marginTop: '12px' }}>
                    <button
                        type="button"
                        className="dash-btn-primary"
                        onClick={handleGenerateCustom}
                    >
                        Generate Report
                    </button>
                    {generatedRows && (
                        <>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() =>
                                    exportUnifiedToCsv(
                                        generatedRows,
                                        `monetra-custom-${customStart}-to-${customEnd}`
                                    )
                                }
                                disabled={generatedRows.length === 0}
                            >
                                <Download size={14} />
                                <span>Export CSV</span>
                            </button>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => window.print()}
                            >
                                <Printer size={14} />
                                <span>Print / PDF</span>
                            </button>
                        </>
                    )}
                </div>
            </section>

            {generatedRows && (
                <section className="dash-card">
                    <div className="dash-card-head">
                        <h3>
                            Custom Report Results ({generatedRows.length} matching records)
                        </h3>
                        <small>
                            {formatShortDate(customStart)} – {formatShortDate(customEnd)}
                        </small>
                    </div>

                    <div className="sp-budget-stats" style={{ marginBottom: '14px' }}>
                        <div>
                            <span>Matching Records</span>
                            <strong>{generatedRows.length}</strong>
                        </div>
                        <div>
                            <span>Total Income</span>
                            <strong className="income">{formatCurrency(customIncome)}</strong>
                        </div>
                        <div>
                            <span>Total Expenses</span>
                            <strong className="expense">{formatCurrency(customExpense)}</strong>
                        </div>
                        <div>
                            <span>Net Cash Flow</span>
                            <strong>{formatCurrency(customIncome - customExpense)}</strong>
                        </div>
                    </div>

                    {generatedRows.length === 0 ? (
                        <div className="dash-empty-box compact">
                            No transactions match the selected filters.
                        </div>
                    ) : (
                        <div className="dash-table-wrap">
                            <table className="dash-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Title</th>
                                        <th>Module</th>
                                        <th>Type</th>
                                        <th>Category</th>
                                        <th className="align-right">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {generatedRows.map((r) => (
                                        <tr key={r.id}>
                                            <td>{formatShortDate(r.date)}</td>
                                            <td className="tx-name">{r.title}</td>
                                            <td>{r.sourceModule}</td>
                                            <td>{r.transactionType}</td>
                                            <td>{r.category}</td>
                                            <td className="align-right tx-amt">
                                                {formatCurrency(r.amount)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}
