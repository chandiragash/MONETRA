import { useState, type FormEvent } from 'react';
import {
    createSavingsGoal,
    GOAL_CATEGORIES,
    GOAL_ICON_OPTIONS,
    updateSavingsGoal,
    type GoalPriority,
    type SavingsGoalRow,
} from '../../services/saveoraService';
import { formatCurrency, type AccountRecord } from '../../utils/financialCalculations';

interface SaveoraGoalFormProps {
    userId: string;
    accounts: AccountRecord[];
    availableToSpend: number;
    editingGoal: SavingsGoalRow | null;
    tablesMissing: boolean;
    onSuccess: (msg: string) => void;
    onCancel: () => void;
}

export default function SaveoraGoalForm({
    userId,
    accounts,
    availableToSpend,
    editingGoal,
    tablesMissing,
    onSuccess,
    onCancel,
}: SaveoraGoalFormProps) {
    const [goalName, setGoalName] = useState(editingGoal?.goal_name ?? '');
    const [targetAmount, setTargetAmount] = useState(
        editingGoal ? String(editingGoal.target_amount) : ''
    );
    const [initialSavings, setInitialSavings] = useState('');
    const [targetDate, setTargetDate] = useState(
        editingGoal?.target_date?.slice(0, 10) ?? ''
    );
    const [category, setCategory] = useState(
        editingGoal?.category ?? GOAL_CATEGORIES[0]
    );
    const [priority, setPriority] = useState<GoalPriority>(
        editingGoal?.priority ?? 'Medium'
    );
    const [icon, setIcon] = useState(editingGoal?.icon ?? 'piggy-bank');
    const [description, setDescription] = useState(editingGoal?.description ?? '');
    const [sourceAccountId, setSourceAccountId] = useState(accounts[0]?.id ?? '');

    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        setError('');

        if (tablesMissing) {
            setError('Run the Saveora database migration first.');
            return;
        }
        if (!goalName.trim()) {
            setError('Goal name is required.');
            return;
        }
        const target = Number(targetAmount);
        if (!Number.isFinite(target) || target <= 0) {
            setError('Target amount must be greater than zero.');
            return;
        }

        const initial = initialSavings.trim() ? Number(initialSavings) : 0;
        if (!Number.isFinite(initial) || initial < 0) {
            setError('Initial savings cannot be negative.');
            return;
        }

        const chosenAccount = accounts.find((a) => a.id === sourceAccountId) ?? null;
        if (!editingGoal && initial > 0) {
            if (chosenAccount && initial > Number(chosenAccount.balance || 0)) {
                setError(
                    `Initial savings cannot exceed ${chosenAccount.account_type.toUpperCase()} balance (${formatCurrency(
                        Number(chosenAccount.balance)
                    )}).`
                );
                return;
            }
            if (accounts.length > 0 && initial > availableToSpend) {
                setError(
                    `Initial savings cannot exceed Available to Spend (${formatCurrency(
                        availableToSpend
                    )}).`
                );
                return;
            }
        }

        setSubmitting(true);

        try {
            if (editingGoal) {
                const { error: updErr } = await updateSavingsGoal(userId, editingGoal.id, {
                    goal_name: goalName.trim(),
                    target_amount: target,
                    target_date: targetDate || null,
                    category,
                    priority,
                    icon,
                    description: description.trim() || null,
                });
                if (updErr) {
                    setError(updErr);
                    return;
                }
                onSuccess(`Updated goal "${goalName.trim()}".`);
            } else {
                const { error: crErr } = await createSavingsGoal(userId, {
                    goal_name: goalName,
                    target_amount: target,
                    initial_savings: initial,
                    target_date: targetDate || null,
                    category,
                    priority,
                    description,
                    icon,
                    source_account: chosenAccount,
                });
                if (crErr) {
                    setError(crErr);
                    return;
                }
                onSuccess(`Created savings goal "${goalName.trim()}".`);
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <section className="dash-card sp-form-card">
            <div className="dash-card-head">
                <h3>{editingGoal ? 'Edit Savings Goal' : 'Create Savings Goal'}</h3>
            </div>

            <form onSubmit={handleSubmit} className="sp-form">
                <div className="sp-form-grid">
                    <label>
                        Goal Name *
                        <input
                            type="text"
                            placeholder="e.g., Emergency Fund, New Mobile"
                            value={goalName}
                            onChange={(e) => setGoalName(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Target Amount (₹) *
                        <input
                            type="number"
                            min="1"
                            step="0.01"
                            placeholder="0.00"
                            value={targetAmount}
                            onChange={(e) => setTargetAmount(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Goal Category *
                        <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            required
                        >
                            {GOAL_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                    {cat}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Target Date (Optional)
                        <input
                            type="date"
                            value={targetDate}
                            onChange={(e) => setTargetDate(e.target.value)}
                        />
                    </label>

                    <label>
                        Priority
                        <select
                            value={priority}
                            onChange={(e) => setPriority(e.target.value as GoalPriority)}
                        >
                            <option value="High">High</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                        </select>
                    </label>

                    <label>
                        Goal Icon
                        <select value={icon} onChange={(e) => setIcon(e.target.value)}>
                            {GOAL_ICON_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    {!editingGoal && (
                        <>
                            <label>
                                Initial Savings (Optional ₹)
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={initialSavings}
                                    onChange={(e) => setInitialSavings(e.target.value)}
                                />
                            </label>

                            {accounts.length > 0 && (
                                <label>
                                    Source Account (for Initial Savings)
                                    <select
                                        value={sourceAccountId}
                                        onChange={(e) => setSourceAccountId(e.target.value)}
                                    >
                                        {accounts.map((acc) => (
                                            <option key={acc.id} value={acc.id}>
                                                {acc.account_type.toUpperCase()} (
                                                {formatCurrency(Number(acc.balance))})
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                        </>
                    )}
                </div>

                <label>
                    Description (Optional)
                    <textarea
                        rows={2}
                        placeholder="Why are you saving for this goal?"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </label>

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions" style={{ gap: '8px' }}>
                    <button type="button" className="dash-btn-outline" onClick={onCancel}>
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="dash-btn-primary"
                        disabled={submitting}
                    >
                        {submitting
                            ? 'Saving...'
                            : editingGoal
                              ? 'Update Goal'
                              : 'Create Goal'}
                    </button>
                </div>
            </form>
        </section>
    );
}
