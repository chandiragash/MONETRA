import { useState, type FormEvent } from 'react';
import { Upload } from 'lucide-react';
import {
    createIncome,
    createRecurringIncome,
    INFLOW_PAYMENT_METHODS,
    updateIncome,
    uploadInflowAttachment,
    type IncomeCategoryRow,
    type IncomeRecord,
    type InflowPaymentMethodId,
    type RecurringIncomeFrequency,
} from '../../services/inflowService';
import {
    formatCurrency,
    type AccountKind,
    type AccountRecord,
} from '../../utils/financialCalculations';

interface InflowFormProps {
    userId: string;
    categories: IncomeCategoryRow[];
    accounts: AccountRecord[];
    editingIncome: IncomeRecord | null;
    tablesMissing: boolean;
    onDone: (msg: string, stayOnForm: boolean) => void;
    onCancel: () => void;
}

export default function InflowForm({
    userId,
    categories,
    accounts,
    editingIncome,
    tablesMissing,
    onDone,
    onCancel,
}: InflowFormProps) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const activeCategories = categories.filter((c) => !c.is_disabled);

    const [title, setTitle] = useState(editingIncome?.title ?? '');
    const [amount, setAmount] = useState(editingIncome ? String(editingIncome.amount) : '');
    const [category, setCategory] = useState(
        editingIncome?.category ?? activeCategories[0]?.name ?? 'Salary'
    );
    const [date, setDate] = useState(
        editingIncome?.transaction_date.slice(0, 10) ?? todayIso
    );
    const [paymentMethod, setPaymentMethod] = useState<InflowPaymentMethodId>(
        (editingIncome?.payment_method as InflowPaymentMethodId) ?? 'bank_transfer'
    );
    const [accountType, setAccountType] = useState<AccountKind | 'none'>(
        editingIncome?.account_type ?? 'bank'
    );
    const [description, setDescription] = useState(editingIncome?.description ?? '');
    const [attachment, setAttachment] = useState<File | null>(null);

    const [makeRecurring, setMakeRecurring] = useState(false);
    const [recFreq, setRecFreq] = useState<RecurringIncomeFrequency>('monthly');
    const [recEndDate, setRecEndDate] = useState('');

    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const cashBal = accounts.find((a) => a.account_type === 'cash')?.balance ?? 0;
    const bankBal = accounts.find((a) => a.account_type === 'bank')?.balance ?? 0;

    const handleMethodChange = (next: InflowPaymentMethodId) => {
        setPaymentMethod(next);
        const opt = INFLOW_PAYMENT_METHODS.find((m) => m.id === next);
        setAccountType(opt?.defaultAccount ?? 'none');
    };

    const submitIncome = async (addAnother: boolean) => {
        if (submitting) return;
        setError('');

        if (tablesMissing) {
            setError('Run the Inflow database migration first.');
            return;
        }
        if (!title.trim()) {
            setError('Income title is required.');
            return;
        }
        const amt = Number(amount);
        if (!Number.isFinite(amt) || amt <= 0) {
            setError('Amount must be greater than zero.');
            return;
        }
        if (!category) {
            setError('Income category is required.');
            return;
        }
        if (!date) {
            setError('Income date is required.');
            return;
        }

        setSubmitting(true);

        try {
            let receiptPath = editingIncome?.receipt_path ?? null;
            if (attachment) {
                const upRes = await uploadInflowAttachment(userId, attachment);
                if (upRes.error) {
                    setError(upRes.error);
                    setSubmitting(false);
                    return;
                }
                receiptPath = upRes.path;
            }

            const payload = {
                title: title.trim(),
                amount: amt,
                category,
                transaction_date: date,
                payment_method: paymentMethod,
                account_type: accountType === 'none' ? null : accountType,
                description: description.trim(),
                receipt_path: receiptPath,
            };

            if (editingIncome) {
                const { error: updErr } = await updateIncome(userId, editingIncome, payload);
                if (updErr) {
                    setError(updErr);
                    return;
                }
                onDone(`Updated income "${payload.title}".`, false);
            } else {
                const { error: crErr } = await createIncome(userId, payload);
                if (crErr) {
                    setError(crErr);
                    return;
                }

                if (makeRecurring) {
                    await createRecurringIncome(userId, {
                        title: payload.title,
                        category: payload.category,
                        expected_amount: amt,
                        frequency: recFreq,
                        payment_method: paymentMethod,
                        account_type: payload.account_type,
                        start_date: date,
                        end_date: recEndDate || null,
                        reminder_enabled: true,
                    });
                }

                if (addAnother) {
                    setTitle('');
                    setAmount('');
                    setDescription('');
                    setAttachment(null);
                    setMakeRecurring(false);
                }
                onDone(
                    `Saved income "${payload.title}" (${formatCurrency(amt)}).`,
                    addAnother
                );
            }
        } catch {
            setError('Unable to save income. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        void submitIncome(false);
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <h3>{editingIncome ? 'Edit Income' : 'Add New Income'}</h3>
            </div>

            <form onSubmit={handleFormSubmit} className="sp-form">
                <div className="sp-form-grid">
                    <label>
                        Income Title *
                        <input
                            type="text"
                            placeholder="e.g., Monthly Salary, Client Project"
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
                        Income Category *
                        <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            required
                        >
                            {activeCategories.map((c) => (
                                <option key={c.id} value={c.name}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Income Date *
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
                                handleMethodChange(e.target.value as InflowPaymentMethodId)
                            }
                            required
                        >
                            {INFLOW_PAYMENT_METHODS.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {m.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Received Into Account
                        <select
                            value={accountType}
                            onChange={(e) =>
                                setAccountType(e.target.value as AccountKind | 'none')
                            }
                        >
                            <option value="bank">
                                Bank ({formatCurrency(Number(bankBal))})
                            </option>
                            <option value="cash">
                                Cash ({formatCurrency(Number(cashBal))})
                            </option>
                            <option value="none">No Account Update</option>
                        </select>
                    </label>
                </div>

                <label>
                    Description (Optional)
                    <textarea
                        rows={2}
                        placeholder="Source details, invoice number, or notes..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </label>

                <label className="sp-file-label">
                    <span>Attachment (Optional — JPG, PNG, WebP, PDF up to 5MB)</span>
                    <div className="sp-file-box">
                        <Upload size={15} />
                        <span>
                            {attachment
                                ? attachment.name
                                : editingIncome?.receipt_path
                                  ? 'Existing attachment saved (choose file to replace)'
                                  : 'Choose payslip or invoice'}
                        </span>
                        <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf"
                            onChange={(e) => setAttachment(e.target.files?.[0] ?? null)}
                        />
                    </div>
                </label>

                {!editingIncome && (
                    <div className="in-rec-box">
                        <label className="sp-check">
                            <input
                                type="checkbox"
                                checked={makeRecurring}
                                onChange={(e) => setMakeRecurring(e.target.checked)}
                            />
                            <span>Also create recurring expected-income reminder</span>
                        </label>
                        {makeRecurring && (
                            <div className="sp-form-grid" style={{ marginTop: '10px' }}>
                                <label>
                                    Frequency
                                    <select
                                        value={recFreq}
                                        onChange={(e) =>
                                            setRecFreq(
                                                e.target.value as RecurringIncomeFrequency
                                            )
                                        }
                                    >
                                        <option value="weekly">Weekly</option>
                                        <option value="monthly">Monthly</option>
                                        <option value="yearly">Yearly</option>
                                    </select>
                                </label>
                                <label>
                                    End Date (Optional)
                                    <input
                                        type="date"
                                        value={recEndDate}
                                        onChange={(e) => setRecEndDate(e.target.value)}
                                    />
                                </label>
                            </div>
                        )}
                    </div>
                )}

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions" style={{ gap: '8px' }}>
                    <button type="button" className="dash-btn-outline" onClick={onCancel}>
                        Cancel
                    </button>
                    {!editingIncome && (
                        <button
                            type="button"
                            className="dash-btn-outline"
                            disabled={submitting}
                            onClick={() => void submitIncome(true)}
                        >
                            Save and Add Another
                        </button>
                    )}
                    <button
                        type="submit"
                        className="dash-btn-primary"
                        disabled={submitting}
                    >
                        {submitting
                            ? 'Saving...'
                            : editingIncome
                              ? 'Update Income'
                              : 'Save Income'}
                    </button>
                </div>
            </form>
        </div>
    );
}
