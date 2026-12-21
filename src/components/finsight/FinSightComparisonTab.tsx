import { ArrowLeftRight, TrendingDown, TrendingUp } from 'lucide-react';
import { formatCurrency } from '../../utils/financialCalculations';
import {
    formatMonthLongLabel,
    type FinSightComparisonMode,
    type FinSightComparisonResult,
} from '../../utils/finsightAnalytics';

interface FinSightComparisonTabProps {
    mode: FinSightComparisonMode;
    onChangeMode: (m: FinSightComparisonMode) => void;
    monthA: string;
    monthB: string;
    onChangeMonthA: (ym: string) => void;
    onChangeMonthB: (ym: string) => void;
    availableMonths: string[];
    comparison: FinSightComparisonResult;
}

export default function FinSightComparisonTab({
    mode,
    onChangeMode,
    monthA,
    monthB,
    onChangeMonthA,
    onChangeMonthB,
    availableMonths,
    comparison,
}: FinSightComparisonTabProps) {
    return (
        <div className="fs-section-stack">
            {/* Comparison Controls */}
            <section className="dash-card fs-card">
                <div className="fs-compare-controls">
                    <div className="fs-mode-pills">
                        <button
                            type="button"
                            className={`sp-pill ${
                                mode === 'current_vs_prev_month' ? 'active' : ''
                            }`}
                            onClick={() => onChangeMode('current_vs_prev_month')}
                        >
                            Current vs Previous Month
                        </button>
                        <button
                            type="button"
                            className={`sp-pill ${mode === 'custom_months' ? 'active' : ''}`}
                            onClick={() => onChangeMode('custom_months')}
                        >
                            Compare Any 2 Months
                        </button>
                        <button
                            type="button"
                            className={`sp-pill ${
                                mode === 'current_vs_prev_year' ? 'active' : ''
                            }`}
                            onClick={() => onChangeMode('current_vs_prev_year')}
                        >
                            Current vs Previous Year
                        </button>
                    </div>

                    {mode === 'custom_months' && (
                        <div className="fs-month-pickers">
                            <label>
                                <span>Current / Primary Month</span>
                                <select
                                    value={monthA}
                                    onChange={(e) => onChangeMonthA(e.target.value)}
                                >
                                    {availableMonths.map((ym) => (
                                        <option key={ym} value={ym}>
                                            {formatMonthLongLabel(ym)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <span className="fs-vs-badge">vs</span>
                            <label>
                                <span>Baseline / Previous Month</span>
                                <select
                                    value={monthB}
                                    onChange={(e) => onChangeMonthB(e.target.value)}
                                >
                                    {availableMonths.map((ym) => (
                                        <option key={ym} value={ym}>
                                            {formatMonthLongLabel(ym)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                    )}
                </div>

                <p className="fs-compare-heading">
                    Comparing <strong>{comparison.currentLabel}</strong> against{' '}
                    <strong>{comparison.previousLabel}</strong> • Safe percentage formula handles{' '}
                    <code>0</code> previous-period values cleanly without{' '}
                    <code>Infinity</code> or <code>NaN</code>.
                </p>
            </section>

            {/* Metric Cards */}
            <section className="fs-kpi-grid">
                {comparison.metrics.map((m) => {
                    const isPositiveChange = m.difference > 0;
                    const badgeClass =
                        m.difference === 0
                            ? 'flat'
                            : m.invertGood
                              ? isPositiveChange
                                  ? 'up-bad'
                                  : 'down-good'
                              : isPositiveChange
                                ? 'down-good'
                                : 'up-bad';
                    return (
                        <div key={m.key} className="fs-kpi-card">
                            <div className="fs-kpi-head">
                                <span>{m.label}</span>
                                {m.pctChange !== null ? (
                                    <em className={`fs-delta-pill ${badgeClass}`}>
                                        {m.pctChange >= 0 ? '+' : ''}
                                        {m.pctChange}%
                                    </em>
                                ) : (
                                    <em className="fs-delta-pill flat">N/A %</em>
                                )}
                            </div>
                            <strong>{formatCurrency(m.current)}</strong>
                            <small>
                                Prev: {formatCurrency(m.previous)} • Diff:{' '}
                                {m.difference >= 0 ? '+' : '-'}
                                {formatCurrency(Math.abs(m.difference))}
                            </small>
                        </div>
                    );
                })}
            </section>

            {/* Summary Explanations */}
            {comparison.summaryBullets.length > 0 && (
                <section className="dash-card fs-card">
                    <div className="dash-card-head">
                        <h3>Period Change Summary</h3>
                    </div>
                    <ul className="fs-bullet-list">
                        {comparison.summaryBullets.map((line) => (
                            <li key={line}>{line}</li>
                        ))}
                    </ul>
                </section>
            )}

            {/* Category-wise Comparison */}
            <section className="dash-card fs-card">
                <div className="dash-card-head">
                    <div>
                        <h3>Category-Wise Expense Comparison</h3>
                        <p className="fs-card-sub">
                            {comparison.currentLabel} vs {comparison.previousLabel}
                        </p>
                    </div>
                </div>

                {comparison.categoryComparisons.length === 0 ? (
                    <div className="fs-empty-inline">
                        No Spendly expense records in either {comparison.currentLabel} or{' '}
                        {comparison.previousLabel}.
                    </div>
                ) : (
                    <>
                        <div className="dash-table-wrap fs-desktop-table">
                            <table className="dash-table">
                                <thead>
                                    <tr>
                                        <th>Category</th>
                                        <th>{comparison.currentLabel}</th>
                                        <th>{comparison.previousLabel}</th>
                                        <th>Difference</th>
                                        <th>% Change</th>
                                        <th>Trend</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {comparison.categoryComparisons.map((row) => (
                                        <tr key={row.category}>
                                            <td>
                                                <strong>{row.category}</strong>
                                            </td>
                                            <td>{formatCurrency(row.current)}</td>
                                            <td>{formatCurrency(row.previous)}</td>
                                            <td
                                                className={
                                                    row.difference > 0
                                                        ? 'exp'
                                                        : row.difference < 0
                                                          ? 'inc'
                                                          : ''
                                                }
                                            >
                                                {row.difference >= 0 ? '+' : '-'}
                                                {formatCurrency(Math.abs(row.difference))}
                                            </td>
                                            <td>
                                                {row.pctChange !== null
                                                    ? `${row.pctChange >= 0 ? '+' : ''}${row.pctChange}%`
                                                    : 'N/A (Prev ₹0)'}
                                            </td>
                                            <td>
                                                <span
                                                    className={`fs-trend-badge ${row.trend}`}
                                                >
                                                    {row.trend === 'up' && (
                                                        <>
                                                            <TrendingUp size={13} /> Increased
                                                        </>
                                                    )}
                                                    {row.trend === 'down' && (
                                                        <>
                                                            <TrendingDown size={13} /> Decreased
                                                        </>
                                                    )}
                                                    {row.trend === 'flat' && (
                                                        <>
                                                            <ArrowLeftRight size={13} /> Unchanged
                                                        </>
                                                    )}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="fs-mobile-cards">
                            {comparison.categoryComparisons.map((row) => (
                                <div key={row.category} className="fs-mobile-card">
                                    <div className="fs-mobile-head">
                                        <strong>{row.category}</strong>
                                        <em
                                            className={`fs-delta-pill ${
                                                row.difference > 0
                                                    ? 'up-bad'
                                                    : row.difference < 0
                                                      ? 'down-good'
                                                      : 'flat'
                                            }`}
                                        >
                                            {row.pctChange !== null
                                                ? `${row.pctChange >= 0 ? '+' : ''}${row.pctChange}%`
                                                : 'N/A'}
                                        </em>
                                    </div>
                                    <div className="fs-mobile-meta">
                                        <span>
                                            Current: <b>{formatCurrency(row.current)}</b>
                                        </span>
                                        <span>
                                            Previous: <b>{formatCurrency(row.previous)}</b>
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </section>
        </div>
    );
}
