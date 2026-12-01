import { useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Eye, Pencil, Plus, Power, Repeat, Trash2, X } from 'lucide-react';
import {
    confirmRecurringIncomeReceipt,
    createIncomeCategory,
    createRecurringIncome,
    deleteIncomeCategory,
    deleteRecurringIncome,
    getInflowMethodLabel,
    INFLOW_PAYMENT_METHODS,
    updateIncomeCategory,
    type IncomeCategoryRow,
    type IncomeRecord,
    type InflowPaymentMethodId,
    type RecurringIncomeFrequency,
    type RecurringIncomeRow,
} from '../../services/inflowService';
import {
    formatCurrency,
    formatShortDate,
    type AccountKind,
} from '../../utils/financialCalculations';

interface InflowSourcesProps {
    mode: 'sources' | 'recurring';
    userId: string;
    categories: IncomeCategoryRow[];
    incomes: IncomeRecord[];
    recurring: RecurringIncomeRow[];
    tablesMissing: boolean;
    onRefresh: (msg?: string) => void;
}

export default function InflowSources({
    mode,
    userId,
    categories,
    incomes,
    recurring,
    tablesMissing,
    onRefresh,
}: InflowSourcesProps) {
    const todayIso = new Date().toISOString().slice(0, 10);

    // Sources state
    const [newSource, setNewSource] = useState('');
    const [sourceError, setSourceError] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [viewingSource, setViewingSource] = useState<string | null>(null);
    const [deletingSource, setDeletingSource] = useState<IncomeCategoryRow | null>(null);
    const [deletingLoading, setDeletingLoading] = useState(false);

    // Recurring state
    const [recTitle, setRecTitle] = useState('');
    const [recCategory, setRecCategory] = useState(categories[0]?.name ?? 'Salary');
    const [recAmount, setRecAmount] = useState('');
    const [recFreq, setRecFreq] = useState<RecurringIncomeFrequency>('monthly');
    const [recMethod, setRecMethod] = useState<InflowPaymentMethodId>('bank_transfer');
    const [recAccount, setRecAccount] = useState<AccountKind | 'none'>('bank');
    const [recStartDate, setRecStartDate] = useState(todayIso);
    const [recEndDate, setRecEndDate] = useState('');
    const [recReminder, setRecReminder] = useState(true);
    const [recError, setRecError] = useState('');

    const handleAddSource = async (e: FormEvent) => {
        e.preventDefault();
        setSourceError('');
        if (tablesMissing) {
            setSourceError('Run the Inflow database migration first.');
            return;
        }
        if (!newSource.trim()) {
            setSourceError('Source name is required.');
            return;
        }
        if (categories.some((c) => c.name.toLowerCase() === newSource.trim().toLowerCase())) {
            setSourceError('This income source already exists.');
            return;
        }
        const { error } = await createIncomeCategory(userId, newSource);
        if (error) {
            setSourceError(error);
            return;
        }
        setNewSource('');
        onRefresh(`Income source "${newSource.trim()}" created.`);
    };

    const handleRenameSource = async (cat: IncomeCategoryRow) => {
        if (!editName.trim()) return;
        const { error } = await updateIncomeCategory(userId, cat.id, cat.name, {
            name: editName.trim(),
        });
        if (error) {
            setSourceError(error);
            return;
        }
        setEditingId(null);
        onRefresh(`Updated source to "${editName.trim()}".`);
    };

    const handleToggleSource = async (cat: IncomeCategoryRow) => {
        const { error } = await updateIncomeCategory(userId, cat.id, cat.name, {
            is_disabled: !cat.is_disabled,
        });
        if (error) {
            setSourceError(error);
            return;
        }
        onRefresh(
            `Source "${cat.name}" ${cat.is_disabled ? 'enabled' : 'disabled'}.`
        );
    };

    const handleConfirmDeleteSource = async () => {
        if (!deletingSource) return;
        setSourceError('');
        if (tablesMissing) {
            setSourceError('Run the Inflow database migration first.');
            setDeletingSource(null);
            return;
        }
        if (categories.length <= 1) {
            setSourceError('Keep at least one income source, or add another before deleting this.');
            setDeletingSource(null);
            return;
        }
        setDeletingLoading(true);
        const target = deletingSource;
        const { error } = await deleteIncomeCategory(userId, target.id);
        setDeletingLoading(false);
        if (error) {
            setSourceError(error);
            setDeletingSource(null);
            return;
        }
        if (viewingSource === target.name) {
            setViewingSource(null);
        }
        if (recCategory === target.name) {
            const fallback = categories.find((c) => c.id !== target.id && !c.is_disabled);
            setRecCategory(fallback?.name ?? '');
        }
        setDeletingSource(null);
        onRefresh(`Income source "${target.name}" deleted.`);
    };

    const handleCreateRecurring = async (e: FormEvent) => {
        e.preventDefault();
        setRecError('');
        if (tablesMissing) {
            setRecError('Run the Inflow database migration first.');
            return;
        }
        const amt = Number(recAmount);
        if (!recTitle.trim() || !Number.isFinite(amt) || amt <= 0) {
            setRecError('Valid title and positive expected amount are required.');
            return;
        }

        const { error } = await createRecurringIncome(userId, {
            title: recTitle,
            category: recCategory,
            expected_amount: amt,
            frequency: recFreq,
            payment_method: recMethod,
            account_type: recAccount === 'none' ? null : recAccount,
            start_date: recStartDate,
            end_date: recEndDate || null,
            reminder_enabled: recReminder,
        });
        if (error) {
            setRecError(error);
            return;
        }
        setRecTitle('');
        setRecAmount('');
        setRecEndDate('');
        onRefresh(`Expected income reminder "${recTitle.trim()}" created.`);
    };

    const handleConfirmReceipt = async (sch: RecurringIncomeRow) => {
        setRecError('');
        const { error } = await confirmRecurringIncomeReceipt(userId, sch);
        if (error) {
            setRecError(error);
            return;
        }
        onRefresh(`Confirmed receipt of "${sch.title}" (${formatCurrency(Number(sch.expected_amount))}).`);
    };

    if (mode === 'sources') {
        const sourceHistory = viewingSource
            ? incomes.filter((i) => i.category === viewingSource)
            : [];

        return (
            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Income Sources ({categories.length})</h3>
                    <small>Disabling a source preserves historical income records</small>
                </div>

                <form onSubmit={handleAddSource} className="sp-inline-form">
                    <input
                        type="text"
                        placeholder="Add custom income source..."
                        value={newSource}
                        onChange={(e) => setNewSource(e.target.value)}
                    />
                    <button type="submit" className="dash-btn-primary">
                        <Plus size={14} />
                        <span>Add Source</span>
                    </button>
                </form>

                {sourceError && <div className="sp-alert error">{sourceError}</div>}

                <ul className="sp-cat-list">
                    {categories.map((cat) => {
                        const matching = incomes.filter((i) => i.category === cat.name);
                        const total = matching.reduce((s, i) => s + Number(i.amount), 0);
                        const isEdit = editingId === cat.id;

                        return (
                            <li
                                key={cat.id}
                                className={`sp-cat-item ${cat.is_disabled ? 'disabled' : ''}`}
                            >
                                {isEdit ? (
                                    <div className="sp-cat-edit-row">
                                        <input
                                            type="text"
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleRenameSource(cat)}
                                            aria-label="Save source"
                                        >
                                            <Check size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setEditingId(null)}
                                            aria-label="Cancel edit"
                                        >
                                            <X size={14} />
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <div className="sp-cat-meta">
                                            <strong>{cat.name}</strong>
                                            <small>
                                                {matching.length} record(s) • Total:{' '}
                                                {formatCurrency(total)}
                                                {cat.is_disabled ? ' • Disabled' : ''}
                                            </small>
                                        </div>

                                        <div className="cal-row-actions">
                                            <button
                                                type="button"
                                                onClick={() => setViewingSource(cat.name)}
                                                title="View source history"
                                            >
                                                <Eye size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingId(cat.id);
                                                    setEditName(cat.name);
                                                }}
                                                title="Rename source"
                                            >
                                                <Pencil size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleToggleSource(cat)}
                                                title={cat.is_disabled ? 'Enable' : 'Disable'}
                                                aria-label={cat.is_disabled ? `Enable ${cat.name}` : `Disable ${cat.name}`}
                                            >
                                                <Power size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSourceError('');
                                                    setDeletingSource(cat);
                                                }}
                                                title="Delete source"
                                                aria-label={`Delete ${cat.name}`}
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </>
                                )}
                            </li>
                        );
                    })}
                </ul>

                {viewingSource && (
                    <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                        <div className="cal-modal ln-detail-modal">
                            <div className="dash-card-head">
                                <h3>{viewingSource} — History</h3>
                                <button
                                    type="button"
                                    className="cal-close-btn"
                                    onClick={() => setViewingSource(null)}
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            {sourceHistory.length === 0 ? (
                                <div className="dash-empty-box compact">
                                    No income records for this source yet.
                                </div>
                            ) : (
                                <ul className="cal-event-list">
                                    {sourceHistory.map((inc) => (
                                        <li key={inc.id} className="cal-event-row">
                                            <div className="cal-event-info">
                                                <strong>{inc.title}</strong>
                                                <small>
                                                    {formatShortDate(inc.transaction_date)} •{' '}
                                                    {getInflowMethodLabel(inc.payment_method)}
                                                </small>
                                            </div>
                                            <strong className="income">
                                                +{formatCurrency(Number(inc.amount))}
                                            </strong>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                )}

                {deletingSource && (
                    <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                        <div className="cal-modal">
                            <div className="dash-card-head">
                                <h3>Delete Income Source</h3>
                                <button
                                    type="button"
                                    className="cal-close-btn"
                                    onClick={() => setDeletingSource(null)}
                                    disabled={deletingLoading}
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            <p className="sp-modal-text">
                                Delete income source <strong>{deletingSource.name}</strong>?
                                {incomes.some((i) => i.category === deletingSource.name) &&
                                    ' Existing historical income records using this source will be preserved.'}
                            </p>
                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setDeletingSource(null)}
                                    disabled={deletingLoading}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={handleConfirmDeleteSource}
                                    disabled={deletingLoading}
                                >
                                    <Trash2 size={14} />
                                    <span>{deletingLoading ? 'Deleting...' : 'Delete Source'}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </section>
        );
    }

    return (
        <div className="sp-two-col">
            <section className="dash-card">
                <div className="dash-card-head">
                    <span className="dash-icon-title">
                        <Repeat size={16} />
                        <h3>Add Recurring Income Reminder</h3>
                    </span>
                </div>

                <form onSubmit={handleCreateRecurring} className="sp-rec-form">
                    <div className="sp-form-grid">
                        <label>
                            Title *
                            <input
                                type="text"
                                placeholder="e.g., Monthly Salary"
                                value={recTitle}
                                onChange={(e) => setRecTitle(e.target.value)}
                                required
                            />
                        </label>
                        <label>
                            Expected Amount (₹) *
                            <input
                                type="number"
                                min="1"
                                step="0.01"
                                placeholder="0.00"
                                value={recAmount}
                                onChange={(e) => setRecAmount(e.target.value)}
                                required
                            />
                        </label>
                        <label>
                            Category
                            <select
                                value={recCategory}
                                onChange={(e) => setRecCategory(e.target.value)}
                            >
                                {categories
                                    .filter((c) => !c.is_disabled)
                                    .map((c) => (
                                        <option key={c.id} value={c.name}>
                                            {c.name}
                                        </option>
                                    ))}
                            </select>
                        </label>
                        <label>
                            Frequency
                            <select
                                value={recFreq}
                                onChange={(e) =>
                                    setRecFreq(e.target.value as RecurringIncomeFrequency)
                                }
                            >
                                <option value="weekly">Weekly</option>
                                <option value="monthly">Monthly</option>
                                <option value="yearly">Yearly</option>
                            </select>
                        </label>
                        <label>
                            Payment Method
                            <select
                                value={recMethod}
                                onChange={(e) => {
                                    const pm = e.target.value as InflowPaymentMethodId;
                                    setRecMethod(pm);
                                    const opt = INFLOW_PAYMENT_METHODS.find((o) => o.id === pm);
                                    setRecAccount(opt?.defaultAccount ?? 'none');
                                }}
                            >
                                {INFLOW_PAYMENT_METHODS.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Start / Next Expected Date
                            <input
                                type="date"
                                value={recStartDate}
                                onChange={(e) => setRecStartDate(e.target.value)}
                                required
                            />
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

                    <label className="sp-check">
                        <input
                            type="checkbox"
                            checked={recReminder}
                            onChange={(e) => setRecReminder(e.target.checked)}
                        />
                        <span>Enable expected-income reminder (requires manual confirmation)</span>
                    </label>

                    {recError && <div className="sp-alert error">{recError}</div>}

                    <button type="submit" className="dash-btn-primary">
                        <Plus size={14} />
                        <span>Create Expected Reminder</span>
                    </button>
                </form>
            </section>

            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Expected Income Reminders ({recurring.length})</h3>
                    <small>Confirm receipt to credit account</small>
                </div>

                {recurring.length === 0 ? (
                    <div className="dash-empty-box compact">
                        No recurring income reminders scheduled yet.
                    </div>
                ) : (
                    <ul className="sp-rec-list">
                        {recurring.map((sch) => (
                            <li key={sch.id} className="sp-rec-item">
                                <div className="sp-rec-info">
                                    <strong>
                                        {sch.title} ({formatCurrency(Number(sch.expected_amount))})
                                    </strong>
                                    <small>
                                        {sch.frequency.toUpperCase()} • Next expected:{' '}
                                        {formatShortDate(sch.next_expected_date)} • {sch.category}
                                    </small>
                                </div>
                                <div className="sp-rec-actions">
                                    {sch.is_active && (
                                        <button
                                            type="button"
                                            className="dash-btn-primary sp-xs-btn"
                                            onClick={() => handleConfirmReceipt(sch)}
                                        >
                                            <CheckCircle2 size={12} />
                                            <span>Confirm Receipt</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={async () => {
                                            await deleteRecurringIncome(userId, sch.id);
                                            onRefresh('Recurring income reminder deleted.');
                                        }}
                                        aria-label="Delete schedule"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
