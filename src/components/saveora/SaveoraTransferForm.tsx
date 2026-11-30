import { useState, type FormEvent } from 'react';
import {
    computeGoalCurrentSavings,
    recordSavingsTransfer,
    SAVEORA_PAYMENT_METHODS,
    type SaveoraPaymentMethodId,
    type SavingsGoalRow,
    type SavingsTransactionRow,
} from '../../services/saveoraService';
import { formatCurrency, type AccountRecord } from '../../utils/financialCalculations';

interface SaveoraTransferFormProps {
    mode: 'contribution' | 'withdrawal';
    userId: string;
    goals: SavingsGoalRow[];
    transactions: SavingsTransactionRow[];
    accounts: AccountRecord[];
    availableToSpend: number;
    preselectedGoalId?: string;
    tablesMissing: boolean;
    onSuccess: (msg: string) => void;
    onCancel: () => void;
}

export default function SaveoraTransferForm({
    mode,
    userId,
    goals,
    transactions,
    accounts,
    availableToSpend,
    preselectedGoalId,
    tablesMissing,
    onSuccess,
    onCancel,
}: SaveoraTransferFormProps) {
    const todayIso = new Date().toISOString().slice(0, 10);

    const eligibleGoals = goals.filter((g) => {
        if (mode === 'contribution') {
            return g.status !== 'paused' && g.status !== 'cancelled';
        }
        return computeGoalCurrentSavings(g, transactions) > 0;
    });

    const [goalId, setGoalId] = useState(
        preselectedGoalId && eligibleGoals.some((g) => g.id === preselectedGoalId)
            ? preselectedGoalId
            : (eligibleGoals[0]?.id ?? '')
    );
    const [amount, setAmount] = useState('');
    const [date, setDate] = useState(todayIso);
    const [paymentMethod, setPaymentMethod] = useState<SaveoraPaymentMethodId>('bank_transfer');
    const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
    const [notes, setNotes] = useState('');

    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const selectedGoal = eligibleGoals.find((g) => g.id === goalId) ?? null;
    const selectedGoalSaved = selectedGoal
        ? computeGoalCurrentSavings(selectedGoal, transactions)
        : 0;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        setError('');

        if (tablesMissing) {
            setError('Run the Saveora database migration first.');
            return;
        }
        if (!selectedGoal) {
            setError('Please select a valid savings goal.');
            return;
        }

        const amt = Number(amount);
        if (!Number.isFinite(amt) || amt <= 0) {
            setError('Amount must be greater than zero.');
            return;
        }

        const chosenAccount = accounts.find((a) => a.id === accountId) ?? null;

        if (mode === 'contribution') {
            if (chosenAccount && amt > Number(chosenAccount.balance || 0)) {
                setError(
                    `Amount exceeds ${chosenAccount.account_type.toUpperCase()} balance (${formatCurrency(
                        Number(chosenAccount.balance)
                    )}).`
                );
                return;
            }
            if (accounts.length > 0 && amt > availableToSpend) {
                setError(
                    `Cannot reserve more than Available to Spend (${formatCurrency(
                        availableToSpend
                    )}).`
                );
                return;
            }
        } else if (amt > selectedGoalSaved) {
            setError(
                `Withdrawal cannot exceed goal savings (${formatCurrency(selectedGoalSaved)}).`
            );
            return;
        }

        setSubmitting(true);
        const { error: txErr } = await recordSavingsTransfer(userId, {
            goal: selectedGoal,
            currentSaved: selectedGoalSaved,
            transaction_type: mode,
            amount: amt,
            transaction_date: date,
            account: chosenAccount,
            payment_method: paymentMethod,
            notes,
        });
        setSubmitting(false);

        if (txErr) {
            setError(txErr);
            return;
        }

        onSuccess(
            mode === 'contribution'
                ? `Added ${formatCurrency(amt)} to "${selectedGoal.goal_name}".`
                : `Withdrew ${formatCurrency(amt)} from "${selectedGoal.goal_name}".`
        );
    };

    return (
        <section className="dash-card sp-form-card">
            <div className="dash-card-head">
                <h3>{mode === 'contribution' ? 'Add Savings' : 'Withdraw Savings'}</h3>
                <small>
                    {mode === 'contribution'
                        ? `Available to Spend: ${formatCurrency(availableToSpend)}`
                        : selectedGoal
                          ? `Goal Balance: ${formatCurrency(selectedGoalSaved)}`
                          : ''}
                </small>
            </div>

            {eligibleGoals.length === 0 ? (
                <div className="dash-empty-box">
                    {mode === 'contribution'
                        ? 'No active goals available. Create or resume a goal first.'
                        : 'No goals have saved funds available for withdrawal.'}
                </div>
            ) : (
                <form onSubmit={handleSubmit} className="sp-form">
                    <div className="sp-form-grid">
                        <label>
                            Select Goal *
                            <select
                                value={goalId}
                                onChange={(e) => setGoalId(e.target.value)}
                                required
                            >
                                {eligibleGoals.map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.goal_name} (Saved:{' '}
                                        {formatCurrency(
                                            computeGoalCurrentSavings(g, transactions)
                                        )}
                                        )
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            {mode === 'contribution' ? 'Amount (₹) *' : 'Withdrawal Amount (₹) *'}
                            <input
                                type="number"
                                min="1"
                                step="0.01"
                                placeholder="0.00"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                required
                            />
                        </label>

                        <label>
                            {mode === 'contribution' ? 'Savings Date *' : 'Withdrawal Date *'}
                            <input
                                type="date"
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                                required
                            />
                        </label>

                        <label>
                            Payment Method *
                            <select
                                value={paymentMethod}
                                onChange={(e) =>
                                    setPaymentMethod(e.target.value as SaveoraPaymentMethodId)
                                }
                                required
                            >
                                {SAVEORA_PAYMENT_METHODS.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            {mode === 'contribution'
                                ? 'Source Account'
                                : 'Destination Account'}
                            <select
                                value={accountId}
                                onChange={(e) => setAccountId(e.target.value)}
                            >
                                {accounts.length === 0 ? (
                                    <option value="">No linked accounts yet</option>
                                ) : (
                                    accounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>
                                            {acc.account_type.toUpperCase()} (
                                            {formatCurrency(Number(acc.balance))})
                                        </option>
                                    ))
                                )}
                            </select>
                        </label>
                    </div>

                    <label>
                        {mode === 'contribution' ? 'Notes (Optional)' : 'Reason / Notes'}
                        <textarea
                            rows={2}
                            placeholder={
                                mode === 'contribution'
                                    ? 'Monthly savings reserve...'
                                    : 'Reason for withdrawing savings...'
                            }
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                        />
                    </label>

                    <div className="sv-rule-note">
                        Note: Moving funds between your accounts and savings reserves does not
                        increase Total Money or count as new income/expense.
                    </div>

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
                                ? 'Processing...'
                                : mode === 'contribution'
                                  ? 'Confirm Savings'
                                  : 'Confirm Withdrawal'}
                        </button>
                    </div>
                </form>
            )}
        </section>
    );
}
