import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Power, Repeat, Trash2, X } from 'lucide-react';
import {
    createCategory,
    createRecurringExpense,
    deleteCategorySafe,
    deleteRecurringExpense,
    getPaymentMethodLabel,
    PAYMENT_METHOD_OPTIONS,
    recordRecurringExpenseNow,
    toggleRecurringActive,
    updateCategory,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
    type PaymentMethodId,
    type RecurringExpenseRecord,
    type RecurringFrequency,
} from '../../services/spendlyService';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';

interface SpendlyCategoriesProps {
    userId: string;
    categories: ExpenseCategoryRecord[];
    expenses: ExpenseRecord[];
    recurring: RecurringExpenseRecord[];
    tablesMissing: boolean;
    onRefresh: (msg?: string) => void;
}

const ICON_OPTIONS = [
    'tag',
    'utensils',
    'shopping-basket',
    'bus',
    'plane',
    'shopping-bag',
    'graduation-cap',
    'zap',
    'home',
    'heart-pulse',
    'film',
    'sparkles',
];

const COLOR_OPTIONS = [
    '#176F88',
    '#059669',
    '#DC5252',
    '#D97706',
    '#2563EB',
    '#7C3AED',
    '#101827',
    '#64748B',
];

export default function SpendlyCategories({
    userId,
    categories,
    expenses,
    recurring,
    tablesMissing,
    onRefresh,
}: SpendlyCategoriesProps) {
    const todayIso = new Date().toISOString().slice(0, 10);

    // Custom Category state
    const [catName, setCatName] = useState('');
    const [catIcon, setCatIcon] = useState('tag');
    const [catColor, setCatColor] = useState('#176F88');
    const [catError, setCatError] = useState('');

    // Edit Category inline
    const [editingCatId, setEditingCatId] = useState<string | null>(null);
    const [editCatName, setEditCatName] = useState('');
    const [editCatIcon, setEditCatIcon] = useState('tag');
    const [editCatColor, setEditCatColor] = useState('#176F88');

    // Safe delete modal
    const [deletingCat, setDeletingCat] = useState<ExpenseCategoryRecord | null>(null);
    const [reassignTarget, setReassignTarget] = useState('Other');

    // Recurring schedule state
    const [recTitle, setRecTitle] = useState('');
    const [recCategory, setRecCategory] = useState(categories[0]?.name ?? 'Bills & Utilities');
    const [recAmount, setRecAmount] = useState('');
    const [recFrequency, setRecFrequency] = useState<RecurringFrequency>('monthly');
    const [recMethod, setRecMethod] = useState<PaymentMethodId>('upi');
    const [recStartDate, setRecStartDate] = useState(todayIso);
    const [recEndDate, setRecEndDate] = useState('');
    const [recReminder, setRecReminder] = useState(true);
    const [recAutoRecord, setRecAutoRecord] = useState(false);
    const [recError, setRecError] = useState('');

    const handleCreateCategory = async (e: FormEvent) => {
        e.preventDefault();
        setCatError('');
        if (tablesMissing) {
            setCatError('Run the Spendly database migration first.');
            return;
        }
        if (!catName.trim()) {
            setCatError('Category name is required.');
            return;
        }
        if (categories.some((c) => c.name.toLowerCase() === catName.trim().toLowerCase())) {
            setCatError('A category with this name already exists.');
            return;
        }

        const { error } = await createCategory(userId, {
            name: catName,
            icon: catIcon,
            color: catColor,
        });
        if (error) {
            setCatError(error);
            return;
        }
        setCatName('');
        onRefresh(`Category "${catName.trim()}" created.`);
    };

    const startEditCategory = (cat: ExpenseCategoryRecord) => {
        setEditingCatId(cat.id);
        setEditCatName(cat.name);
        setEditCatIcon(cat.icon);
        setEditCatColor(cat.color);
    };

    const handleSaveEditCategory = async (cat: ExpenseCategoryRecord) => {
        setCatError('');
        if (!editCatName.trim()) return;
        const { error } = await updateCategory(userId, cat.id, cat.name, {
            name: editCatName.trim(),
            icon: editCatIcon,
            color: editCatColor,
        });
        if (error) {
            setCatError(error);
            return;
        }
        setEditingCatId(null);
        onRefresh(`Category "${editCatName.trim()}" updated.`);
    };

    const handleToggleDisabled = async (cat: ExpenseCategoryRecord) => {
        const { error } = await updateCategory(userId, cat.id, cat.name, {
            is_disabled: !cat.is_disabled,
        });
        if (error) {
            setCatError(error);
            return;
        }
        onRefresh(
            `Category "${cat.name}" ${cat.is_disabled ? 'enabled' : 'disabled'}.`
        );
    };

    const handleConfirmDeleteCategory = async () => {
        if (!deletingCat) return;
        const { error } = await deleteCategorySafe(userId, deletingCat, reassignTarget);
        if (error) {
            setCatError(error);
            setDeletingCat(null);
            return;
        }
        setDeletingCat(null);
        onRefresh(`Category "${deletingCat.name}" deleted.`);
    };

    const handleCreateRecurring = async (e: FormEvent) => {
        e.preventDefault();
        setRecError('');
        if (tablesMissing) {
            setRecError('Run the Spendly database migration first.');
            return;
        }
        if (!recTitle.trim()) {
            setRecError('Schedule title is required.');
            return;
        }
        const amt = Number(recAmount);
        if (!Number.isFinite(amt) || amt <= 0) {
            setRecError('Expected amount must be greater than zero.');
            return;
        }

        const { error } = await createRecurringExpense(userId, {
            title: recTitle,
            category: recCategory,
            expected_amount: amt,
            frequency: recFrequency,
            payment_method: recMethod,
            start_date: recStartDate,
            next_due_date: recStartDate,
            end_date: recEndDate || null,
            reminder_enabled: recReminder,
            auto_record: recAutoRecord,
        });
        if (error) {
            setRecError(error);
            return;
        }
        setRecTitle('');
        setRecAmount('');
        setRecEndDate('');
        onRefresh(`Recurring schedule "${recTitle.trim()}" created.`);
    };

    const handleRecordNow = async (rec: RecurringExpenseRecord) => {
        setRecError('');
        const { error } = await recordRecurringExpenseNow(userId, rec);
        if (error) {
            setRecError(error);
            return;
        }
        onRefresh(`Recorded expense for "${rec.title}".`);
    };

    return (
        <div className="sp-two-col">
            {/* CATEGORIES PANEL */}
            <section className="dash-card">
                <div className="dash-card-head">
                    <h3>Expense Categories</h3>
                    <small>{categories.length} total</small>
                </div>

                <form onSubmit={handleCreateCategory} className="sp-inline-form">
                    <input
                        type="text"
                        placeholder="New category name"
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                    />
                    <select value={catIcon} onChange={(e) => setCatIcon(e.target.value)}>
                        {ICON_OPTIONS.map((ic) => (
                            <option key={ic} value={ic}>
                                {ic}
                            </option>
                        ))}
                    </select>
                    <select value={catColor} onChange={(e) => setCatColor(e.target.value)}>
                        {COLOR_OPTIONS.map((clr) => (
                            <option key={clr} value={clr}>
                                {clr}
                            </option>
                        ))}
                    </select>
                    <button type="submit" className="dash-btn-primary">
                        <Plus size={14} />
                        <span>Add</span>
                    </button>
                </form>

                {catError && <div className="sp-alert error">{catError}</div>}

                <ul className="sp-cat-list">
                    {categories.map((cat) => {
                        const refCount = expenses.filter((e) => e.category === cat.name).length;
                        const isEditing = editingCatId === cat.id;

                        return (
                            <li
                                key={cat.id}
                                className={`sp-cat-item ${cat.is_disabled ? 'disabled' : ''}`}
                            >
                                <span
                                    className="sp-cat-swatch"
                                    style={{ background: cat.color }}
                                />

                                {isEditing ? (
                                    <div className="sp-cat-edit-row">
                                        <input
                                            type="text"
                                            value={editCatName}
                                            onChange={(e) => setEditCatName(e.target.value)}
                                        />
                                        <select
                                            value={editCatIcon}
                                            onChange={(e) => setEditCatIcon(e.target.value)}
                                        >
                                            {ICON_OPTIONS.map((ic) => (
                                                <option key={ic} value={ic}>
                                                    {ic}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={editCatColor}
                                            onChange={(e) => setEditCatColor(e.target.value)}
                                        >
                                            {COLOR_OPTIONS.map((clr) => (
                                                <option key={clr} value={clr}>
                                                    {clr}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => handleSaveEditCategory(cat)}
                                            aria-label="Save category"
                                        >
                                            <Check size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setEditingCatId(null)}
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
                                                {cat.icon} • {refCount} expense(s)
                                                {cat.is_disabled ? ' • Disabled' : ''}
                                            </small>
                                        </div>

                                        <div className="cal-row-actions">
                                            <button
                                                type="button"
                                                onClick={() => startEditCategory(cat)}
                                                title="Rename / edit icon & color"
                                                aria-label="Edit category"
                                            >
                                                <Pencil size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleToggleDisabled(cat)}
                                                title={cat.is_disabled ? 'Enable' : 'Disable'}
                                                aria-label="Toggle category"
                                            >
                                                <Power size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const fallback =
                                                        categories.find((c) => c.id !== cat.id)
                                                            ?.name ?? 'Other';
                                                    setReassignTarget(fallback);
                                                    setDeletingCat(cat);
                                                }}
                                                title="Delete category"
                                                aria-label="Delete category"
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
            </section>

            {/* RECURRING EXPENSES PANEL */}
            <section className="dash-card">
                <div className="dash-card-head">
                    <span className="dash-icon-title">
                        <Repeat size={16} />
                        <h3>Recurring Expenses</h3>
                    </span>
                    <small>{recurring.filter((r) => r.is_active).length} active</small>
                </div>

                <form onSubmit={handleCreateRecurring} className="sp-rec-form">
                    <div className="sp-form-grid">
                        <label>
                            Title *
                            <input
                                type="text"
                                placeholder="e.g., House Rent, Wi-Fi"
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
                                value={recFrequency}
                                onChange={(e) =>
                                    setRecFrequency(e.target.value as RecurringFrequency)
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
                                onChange={(e) =>
                                    setRecMethod(e.target.value as PaymentMethodId)
                                }
                            >
                                {PAYMENT_METHOD_OPTIONS.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Start / Next Due Date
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

                    <div className="sp-checkboxes">
                        <label className="sp-check">
                            <input
                                type="checkbox"
                                checked={recReminder}
                                onChange={(e) => setRecReminder(e.target.checked)}
                            />
                            <span>Enable reminder before due date</span>
                        </label>
                        <label className="sp-check">
                            <input
                                type="checkbox"
                                checked={recAutoRecord}
                                onChange={(e) => setRecAutoRecord(e.target.checked)}
                            />
                            <span>Allow automatic recording preference</span>
                        </label>
                    </div>

                    {recError && <div className="sp-alert error">{recError}</div>}

                    <button type="submit" className="dash-btn-primary">
                        <Plus size={14} />
                        <span>Add Recurring Schedule</span>
                    </button>
                </form>

                <div className="cal-panel-divider" />

                {recurring.length === 0 ? (
                    <div className="dash-empty-box compact">
                        No recurring expense schedules created yet.
                    </div>
                ) : (
                    <ul className="sp-rec-list">
                        {recurring.map((rec) => (
                            <li key={rec.id} className="sp-rec-item">
                                <div className="sp-rec-info">
                                    <strong>
                                        {rec.title} ({formatCurrency(Number(rec.expected_amount))})
                                    </strong>
                                    <small>
                                        {rec.frequency.toUpperCase()} • Next due:{' '}
                                        {formatShortDate(rec.next_due_date)} •{' '}
                                        {getPaymentMethodLabel(rec.payment_method)}
                                        {!rec.is_active ? ' • Paused' : ''}
                                    </small>
                                </div>
                                <div className="sp-rec-actions">
                                    {rec.is_active && (
                                        <button
                                            type="button"
                                            className="dash-btn-outline sp-xs-btn"
                                            onClick={() => handleRecordNow(rec)}
                                        >
                                            Record Now
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={async () => {
                                            await toggleRecurringActive(
                                                userId,
                                                rec.id,
                                                !rec.is_active
                                            );
                                            onRefresh();
                                        }}
                                    >
                                        {rec.is_active ? 'Pause' : 'Resume'}
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={async () => {
                                            await deleteRecurringExpense(userId, rec.id);
                                            onRefresh('Recurring schedule deleted.');
                                        }}
                                        aria-label="Delete recurring schedule"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {/* SAFE DELETE CATEGORY MODAL */}
            {deletingCat && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Delete Category</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDeletingCat(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <p className="sp-modal-text">
                            If any expenses use <b>{deletingCat.name}</b>, they will be safely
                            reassigned to the selected category below before deletion.
                        </p>
                        <label className="sp-modal-select-label">
                            Reassign existing expenses to:
                            <select
                                value={reassignTarget}
                                onChange={(e) => setReassignTarget(e.target.value)}
                            >
                                {categories
                                    .filter((c) => c.id !== deletingCat.id)
                                    .map((c) => (
                                        <option key={c.id} value={c.name}>
                                            {c.name}
                                        </option>
                                    ))}
                            </select>
                        </label>
                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => setDeletingCat(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={handleConfirmDeleteCategory}
                            >
                                Confirm Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
