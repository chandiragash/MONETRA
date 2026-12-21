import { useState } from 'react';
import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    Compass,
    Info,
    ShieldAlert,
    Sparkles,
    Target,
} from 'lucide-react';
import { formatCurrency } from '../../utils/financialCalculations';
import type {
    FinSightHealthScoreResult,
    FinSightPredictionResult,
    FinSightSmartInsight,
} from '../../utils/finsightAnalytics';

interface FinSightInsightsTabProps {
    insights: FinSightSmartInsight[];
    onNavigate: (route: string) => void;
}

const INSIGHT_FILTERS: (FinSightSmartInsight['category'] | 'All')[] = [
    'All',
    'Financial Alert',
    'Expense',
    'Savings',
    'Income',
    'Loan & Borrowing',
];

export function FinSightInsightsTab({
    insights,
    onNavigate,
}: FinSightInsightsTabProps) {
    const [filter, setFilter] = useState<FinSightSmartInsight['category'] | 'All'>('All');

    const visible =
        filter === 'All'
            ? insights
            : insights.filter((item) => item.category === filter);

    return (
        <div className="fs-section-stack">
            <section className="dash-card fs-card">
                <div className="dash-card-head">
                    <div>
                        <h3>Rule-Based Financial Insights Engine</h3>
                        <p className="fs-card-sub">
                            Observations derived strictly from your actual MONETRA records — never
                            fabricated alerts
                        </p>
                    </div>
                </div>

                <div className="fs-mode-pills">
                    {INSIGHT_FILTERS.map((cat) => {
                        const count =
                            cat === 'All'
                                ? insights.length
                                : insights.filter((i) => i.category === cat).length;
                        return (
                            <button
                                key={cat}
                                type="button"
                                className={`sp-pill ${filter === cat ? 'active' : ''}`}
                                onClick={() => setFilter(cat)}
                            >
                                {cat} ({count})
                            </button>
                        );
                    })}
                </div>
            </section>

            {visible.length === 0 ? (
                <section className="dash-card fs-card fs-empty-inline">
                    <Sparkles size={20} />
                    <div>
                        <strong>No matching insights yet</strong>
                        <p>
                            Record regular income, expenses, savings goals, or lending/borrowing
                            entries so FinSight can detect real changes and upcoming deadlines.
                        </p>
                    </div>
                </section>
            ) : (
                <section className="fs-insights-grid">
                    {visible.map((ins) => (
                        <article
                            key={ins.id}
                            className={`dash-card fs-insight-card ${ins.severity}`}
                        >
                            <div className="fs-insight-top">
                                <span className={`fs-severity-pill ${ins.severity}`}>
                                    {ins.severity === 'critical' && <ShieldAlert size={13} />}
                                    {ins.severity === 'warning' && <AlertTriangle size={13} />}
                                    {ins.severity === 'positive' && <CheckCircle2 size={13} />}
                                    {ins.severity === 'info' && <Info size={13} />}
                                    {ins.category}
                                </span>
                                <span className="fs-period-tag">{ins.period}</span>
                            </div>

                            <h4>{ins.title}</h4>
                            <p>{ins.explanation}</p>

                            <div className="fs-insight-footer">
                                <strong className="fs-metric-highlight">{ins.metricText}</strong>
                                <button
                                    type="button"
                                    className="dash-card-link"
                                    onClick={() => onNavigate(ins.route)}
                                >
                                    {ins.routeLabel} <ArrowRight size={13} />
                                </button>
                            </div>
                        </article>
                    ))}
                </section>
            )}
        </div>
    );
}

interface FinSightHealthTabProps {
    health: FinSightHealthScoreResult;
    predictions: FinSightPredictionResult;
    onNavigate: (route: string) => void;
}

export function FinSightHealthTab({
    health,
    predictions,
    onNavigate,
}: FinSightHealthTabProps) {
    const score = health.overallScore ?? 0;
    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference - (Math.min(100, Math.max(0, score)) / 100) * circumference;
    const ringColor =
        score >= 80
            ? '#059669'
            : score >= 60
              ? '#176F88'
              : score >= 40
                ? '#D97706'
                : '#DC5252';

    return (
        <div className="fs-section-stack">
            {/* Explicit Disclaimer */}
            <div className="fs-disclaimer-banner">
                <Info size={16} />
                <span>{health.disclaimer}</span>
            </div>

            {health.status === 'insufficient_data' ? (
                <section className="dash-card fs-card fs-health-empty">
                    <div className="fs-health-badge-na">Not enough data</div>
                    <h3>Financial Health Score Unavailable Yet</h3>
                    <p>{health.insufficientReason}</p>
                    <button
                        type="button"
                        className="dash-btn-primary"
                        onClick={() => onNavigate('/spendly')}
                    >
                        Record Financial Activity
                    </button>
                </section>
            ) : (
                <>
                    {/* Hero Score + History */}
                    <section className="fs-health-hero-grid">
                        <div className="dash-card fs-card fs-score-hero">
                            <div className="fs-ring-wrap">
                                <svg width="136" height="136" viewBox="0 0 136 136">
                                    <circle
                                        cx="68"
                                        cy="68"
                                        r={radius}
                                        fill="none"
                                        stroke="#DCE4EE"
                                        strokeWidth="12"
                                    />
                                    <circle
                                        cx="68"
                                        cy="68"
                                        r={radius}
                                        fill="none"
                                        stroke={ringColor}
                                        strokeWidth="12"
                                        strokeLinecap="round"
                                        strokeDasharray={circumference}
                                        strokeDashoffset={dashOffset}
                                        transform="rotate(-90 68 68)"
                                    />
                                </svg>
                                <div className="fs-ring-center">
                                    <strong>{health.overallScore}</strong>
                                    <small>/ 100</small>
                                </div>
                            </div>

                            <div className="fs-score-summary">
                                <span
                                    className="fs-band-pill"
                                    style={{
                                        background: `${ringColor}18`,
                                        color: ringColor,
                                    }}
                                >
                                    {health.bandLabel}
                                </span>
                                <h3>Financial Wellness Indicator</h3>
                                <p>
                                    Weighted across Savings Behaviour, Expense Management, Budget
                                    Management, Debt Management, and Emergency Savings (20 points
                                    each).
                                </p>

                                {health.topSuggestions.length > 0 && (
                                    <div className="fs-suggestions-box">
                                        <strong>Priority Actions:</strong>
                                        <ul>
                                            {health.topSuggestions.map((s) => (
                                                <li key={s}>{s}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="dash-card fs-card">
                            <div className="dash-card-head">
                                <div>
                                    <h3>Score History Over Time</h3>
                                    <p className="fs-card-sub">
                                        Shown when 2 or more months have activity
                                    </p>
                                </div>
                            </div>

                            {health.history.length < 2 ? (
                                <div className="fs-empty-chart">
                                    Not enough historical months yet to display score trajectory
                                    (need at least 2 active months).
                                </div>
                            ) : (
                                <div className="fs-history-bars">
                                    {health.history.map((h) => (
                                        <div key={h.ym} className="fs-history-col">
                                            <span className="fs-hist-val">{h.score}</span>
                                            <div className="fs-hist-track">
                                                <div
                                                    className="fs-hist-fill"
                                                    style={{ height: `${Math.max(8, h.score)}%` }}
                                                />
                                            </div>
                                            <small>{h.label}</small>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </section>

                    {/* 5 Dimensions Grid */}
                    <section className="fs-dimensions-grid">
                        {health.dimensions.map((dim) => {
                            const pct = Math.round((dim.score / dim.maxScore) * 100);
                            return (
                                <div key={dim.key} className="dash-card fs-card fs-dim-card">
                                    <div className="fs-dim-head">
                                        <strong>{dim.label}</strong>
                                        <span className="fs-dim-score">
                                            {dim.score} / {dim.maxScore}
                                        </span>
                                    </div>
                                    <div className="fs-cf-track">
                                        <div
                                            className="fs-cat-fill"
                                            style={{
                                                width: `${Math.max(4, pct)}%`,
                                                background:
                                                    pct >= 75
                                                        ? '#059669'
                                                        : pct >= 50
                                                          ? '#176F88'
                                                          : '#D97706',
                                            }}
                                        />
                                    </div>
                                    <p className="fs-dim-explain">{dim.explanation}</p>
                                    <small className="fs-dim-formula">
                                        Rule: {dim.formula}
                                    </small>
                                    <small className="fs-dim-tip">
                                        Tip: {dim.suggestion}
                                    </small>
                                </div>
                            );
                        })}
                    </section>
                </>
            )}

            {/* Section 10: Clearly Separated Financial Predictions & Estimates */}
            <section
                className="dash-card fs-card fs-predictions-panel"
                aria-label="Financial Predictions"
            >
                <div className="dash-card-head">
                    <div>
                        <div className="fs-estimate-badge">
                            <Compass size={13} /> Statistical Estimates Only — Not Actual Records
                        </div>
                        <h3>Financial Predictions &amp; Outlook</h3>
                        <p className="fs-card-sub">{predictions.methodExplanation}</p>
                    </div>
                    <span className="fs-confidence-pill">
                        Confidence: {predictions.confidenceLabel} ({predictions.monthsAnalyzed} mo)
                    </span>
                </div>

                {!predictions.hasSufficientHistory ? (
                    <div className="fs-empty-inline">
                        {predictions.confidenceNote}
                    </div>
                ) : (
                    <>
                        <div className="fs-kpi-grid">
                            <div className="fs-kpi-card">
                                <div className="fs-kpi-head">
                                    <span>Projected Next-Month Expenses</span>
                                </div>
                                <strong className="exp">
                                    {predictions.projectedNextMonthExpenses !== null
                                        ? formatCurrency(predictions.projectedNextMonthExpenses)
                                        : 'N/A'}
                                </strong>
                                <small>
                                    Expected range:{' '}
                                    {formatCurrency(predictions.expenseRangeLow ?? 0)} –{' '}
                                    {formatCurrency(predictions.expenseRangeHigh ?? 0)}
                                </small>
                            </div>

                            <div className="fs-kpi-card">
                                <div className="fs-kpi-head">
                                    <span>Estimated Monthly Savings Capacity</span>
                                </div>
                                <strong className="inc">
                                    {predictions.projectedExpectedSavings !== null
                                        ? formatCurrency(predictions.projectedExpectedSavings)
                                        : 'N/A'}
                                </strong>
                                <small>Based on trailing net savings / surplus pace</small>
                            </div>

                            <div className="fs-kpi-card">
                                <div className="fs-kpi-head">
                                    <span>Monthly Spending Trend</span>
                                </div>
                                <strong>{predictions.spendingTrendDirection}</strong>
                                <small>
                                    {predictions.spendingTrendPct !== null
                                        ? `${predictions.spendingTrendPct >= 0 ? '+' : ''}${predictions.spendingTrendPct}% vs prior months average`
                                        : 'Trend baseline established'}
                                </small>
                            </div>

                            <div
                                className={`fs-kpi-card ${
                                    predictions.cashShortageRisk.level === 'Elevated'
                                        ? 'warn-card'
                                        : ''
                                }`}
                            >
                                <div className="fs-kpi-head">
                                    <span>30-Day Cash Shortage Risk</span>
                                </div>
                                <strong>{predictions.cashShortageRisk.level} Risk</strong>
                                <small>{predictions.cashShortageRisk.explanation}</small>
                            </div>
                        </div>

                        {predictions.goalPredictions.length > 0 && (
                            <div className="fs-goal-etas">
                                <h4>
                                    <Target size={15} /> Savings Goal Completion Estimates
                                </h4>
                                <div className="fs-goal-eta-grid">
                                    {predictions.goalPredictions.map((gp) => (
                                        <div key={gp.goalId} className="fs-goal-eta-card">
                                            <div className="fs-dim-head">
                                                <strong>{gp.goalName}</strong>
                                                <span>{gp.estimatedDateLabel}</span>
                                            </div>
                                            <small>
                                                Saved {formatCurrency(gp.savedAmount)} of{' '}
                                                {formatCurrency(gp.targetAmount)} • Remaining:{' '}
                                                {formatCurrency(gp.remainingAmount)}
                                            </small>
                                            <small className="fs-eta-note">{gp.note}</small>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <p className="fs-uncertainty-note">{predictions.confidenceNote}</p>
                    </>
                )}
            </section>
        </div>
    );
}
