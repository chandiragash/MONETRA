import { useState, type FormEvent } from 'react';
import { Upload } from 'lucide-react';
import {
    createExpense,
    PAYMENT_METHOD_OPTIONS,
    updateExpense,
    uploadReceipt,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
    type PaymentMethodId,
} from '../../services/spendlyService';
import type { AccountKind, AccountRecord } from '../../utils/financialCalculations';
import { formatCurrency } from '../../utils/financialCalculations';

interface SpendlyFormProps {
    userId: string;
    categories: ExpenseCategoryRecord[];
    accounts: AccountRecord[];
    editingExpense: ExpenseRecord | null;
    tablesMissing: boolean;
    onSuccess: (message: string) => void;
    onCancelEdit: () => void;
}

export default function SpendlyForm({
    userId,
    categories,
    accounts,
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

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const cashBal = accounts.find((a) => a.account_type === 'cash')?.balance ?? 0;
    const bankBal = accounts.find((a) => a.account_type === 'bank')?.balance ?? 0;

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
                const { error: createErr } = await createExpense(userId, payload);
                if (createErr) {
                    setError(createErr);
                    return;
                }
                setTitle('');
                setAmount('');
                setDescription('');
                setReceiptFile(null);
                onSuccess(`Added expense "${payload.title}" (${formatCurrency(numAmount)}).`);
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
