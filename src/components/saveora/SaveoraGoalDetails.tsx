import { ArrowLeft, MinusCircle, Pencil, PlusCircle } from 'lucide-react';
import {
    computeGoalCurrentSavings,
    getGoalStatusLabel,
    getSaveoraMethodLabel,
    type SavingsGoalRow,
    type SavingsTransactionRow,
} from '../../services/saveoraService';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';

interface SaveoraGoalDetailsProps {
    goal: SavingsGoalRow;
    transactions: SavingsTransactionRow[];
    onBack: () => void;
    onEdit: (goal: SavingsGoalRow) => void;
    onAddSavings: (goalId: string) => void;
    onWithdraw: (goalId: string) => void;
}

export default function SaveoraGoalDetails({
    goal,
    transactions,
    onBack,
    onEdit,
    onAddSavings,
    onWithdraw,
}: SaveoraGoalDetailsProps) {
    const goalTx = transactions
        .filter((t) => t.goal_id === goal.id)
        .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));

    const currentSaved = computeGoalCurrentSavings(goal, transactions);
    const target = Number(goal.target_amount);
    const remaining = Math.max(0, target - currentSaved);
    const extraSaved = Math.max(0, currentSaved - target);
    const pct = target > 0 ? Math.min(100, Math.round((currentSaved / target) * 100)) : 0;

    // Estimate completion date only if >= 2 contributions exist and remaining > 0
    const contributions = goalTx.filter((t) => t.transaction_type === 'contribution');
    let estimatedDateLabel: string | null = null;
    if (remaining > 0 && contributions.length >= 2) {
        const totalContributed = contributions.reduce((s, c) => s + Number(c.amount), 0);
        const avgPerContrib = totalContributed / contributions.length;
        const dates = contributions.map((c) => new Date(c.transaction_date).getTime()).sort();
        const spanDays = Math.max(
            1,
            (dates[dates.length - 1] - dates[0]) / (1000 * 60 * 60 * 24)
        );
        const dailyRate = totalContributed / spanDays;
        if (dailyRate > 0 && avgPerContrib > 0) {
            const daysNeeded = Math.ceil(remaining / dailyRate);
            const estDate = new Date(dates[dates.length - 1] + daysNeeded * 86400000);
            estimatedDateLabel = estDate.toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
            });
        }
    }

    const totalContribs = contributions.reduce((s, t) => s + Number(t.amount), 0);
    const totalWithdrawals = goalTx
        .filter((t) => t.transaction_type === 'withdrawal')
        .reduce((s, t) => s + Number(t.amount), 0);

    return (
        <div className="sv-details-stack">
            <div className="sp-header-row">
                <button type="button" className="dash-btn-outline" onClick={onBack}>
                    <ArrowLeft size={15} />
                    <span>Back to My Goals</span>
                </button>
                <div className="sp-quick-actions">
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={() => onEdit(goal)}
                    >
                        <Pencil size={14} />
                        <span>Edit Goal</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-primary"
                        onClick={() => onAddSavings(goal.id)}
                        disabled={goal.status === 'paused' || goal.status === 'cancelled'}
                    >
                        <PlusCircle size={14} />
                        <span>Add Savings</span>
                    </button>
                    <button
                        type="button"
                        className="dash-btn-outline"
                        onClick={() => onWithdraw(goal.id)}
                        disabled={currentSaved <= 0}
                    >
                        <MinusCircle size={14} />
                        <span>Withdraw</span>
                    </button>
                </div>
            </div>

            <section className="dash-card">
                <div className="dash-card-head">
                    <div>
                        <h3>{goal.goal_name}</h3>
                        <small>
                            {goal.category} • Priority: {goal.priority} • Created{' '}
                            {formatShortDate(goal.created_at)}
                        </small>
                    </div>
                    <span className={`sv-status-pill ${goal.status}`}>
                        {getGoalStatusLabel(goal.status)}
                    </span>
                </div>

                {goal.description && <p className="sp-modal-text">{goal.description}</p>}

                <div className="sv-detail-kpis">
                    <div>
                        <span>Current Saved</span>
                        <strong className="income">{formatCurrency(currentSaved)}</strong>
                    </div>
                    <div>
                        <span>Target Amount</span>
                        <strong>{formatCurrency(target)}</strong>
                    </div>
                    <div>
                        <span>Remaining</span>
                        <strong className="warn">{formatCurrency(remaining)}</strong>
                    </div>
                    <div>
                        <span>Progress</span>
                        <strong className="teal">{pct}%</strong>
                    </div>
                </div>

                <div className="dash-progress-track" style={{ margin: '12px 0' }}>
                    <div className="dash-progress-fill teal" style={{ width: `${pct}%` }} />
                </div>

                <div className="sv-detail-meta">
                    <span>
                        Target Date:{' '}
                        <b>{goal.target_date ? formatShortDate(goal.target_date) : 'Not set'}</b>
                    </span>
                    {extraSaved > 0 && (
                        <span className="income">
                            Extra Saved Above Target: <b>{formatCurrency(extraSaved)}</b>
                        </span>
                    )}
                    {estimatedDateLabel && (
                        <span>
                            Estimated Completion (based on past pace):{' '}
                            <b>{estimatedDateLabel}</b>
                        </span>
                    )}
                </div>
            </section>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Contribution vs Withdrawal Summary</h3>
                </div>
                <div className="dash-stat-list">
                    <div>
                        <span>Total Contributions</span>
                        <strong className="income">+{formatCurrency(totalContribs)}</strong>
                    </div>
                    <div>
                        <span>Total Withdrawals</span>
                        <strong className="expense">−{formatCurrency(totalWithdrawals)}</strong>
                    </div>
                    <div>
                        <span>Net Current Savings</span>
                        <strong>{formatCurrency(currentSaved)}</strong>
                    </div>
                </div>
            </section>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Goal Transaction History ({goalTx.length})</h3>
                </div>
                {goalTx.length === 0 ? (
                    <div className="dash-empty-box compact">
                        No contributions or withdrawals recorded for this goal yet.
                    </div>
                ) : (
                    <div className="dash-table-wrap">
                        <table className="dash-table">
                            <thead>
                                <tr>
                                    <th>Date</th>
                                    <th>Type</th>
                                    <th>Account</th>
                                    <th>Method</th>
                                    <th>Notes</th>
                                    <th className="align-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {goalTx.map((tx) => {
                                    const isContrib = tx.transaction_type === 'contribution';
                                    return (
                                        <tr key={tx.id}>
                                            <td>{formatShortDate(tx.transaction_date)}</td>
                                            <td>
                                                <span
                                                    className={`dash-type-pill ${
                                                        isContrib ? 'income' : 'expense'
                                                    }`}
                                                >
                                                    {tx.transaction_type}
                                                </span>
                                            </td>
                                            <td className="tx-method">
                                                {tx.account_type || '—'}
                                            </td>
                                            <td>{getSaveoraMethodLabel(tx.payment_method)}</td>
                                            <td className="sp-desc-cell">{tx.notes || '—'}</td>
                                            <td
                                                className={`align-right tx-amt ${
                                                    isContrib ? 'income' : 'expense'
                                                }`}
                                            >
                                                {isContrib ? '+' : '−'}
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
        </div>
    );
}
