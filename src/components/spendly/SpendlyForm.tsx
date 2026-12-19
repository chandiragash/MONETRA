import { useState, type FormEvent } from 'react';
import { Info, ShieldAlert, Upload } from 'lucide-react';
import {
    createExpense,
    PAYMENT_METHOD_OPTIONS,
    updateExpense,
    uploadReceipt,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
    type PaymentMethodId,
    type SpendlyBorrowedLoanOption,
} from '../../services/spendlyService';
import type { AccountKind, AccountRecord } from '../../utils/financialCalculations';
import { formatCurrency } from '../../utils/financialCalculations';

export interface ExpenseSuccessInfo {
    message: string;
    savingsUsed: boolean;
    availableDeducted: number;
    savingsDeducted: number;
    remainingAvailable: number;
    remainingSavings: number;
}

interface SpendlyFormProps {
    userId: string;
    categories: ExpenseCategoryRecord[];
    accounts: AccountRecord[];
    borrowedLoans?: SpendlyBorrowedLoanOption[];
    availableToSpend: number;
    reservedSavings: number;
    editingExpense: ExpenseRecord | null;
    tablesMissing: boolean;
    onSuccess: (message: string, fallbackInfo?: ExpenseSuccessInfo) => void;
    onCancelEdit: () => void;
}

function generateRequestUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export default function SpendlyForm({
    userId,
    categories,
    accounts,
    borrowedLoans = [],
    availableToSpend,
    reservedSavings,
    editingExpense,
    tablesMissing,
    onSuccess,
    onCancelEdit,
}: SpendlyFormProps) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeCategories = categories.filter((c) => !c.is_disabled);

    const [title, setTitle] = useState(editingExpense?.title ?? '');
    const [amount, setAmount] = useState(
        editingExpense ? String(editingExpense.amount) : ''
    );
    const [category, setCategory] = useState(
        editingExpense?.category ?? activeCategories[0]?.name ?? 'Other'
    );
    const [date, setDate] = useState(
        editingExpense?.transaction_date.slice(0, 10) ?? todayIso
    );
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>(
        (editingExpense?.payment_method as PaymentMethodId) ?? 'upi'
    );
    const [accountType, setAccountType] = useState<AccountKind | 'none'>(
        editingExpense?.account_type ?? 'bank'
    );
    const [description, setDescription] = useState(editingExpense?.description ?? '');
    const [receiptFile, setReceiptFile] = useState<File | null>(null);
    const [fundingSource, setFundingSource] = useState<'personal' | 'borrowed'>(
        editingExpense?.funding_source === 'borrowed' ? 'borrowed' : 'personal'
    );
    const [custodyLoanId, setCustodyLoanId] = useState<string>(
        editingExpense?.custody_loan_id ?? borrowedLoans[0]?.id ?? ''
    );
    const [clientRequestId, setClientRequestId] = useState<string>(() => generateRequestUuid());

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const cashBal = accounts.find((a) => a.account_type === 'cash')?.balance ?? 0;
    const bankBal = accounts.find((a) => a.account_type === 'bank')?.balance ?? 0;
    const combinedBalance = Math.max(0, availableToSpend + reservedSavings);

    const selectedBorrowedLoan =
        borrowedLoans.find((l) => l.id === custodyLoanId) ?? borrowedLoans[0] ?? null;
    const unspentBorrowedBalance = selectedBorrowedLoan
        ? Math.max(
              0,
              Number(selectedBorrowedLoan.principal_amount || 0) -
                  Number(selectedBorrowedLoan.amount_spent || 0)
          )
        : 0;
    const usesBorrowedFunds = !editingExpense && fundingSource === 'borrowed';

    const parsedAmount = Number(amount);
    const hasPositiveAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;
    const usesAccountFunds = accountType !== 'none';

    const previewAvailDeduct =
        !editingExpense && !usesBorrowedFunds && usesAccountFunds && hasPositiveAmount
            ? Math.min(parsedAmount, availableToSpend)
            : 0;
    const previewSavingsDeduct =
        !editingExpense && !usesBorrowedFunds && usesAccountFunds && hasPositiveAmount
            ? Math.max(0, Math.round((parsedAmount - previewAvailDeduct) * 100) / 100)
            : 0;
    const isInsufficientCombined =
        !editingExpense &&
        !usesBorrowedFunds &&
        usesAccountFunds &&
        hasPositiveAmount &&
        parsedAmount > combinedBalance;
    const isInsufficientBorrowed =
        usesBorrowedFunds &&
        hasPositiveAmount &&
        (!selectedBorrowedLoan || parsedAmount > unspentBorrowedBalance);
    const willUseSavingsFallback =
        !editingExpense &&
        !usesBorrowedFunds &&
        usesAccountFunds &&
        hasPositiveAmount &&
        !isInsufficientCombined &&
        previewSavingsDeduct > 0;

    const handlePaymentMethodChange = (nextMethod: PaymentMethodId) => {
        setPaymentMethod(nextMethod);
        const opt = PAYMENT_METHOD_OPTIONS.find((m) => m.id === nextMethod);
        setAccountType(opt?.defaultAccount ?? 'none');
    };

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (submitting) return;

        setError('');

        if (tablesMissing) {
            setError('Run the Spendly database migration before saving expenses.');
            return;
        }
        if (!title.trim()) {
            setError('Expense title is required.');
            return;
        }
        const numAmount = Number(amount);
        if (!Number.isFinite(numAmount) || numAmount <= 0) {
            setError('Amount must be greater than zero.');
            return;
        }
        if (!category) {
            setError('Category is required.');
            return;
        }
        if (!date) {
            setError('Date is required.');
            return;
        }
        if (!paymentMethod) {
            setError('Payment method is required.');
            return;
        }
        if (usesBorrowedFunds) {
            if (!selectedBorrowedLoan) {
                setError('Select an active borrowed loan record to fund this expense.');
                return;
            }
            if (numAmount > unspentBorrowedBalance) {
                setError(
                    `Expense (${formatCurrency(numAmount)}) exceeds remaining unspent borrowed funds (${formatCurrency(unspentBorrowedBalance)}).`
                );
                return;
            }
        }
        if (isInsufficientCombined) {
            setError(
                `Insufficient combined balance (${formatCurrency(combinedBalance)}). Cannot cover ${formatCurrency(numAmount)} without partial or negative deduction.`
            );
            return;
        }

        setSubmitting(true);

        try {
            let receiptPath: string | null | undefined = editingExpense?.receipt_path;

            if (receiptFile) {
                const uploadRes = await uploadReceipt(userId, receiptFile);
                if (uploadRes.error) {
                    setError(uploadRes.error);
                    setSubmitting(false);
                    return;
                }
                receiptPath = uploadRes.path;
            }

            const payload = {
                title: title.trim(),
                amount: numAmount,
                category,
                transaction_date: date,
                payment_method: paymentMethod,
                account_type: accountType === 'none' ? null : accountType,
                description: description.trim(),
                receipt_path: receiptPath ?? null,
                funding_source: usesBorrowedFunds ? ('borrowed' as const) : ('personal' as const),
                custody_loan_id: usesBorrowedFunds && selectedBorrowedLoan ? selectedBorrowedLoan.id : null,
            };

            if (editingExpense) {
                const { error: updErr } = await updateExpense(
                    userId,
                    editingExpense,
                    payload
                );
                if (updErr) {
                    setError(updErr);
                    return;
                }
                onSuccess(`Updated expense "${payload.title}".`);
            } else {
                const result = await createExpense(userId, payload, clientRequestId);
                if (result.error) {
                    setError(result.error);
                    return;
                }
                setTitle('');
                setAmount('');
                setDescription('');
                setReceiptFile(null);
                setClientRequestId(generateRequestUuid());

                const info: ExpenseSuccessInfo = {
                    message:
                        result.savingsDeducted > 0
                            ? `Saved "${payload.title}" (${formatCurrency(
                                  numAmount
                              )}): ${formatCurrency(
                                  result.availableDeducted
                              )} from Available to Spend + ${formatCurrency(
                                  result.savingsDeducted
                              )} automatically from Savings.`
                            : `Added expense "${payload.title}" (${formatCurrency(numAmount)}).`,
                    savingsUsed: result.savingsDeducted > 0,
                    availableDeducted: result.availableDeducted,
                    savingsDeducted: result.savingsDeducted,
                    remainingAvailable: result.remainingAvailable,
                    remainingSavings: result.remainingSavings,
                };
                onSuccess(info.message, info);
            }
        } catch {
            setError('Unable to save expense. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <h3>{editingExpense ? 'Edit Expense' : 'Add New Expense'}</h3>
                {editingExpense && (
                    <button
                        type="button"
                        className="dash-btn-outline sp-sm-btn"
                        onClick={onCancelEdit}
                    >
                        Cancel Edit
                    </button>
                )}
            </div>

            <form onSubmit={handleSubmit} className="sp-form">
                <div className="sp-form-grid">
                    <label>
                        Expense Title *
                        <input
                            type="text"
                            placeholder="e.g., Lunch, Metro Ticket, Electricity Bill"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Amount (₹) *
                        <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            placeholder="0.00"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Category *
                        <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            required
                        >
                            {activeCategories.map((cat) => (
                                <option key={cat.id} value={cat.name}>
                                    {cat.name}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Date *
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
                                handlePaymentMethodChange(e.target.value as PaymentMethodId)
                            }
                            required
                        >
                            {PAYMENT_METHOD_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Deduct From Account
                        <select
                            value={accountType}
                            onChange={(e) =>
                                setAccountType(e.target.value as AccountKind | 'none')
                            }
                        >
                            <option value="cash">
                                Cash ({formatCurrency(Number(cashBal))})
                            </option>
                            <option value="bank">
                                Bank ({formatCurrency(Number(bankBal))})
                            </option>
                            <option value="none">No Account Deduction (e.g. Credit Card)</option>
                        </select>
                    </label>

                    {!editingExpense && (
                        <label>
                            Funding Source
                            <select
                                value={fundingSource}
                                onChange={(e) =>
                                    setFundingSource(e.target.value as 'personal' | 'borrowed')
                                }
                            >
                                <option value="personal">Personal Funds</option>
                                <option value="borrowed">Borrowed Funds (Custody Loan)</option>
                            </select>
                        </label>
                    )}

                    {usesBorrowedFunds && (
                        <label>
                            Select Borrowed Loan *
                            <select
                                value={selectedBorrowedLoan?.id ?? ''}
                                onChange={(e) => setCustodyLoanId(e.target.value)}
                                required
                            >
                                {borrowedLoans.length === 0 ? (
                                    <option value="">
                                        No unspent borrowed loans available — add one in Custody
                                    </option>
                                ) : (
                                    borrowedLoans.map((loan) => {
                                        const unspent = Math.max(
                                            0,
                                            Number(loan.principal_amount) -
                                                Number(loan.amount_spent)
                                        );
                                        return (
                                            <option key={loan.id} value={loan.id}>
                                                {loan.lender_name} — Borrowed{' '}
                                                {formatCurrency(Number(loan.principal_amount))} •
                                                Unspent {formatCurrency(unspent)}
                                            </option>
                                        );
                                    })
                                )}
                            </select>
                        </label>
                    )}
                </div>

                <label>
                    Description (Optional)
                    <textarea
                        rows={2}
                        placeholder="Add notes, merchant name, or details..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </label>

                <label className="sp-file-label">
                    <span>Receipt Attachment (Optional — JPG, PNG, WebP, PDF up to 5MB)</span>
                    <div className="sp-file-box">
                        <Upload size={15} />
                        <span>
                            {receiptFile
                                ? receiptFile.name
                                : editingExpense?.receipt_path
                                  ? 'Existing receipt attached (choose file to replace)'
                                  : 'Choose receipt file'}
                        </span>
                        <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf"
                            onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                        />
                    </div>
                </label>

                {!editingExpense && usesBorrowedFunds && (
                    <div className="sp-coverage-box">
                        <div className="sp-coverage-stats">
                            <span>
                                Funding Mode: <strong>Borrowed Funds</strong>
                            </span>
                            {selectedBorrowedLoan && (
                                <>
                                    <span>
                                        Lender: <strong>{selectedBorrowedLoan.lender_name}</strong>
                                    </span>
                                    <span>
                                        Unspent Loan Funds:{' '}
                                        <strong>{formatCurrency(unspentBorrowedBalance)}</strong>
                                    </span>
                                </>
                            )}
                        </div>
                        <div className="sp-fallback-preview">
                            <Info size={14} style={{ flexShrink: 0 }} />
                            <span>
                                Spending borrowed funds reduces your Cash/Bank balance once and tracks
                                loan utilization without reducing your outstanding debt owed to the
                                lender.
                            </span>
                        </div>
                        {isInsufficientBorrowed && (
                            <div className="sp-alert error" style={{ marginTop: 6 }}>
                                <ShieldAlert
                                    size={14}
                                    style={{ verticalAlign: 'middle', marginRight: 6 }}
                                />
                                Select a borrowed loan with at least{' '}
                                {formatCurrency(parsedAmount)} unspent funds.
                            </div>
                        )}
                    </div>
                )}

                {!editingExpense && !usesBorrowedFunds && usesAccountFunds && (
                    <div className="sp-coverage-box">
                        <div className="sp-coverage-stats">
                            <span>
                                Available to Spend: <strong>{formatCurrency(availableToSpend)}</strong>
                            </span>
                            <span>
                                Savings Reserve: <strong>{formatCurrency(reservedSavings)}</strong>
                            </span>
                            <span>
                                Combined Power: <strong>{formatCurrency(combinedBalance)}</strong>
                            </span>
                        </div>

                        {willUseSavingsFallback && (
                            <div className="sp-fallback-preview">
                                <Info size={14} style={{ flexShrink: 0 }} />
                                <span>
                                    Available to Spend ({formatCurrency(availableToSpend)}) is lower
                                    than {formatCurrency(parsedAmount)}. Deducting{' '}
                                    <b>{formatCurrency(previewAvailDeduct)}</b> from Available to
                                    Spend + <b>{formatCurrency(previewSavingsDeduct)}</b>{' '}
                                    automatically from Savings (Remaining Savings:{' '}
                                    <b>{formatCurrency(Math.max(0, reservedSavings - previewSavingsDeduct))}</b>).
                                </span>
                            </div>
                        )}

                        {isInsufficientCombined && (
                            <div className="sp-alert error" style={{ marginTop: 6 }}>
                                <ShieldAlert size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                                Combined balance ({formatCurrency(combinedBalance)}) is insufficient
                                for {formatCurrency(parsedAmount)}. No partial deductions will be made.
                            </div>
                        )}
                    </div>
                )}

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions">
                    <button
                        type="submit"
                        className="dash-btn-primary"
                        disabled={submitting}
                    >
                        {submitting
                            ? 'Saving...'
                            : editingExpense
                              ? 'Update Expense'
                              : 'Save Expense'}
                    </button>
                </div>
            </form>
        </div>
    );
}
