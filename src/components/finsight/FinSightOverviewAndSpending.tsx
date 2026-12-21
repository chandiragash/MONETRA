import { useMemo, useState } from 'react';
import {
    ArrowDownLeft,
    ArrowUpRight,
    ChevronLeft,
    ChevronRight,
    ExternalLink,
    Info,
    PiggyBank,
    Scale,
    TrendingDown,
    TrendingUp,
    Wallet,
} from 'lucide-react';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';
import type {
    FinSightOverviewMetrics,
    FinSightSpendingAnalysis,
} from '../../utils/finsightAnalytics';

const PAGE_SIZE = 8;

interface FinSightOverviewTabProps {
    overview: FinSightOverviewMetrics;
    rangeLabel: string;
    onNavigate: (route: string) => void;
}

export function FinSightOverviewTab({
    overview,
    rangeLabel,
    onNavigate,
}: FinSightOverviewTabProps) {
    const [activityPage, setActivityPage] = useState(1);

    const totalPages = Math.max(1, Math.ceil(overview.recentActivity.length / PAGE_SIZE));
    const safePage = Math.min(activityPage, totalPages);
    const pageRows = useMemo(
        () =>
            overview.recentActivity.slice(
                (safePage - 1) * PAGE_SIZE,
                safePage * PAGE_SIZE
            ),
        [overview.recentActivity, safePage]
    );

    const maxRangeBar = Math.max(
        1,
        ...overview.rangeIncomeVsExpenseSeries.map((b) =>
            Math.max(b.earnedIncome, b.expenses)
        )
    );
    const maxMonthlyAbs = Math.max(
        1,
        ...overview.monthlySeries.map((m) =>
            Math.max(m.earnedIncome, m.expenses, Math.abs(m.netCashFlow))
        )
    );
    const maxSavingsBar = Math.max(
        1,
        ...overview.monthlySeries.map((m) =>
            Math.max(m.savingsContributions, m.savingsWithdrawals)
        )
    );

    // Build SVG Donut gradient/segments cleanly
    const donutGradient = useMemo(() => {
        if (overview.categoryDistribution.length === 0) {
            return '#E2E8F0';
        }
        let cursor = 0;
        const stops: string[] = [];
        for (const slice of overview.categoryDistribution.slice(0, 7)) {
            const pct = Math.max(0, slice.percentage);
            const next = Math.min(100, cursor + pct);
            stops.push(`${slice.color} ${cursor}% ${next}%`);
            cursor = next;
        }
        if (cursor < 100) {
            stops.push(`#94A3B8 ${cursor}% 100%`);
        }
        return `conic-gradient(${stops.join(', ')})`;
    }, [overview.categoryDistribution]);

    return (
        <div className="fs-section-stack">
            {/* 6 Core Financial Overview Cards */}
            <section className="fs-kpi-grid" aria-label="Financial Overview Metrics">
                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Total Earned Income</span>
                        <span className="fs-kpi-icon inc">
                            <ArrowDownLeft size={15} />
                        </span>
                    </div>
                    <strong className="inc">{formatCurrency(overview.totalEarnedIncome)}</strong>
                    <small>{rangeLabel} • Inflow earned only</small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Total Expenses</span>
                        <span className="fs-kpi-icon exp">
                            <ArrowUpRight size={15} />
                        </span>
                    </div>
                    <strong className="exp">{formatCurrency(overview.totalExpenses)}</strong>
                    <small>{rangeLabel} • Spendly records</small>
                </div>

                <div
                    className={`fs-kpi-card ${
                        overview.netCashFlow >= 0 ? 'navy' : 'warn-card'
                    }`}
                >
                    <div className="fs-kpi-head">
                        <span>Net Cash Flow</span>
                        <span className="fs-kpi-icon">
                            {overview.netCashFlow >= 0 ? (
                                <TrendingUp size={15} />
                            ) : (
                                <TrendingDown size={15} />
                            )}
                        </span>
                    </div>
                    <strong>
                        {overview.netCashFlow < 0 ? '-' : '+'}
                        {formatCurrency(Math.abs(overview.netCashFlow))}
                    </strong>
                    <small>Earned Income − Expenses</small>
                </div>

                <div className="fs-kpi-card teal-tint">
                    <div className="fs-kpi-head">
                        <span>Total Savings</span>
                        <span className="fs-kpi-icon">
                            <PiggyBank size={15} />
                        </span>
                    </div>
                    <strong>{formatCurrency(overview.totalSavingsBalance)}</strong>
                    <small>
                        Period +{formatCurrency(overview.periodSavingsContributions)} / -
                        {formatCurrency(overview.periodSavingsWithdrawals)}
                    </small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Money Lent Outstanding</span>
                        <span className="fs-kpi-icon info">
                            <Scale size={15} />
                        </span>
                    </div>
                    <strong>{formatCurrency(overview.moneyLentOutstanding)}</strong>
                    <small>Active Lendly receivables</small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Money Borrowed Outstanding</span>
                        <span className="fs-kpi-icon warn">
                            <Wallet size={15} />
                        </span>
                    </div>
                    <strong className={overview.moneyBorrowedOutstanding > 0 ? 'warn' : ''}>
                        {formatCurrency(overview.moneyBorrowedOutstanding)}
                    </strong>
                    <small>Debt liability (excluded from income)</small>
                </div>
            </section>

            {/* Accounting Separation Notice for Custody */}
            {overview.custodyHeldTotal > 0 && (
                <div className="fs-notice-strip">
                    <Info size={16} />
                    <span>
                        <strong>Money Held for Others (Custody):</strong>{' '}
                        {formatCurrency(overview.custodyHeldTotal)} (Cash:{' '}
                        {formatCurrency(overview.custodyCashHeld)} • Bank:{' '}
                        {formatCurrency(overview.custodyBankHeld)}) is kept completely separate
                        from your Earned Income, Personal Balances, and Savings.
                    </span>
                </div>
            )}

            {/* Primary Charts Grid */}
            <section className="fs-charts-grid">
                {/* Chart 1: Income vs Expenses in selected range */}
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Income vs Expenses</h3>
                            <p className="fs-card-sub">{rangeLabel} earned income vs spending</p>
                        </div>
                        <div className="fs-legend-inline">
                            <span>
                                <i className="dot inc" /> Income
                            </span>
                            <span>
                                <i className="dot exp" /> Expenses
                            </span>
                        </div>
                    </div>

                    {overview.rangeIncomeVsExpenseSeries.every(
                        (b) => b.earnedIncome === 0 && b.expenses === 0
                    ) ? (
                        <div className="fs-empty-chart">
                            No earned income or expenses recorded in {rangeLabel}.
                        </div>
                    ) : (
                        <div className="fs-bar-chart">
                            {overview.rangeIncomeVsExpenseSeries.map((b) => (
                                <div key={b.label} className="fs-bar-col">
                                    <div className="fs-bar-pair">
                                        <div
                                            className="fs-bar inc"
                                            style={{
                                                height:
                                                    b.earnedIncome > 0
                                                        ? `${Math.max(
                                                              6,
                                                              Math.round(
                                                                  (b.earnedIncome / maxRangeBar) *
                                                                      100
                                                              )
                                                          )}%`
                                                        : '2px',
                                            }}
                                            title={`Income: ${formatCurrency(b.earnedIncome)}`}
                                        />
                                        <div
                                            className="fs-bar exp"
                                            style={{
                                                height:
                                                    b.expenses > 0
                                                        ? `${Math.max(
                                                              6,
                                                              Math.round(
                                                                  (b.expenses / maxRangeBar) *
                                                                      100
                                                              )
                                                          )}%`
                                                        : '2px',
                                            }}
                                            title={`Expenses: ${formatCurrency(b.expenses)}`}
                                        />
                                    </div>
                                    <small>{b.label}</small>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Chart 2: Expense Category Distribution Donut */}
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Expense Category Distribution</h3>
                            <p className="fs-card-sub">{rangeLabel} Spendly breakdown</p>
                        </div>
                        <button
                            type="button"
                            className="dash-card-link"
                            onClick={() => onNavigate('/spendly')}
                        >
                            Spendly <ExternalLink size={12} />
                        </button>
                    </div>

                    {overview.categoryDistribution.length === 0 ? (
                        <div className="fs-empty-chart">
                            No Spendly expenses found in this period.
                        </div>
                    ) : (
                        <div className="fs-donut-wrap">
                            <div
                                className="fs-donut-ring"
                                style={{ background: donutGradient }}
                                aria-label="Expense distribution chart"
                            >
                                <div className="fs-donut-hole">
                                    <span>Total</span>
                                    <strong>{formatCurrency(overview.totalExpenses)}</strong>
                                </div>
                            </div>
                            <div className="fs-donut-legend">
                                {overview.categoryDistribution.slice(0, 6).map((cat) => (
                                    <div key={cat.category} className="fs-donut-row">
                                        <div className="fs-donut-name">
                                            <i style={{ background: cat.color }} />
                                            <span>{cat.category}</span>
                                        </div>
                                        <div className="fs-donut-val">
                                            <strong>{formatCurrency(cat.amount)}</strong>
                                            <small>{cat.percentage}%</small>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Chart 3: Monthly Cash Flow (6 Months) */}
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Monthly Cash Flow</h3>
                            <p className="fs-card-sub">
                                Last 6 months Income, Expenses &amp; Net Cash Flow
                            </p>
                        </div>
                    </div>

                    <div className="fs-cashflow-rows">
                        {overview.monthlySeries.map((m) => {
                            const incW = Math.round((m.earnedIncome / maxMonthlyAbs) * 100);
                            const expW = Math.round((m.expenses / maxMonthlyAbs) * 100);
                            return (
                                <div key={m.ym} className="fs-cashflow-row">
                                    <div className="fs-cf-head">
                                        <span>{m.label}</span>
                                        <strong className={m.netCashFlow >= 0 ? 'inc' : 'exp'}>
                                            Net {m.netCashFlow < 0 ? '-' : '+'}
                                            {formatCurrency(Math.abs(m.netCashFlow))}
                                        </strong>
                                    </div>
                                    <div className="fs-cf-bars">
                                        <div className="fs-cf-track">
                                            <div
                                                className="fs-cf-fill inc"
                                                style={{
                                                    width: `${m.earnedIncome > 0 ? Math.max(3, incW) : 0}%`,
                                                }}
                                            />
                                        </div>
                                        <div className="fs-cf-track">
                                            <div
                                                className="fs-cf-fill exp"
                                                style={{
                                                    width: `${m.expenses > 0 ? Math.max(3, expW) : 0}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <div className="fs-cf-meta">
                                        <small>In: {formatCurrency(m.earnedIncome)}</small>
                                        <small>Out: {formatCurrency(m.expenses)}</small>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Chart 4: Savings Trend */}
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Savings Trend</h3>
                            <p className="fs-card-sub">
                                6-month Saveora contributions vs withdrawals
                            </p>
                        </div>
                        <button
                            type="button"
                            className="dash-card-link"
                            onClick={() => onNavigate('/saveora')}
                        >
                            Saveora <ExternalLink size={12} />
                        </button>
                    </div>

                    {overview.monthlySeries.every(
                        (m) => m.savingsContributions === 0 && m.savingsWithdrawals === 0
                    ) ? (
                        <div className="fs-empty-chart">
                            No savings goal contributions or withdrawals in the last 6 months.
                        </div>
                    ) : (
                        <div className="fs-bar-chart">
                            {overview.monthlySeries.map((m) => (
                                <div key={m.ym} className="fs-bar-col">
                                    <div className="fs-bar-pair">
                                        <div
                                            className="fs-bar sav"
                                            style={{
                                                height:
                                                    m.savingsContributions > 0
                                                        ? `${Math.max(
                                                              6,
                                                              Math.round(
                                                                  (m.savingsContributions /
                                                                      maxSavingsBar) *
                                                                      100
                                                              )
                                                          )}%`
                                                        : '2px',
                                            }}
                                            title={`Contributed: ${formatCurrency(m.savingsContributions)}`}
                                        />
                                        <div
                                            className="fs-bar wdr"
                                            style={{
                                                height:
                                                    m.savingsWithdrawals > 0
                                                        ? `${Math.max(
                                                              6,
                                                              Math.round(
                                                                  (m.savingsWithdrawals /
                                                                      maxSavingsBar) *
                                                                      100
                                                              )
                                                          )}%`
                                                        : '2px',
                                            }}
                                            title={`Withdrawn: ${formatCurrency(m.savingsWithdrawals)}`}
                                        />
                                    </div>
                                    <small>{m.label}</small>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </section>

            {/* Financial Performance Summary & Recent Activity */}
            <section className="fs-bottom-grid">
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Financial Performance Summary</h3>
                            <p className="fs-card-sub">All-time milestones &amp; liquidity ratios</p>
                        </div>
                    </div>
                    <div className="dash-stat-list">
                        <div>
                            <span>Available to Spend</span>
                            <strong>{formatCurrency(overview.availableToSpend)}</strong>
                        </div>
                        <div>
                            <span>Net Personal Money</span>
                            <strong>{formatCurrency(overview.netPersonalMoney)}</strong>
                        </div>
                        <div>
                            <span>Average Monthly Earned Income</span>
                            <strong className="inc">
                                {formatCurrency(overview.performanceSummary.averageMonthlyIncome)}
                            </strong>
                        </div>
                        <div>
                            <span>Average Monthly Expenses</span>
                            <strong className="exp">
                                {formatCurrency(overview.performanceSummary.averageMonthlyExpenses)}
                            </strong>
                        </div>
                        <div>
                            <span>Period Savings Rate</span>
                            <strong>
                                {overview.performanceSummary.savingsRatePct !== null
                                    ? `${overview.performanceSummary.savingsRatePct}%`
                                    : 'N/A (No income)'}
                            </strong>
                        </div>
                        <div>
                            <span>Expense / Earned Income Ratio</span>
                            <strong>
                                {overview.performanceSummary.expenseToIncomeRatioPct !== null
                                    ? `${overview.performanceSummary.expenseToIncomeRatioPct}%`
                                    : 'N/A (No income)'}
                            </strong>
                        </div>
                        <div>
                            <span>Highest Income Month</span>
                            <strong>
                                {overview.performanceSummary.highestIncomeMonth
                                    ? `${overview.performanceSummary.highestIncomeMonth.label} (${formatCurrency(overview.performanceSummary.highestIncomeMonth.amount)})`
                                    : 'No records'}
                            </strong>
                        </div>
                        <div>
                            <span>Highest Expense Month</span>
                            <strong>
                                {overview.performanceSummary.highestExpenseMonth
                                    ? `${overview.performanceSummary.highestExpenseMonth.label} (${formatCurrency(overview.performanceSummary.highestExpenseMonth.amount)})`
                                    : 'No records'}
                            </strong>
                        </div>
                    </div>
                </div>

                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Recent Financial Activity</h3>
                            <p className="fs-card-sub">
                                Live records in {rangeLabel} ({overview.recentActivity.length} total)
                            </p>
                        </div>
                        <button
                            type="button"
                            className="dash-card-link"
                            onClick={() => onNavigate('/reports')}
                        >
                            Full Ledger <ExternalLink size={12} />
                        </button>
                    </div>

                    {pageRows.length === 0 ? (
                        <div className="fs-empty-chart">
                            No recorded transactions in {rangeLabel}.
                        </div>
                    ) : (
                        <>
                            <div className="fs-activity-list">
                                {pageRows.map((item) => (
                                    <div key={item.id} className="fs-activity-row">
                                        <div className="fs-activity-main">
                                            <strong>{item.title}</strong>
                                            <small>
                                                {formatShortDate(item.date)} • {item.moduleName} •{' '}
                                                {item.classification}
                                            </small>
                                        </div>
                                        <div className="fs-activity-right">
                                            <strong
                                                className={
                                                    item.direction === 'in'
                                                        ? 'inc'
                                                        : item.direction === 'out'
                                                          ? 'exp'
                                                          : ''
                                                }
                                            >
                                                {item.direction === 'in'
                                                    ? '+'
                                                    : item.direction === 'out'
                                                      ? '-'
                                                      : ''}
                                                {formatCurrency(item.amount)}
                                            </strong>
                                            <button
                                                type="button"
                                                className="fs-mini-link"
                                                onClick={() => onNavigate(item.route)}
                                            >
                                                Open
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {totalPages > 1 && (
                                <div className="fs-pagination">
                                    <button
                                        type="button"
                                        className="dash-btn-ghost"
                                        disabled={safePage <= 1}
                                        onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                                    >
                                        <ChevronLeft size={14} /> Prev
                                    </button>
                                    <span>
                                        Page {safePage} of {totalPages}
                                    </span>
                                    <button
                                        type="button"
                                        className="dash-btn-ghost"
                                        disabled={safePage >= totalPages}
                                        onClick={() =>
                                            setActivityPage((p) => Math.min(totalPages, p + 1))
                                        }
                                    >
                                        Next <ChevronRight size={14} />
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </section>
        </div>
    );
}

interface FinSightSpendingTabProps {
    analysis: FinSightSpendingAnalysis;
    rangeLabel: string;
}

export function FinSightSpendingTab({
    analysis,
    rangeLabel,
}: FinSightSpendingTabProps) {
    const maxCatAmount = Math.max(1, ...analysis.allCategories.map((c) => c.amount));
    const maxTrendMonth = Math.max(1, ...analysis.monthlyCategoryTrends.map((m) => m.total));

    return (
        <div className="fs-section-stack">
            {/* Top Summary Strip */}
            <section className="fs-kpi-grid">
                <div className="fs-kpi-card navy">
                    <div className="fs-kpi-head">
                        <span>Total Period Expenses</span>
                    </div>
                    <strong>{formatCurrency(analysis.totalSpent)}</strong>
                    <small>
                        {analysis.transactionCount} transaction
                        {analysis.transactionCount === 1 ? '' : 's'} in {rangeLabel}
                    </small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Average Daily Spending</span>
                    </div>
                    <strong>{formatCurrency(analysis.averageDailySpend)}</strong>
                    <small>
                        Active spend days ({analysis.activeSpendDays}):{' '}
                        {formatCurrency(analysis.averagePerActiveDay)}/day
                    </small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Average Monthly Spending</span>
                    </div>
                    <strong>{formatCurrency(analysis.averageMonthlySpend)}</strong>
                    <small>Across months with Spendly activity</small>
                </div>

                <div className="fs-kpi-card teal-tint">
                    <div className="fs-kpi-head">
                        <span>Highest Category</span>
                    </div>
                    <strong>
                        {analysis.highestCategory
                            ? analysis.highestCategory.category
                            : 'No expenses'}
                    </strong>
                    <small>
                        {analysis.highestCategory
                            ? `${formatCurrency(analysis.highestCategory.amount)} (${analysis.highestCategory.percentage}%)`
                            : 'Add Spendly entries'}
                    </small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Lowest Active Category</span>
                    </div>
                    <strong>
                        {analysis.lowestActiveCategory
                            ? analysis.lowestActiveCategory.category
                            : 'No expenses'}
                    </strong>
                    <small>
                        {analysis.lowestActiveCategory
                            ? `${formatCurrency(analysis.lowestActiveCategory.amount)} (${analysis.lowestActiveCategory.percentage}%)`
                            : 'Only active > 0 categories counted'}
                    </small>
                </div>

                <div className="fs-kpi-card">
                    <div className="fs-kpi-head">
                        <span>Weekend vs Weekday</span>
                    </div>
                    <strong>{analysis.weekendVsWeekday.weekendSharePct}% Weekend</strong>
                    <small>
                        Weekend {formatCurrency(analysis.weekendVsWeekday.weekendTotal)} vs Weekday{' '}
                        {formatCurrency(analysis.weekendVsWeekday.weekdayTotal)}
                    </small>
                </div>
            </section>

            {/* Category Breakdown + Monthly Category Trends */}
            <section className="fs-charts-grid">
                <div className="dash-card fs-card">
                    <div className="dash-card-head">
                        <div>
                            <h3>Category-Wise Spending ({rangeLabel})</h3>
                            <p className="fs-card-sub">
                                All Spendly categories, share % and comparison vs previous equivalent period
                            </p>
                        </div>
                    </div>

                    <div className="fs-category-bars">
                        {analysis.allCategories.map((cat) => {
                            const widthPct =
                                cat.amount > 0
                                    ? Math.max(4, Math.round((cat.amount / maxCatAmount) * 100))
                                    : 0;
                            return (
                                <div key={cat.category} className="fs-cat-bar-row">
                                    <div className="fs-cat-bar-meta">
                                        <span className="fs-cat-label">
                                            <i style={{ background: cat.color }} />
                                            {cat.category}
                                        </span>
                                        <span className="fs-cat-nums">
                                            <strong>{formatCurrency(cat.amount)}</strong>
                                            <small>({cat.percentage}%)</small>
                                            {cat.changePct !== null && (
                                                <em
                                                    className={`fs-delta-pill ${
                                                        cat.changePct > 0
                                                            ? 'up-bad'
                                                            : cat.changePct < 0
                                                              ? 'down-good'
                                                              : 'flat'
                                                    }`}
                                                >
                                                    {cat.changePct >= 0 ? '+' : ''}
                                                    {cat.changePct}%
                                                </em>
                                            )}
                                        </span>
                                    </div>
                                    <div className="fs-cf-track">
                                        <div
                                            className="fs-cat-fill"
                                            style={{
                                                width: `${widthPct}%`,
                                                background: cat.color,
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div className="fs-section-stack">
                    {/* Monthly Category Trends */}
                    <div className="dash-card fs-card">
                        <div className="dash-card-head">
                            <div>
                                <h3>Monthly Spending Trends</h3>
                                <p className="fs-card-sub">Last 4 months &amp; dominant categories</p>
                            </div>
                        </div>

                        <div className="fs-trend-months">
                            {analysis.monthlyCategoryTrends.map((m) => (
                                <div key={m.ym} className="fs-trend-month-row">
                                    <div className="fs-cf-head">
                                        <span>{m.label}</span>
                                        <strong>{formatCurrency(m.total)}</strong>
                                    </div>
                                    <div className="fs-stacked-bar">
                                        {m.total === 0 ? (
                                            <span className="fs-empty-stack" />
                                        ) : (
                                            m.topCategories.map((c) => (
                                                <span
                                                    key={c.category}
                                                    style={{
                                                        width: `${Math.max(
                                                            4,
                                                            Math.round(
                                                                (c.amount / maxTrendMonth) * 100
                                                            )
                                                        )}%`,
                                                        background: c.color,
                                                    }}
                                                    title={`${c.category}: ${formatCurrency(c.amount)}`}
                                                />
                                            ))
                                        )}
                                    </div>
                                    {m.topCategories.length > 0 && (
                                        <small className="fs-top-tags">
                                            {m.topCategories
                                                .map(
                                                    (c) =>
                                                        `${c.category}: ${formatCurrency(c.amount)}`
                                                )
                                                .join(' • ')}
                                        </small>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Highest Spending Days */}
                    <div className="dash-card fs-card">
                        <div className="dash-card-head">
                            <div>
                                <h3>Highest Spending Days</h3>
                                <p className="fs-card-sub">Peak expense dates in {rangeLabel}</p>
                            </div>
                        </div>

                        {analysis.highestSpendingDays.length === 0 ? (
                            <div className="fs-empty-chart">
                                No daily expense peaks in this period.
                            </div>
                        ) : (
                            <div className="fs-activity-list">
                                {analysis.highestSpendingDays.map((day) => (
                                    <div key={day.date} className="fs-activity-row">
                                        <div className="fs-activity-main">
                                            <strong>{formatShortDate(day.date)}</strong>
                                            <small>
                                                {day.txCount} tx • Top: {day.topCategory}
                                            </small>
                                        </div>
                                        <strong className="exp">{formatCurrency(day.amount)}</strong>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* Spending Behaviour Observations */}
            <section className="dash-card fs-card">
                <div className="dash-card-head">
                    <div>
                        <h3>Spending Behaviour Observations</h3>
                        <p className="fs-card-sub">
                            Generated only when sufficient transaction history exists
                        </p>
                    </div>
                </div>
                {!analysis.hasEnoughData || analysis.observations.length === 0 ? (
                    <div className="fs-empty-inline">
                        Not enough data in {rangeLabel} yet. Record at least 2 Spendly expense
                        entries to reveal behavioural trends and category changes.
                    </div>
                ) : (
                    <ul className="fs-bullet-list">
                        {analysis.observations.map((obs) => (
                            <li key={obs}>{obs}</li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
