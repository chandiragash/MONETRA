import { useState, type FormEvent } from 'react';
import { Eye, Pencil, Plus, Search, UserPlus, X } from 'lucide-react';
import {
    createLendingPerson,
    deriveLendingStatus,
    getStatusLabel,
    updateLendingPerson,
    type LendingPersonRow,
    type LendingRecordRow,
} from '../../services/lendlyService';
import { formatCurrency, formatShortDate } from '../../utils/financialCalculations';
import type { PersonStanding } from '../../utils/lendlyAnalytics';

interface LendlyPeopleProps {
    userId: string;
    people: LendingPersonRow[];
    records: LendingRecordRow[];
    standings: PersonStanding[];
    tablesMissing: boolean;
    onRefresh: (msg?: string) => void;
    onFilterByPerson: (name: string) => void;
}

export default function LendlyPeople({
    userId,
    people,
    records,
    standings,
    tablesMissing,
    onRefresh,
    onFilterByPerson,
}: LendlyPeopleProps) {
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editingPerson, setEditingPerson] = useState<LendingPersonRow | null>(null);
    const [viewingPerson, setViewingPerson] = useState<PersonStanding | null>(null);

    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const [notes, setNotes] = useState('');
    const [formError, setFormError] = useState('');
    const [saving, setSaving] = useState(false);

    const openAdd = () => {
        setEditingPerson(null);
        setName('');
        setPhone('');
        setEmail('');
        setNotes('');
        setFormError('');
        setModalOpen(true);
    };

    const openEdit = (standing: PersonStanding) => {
        const found = people.find(
            (p) => p.id === standing.personId || p.name.toLowerCase() === standing.name.toLowerCase()
        );
        if (!found) return;
        setEditingPerson(found);
        setName(found.name);
        setPhone(found.phone ?? '');
        setEmail(found.email ?? '');
        setNotes(found.notes ?? '');
        setFormError('');
        setModalOpen(true);
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        setFormError('');

        if (tablesMissing) {
            setFormError('Run the Lendly database migration first.');
            return;
        }
        if (!name.trim()) {
            setFormError('Person name is required.');
            return;
        }

        setSaving(true);
        if (editingPerson) {
            const { error } = await updateLendingPerson(
                userId,
                editingPerson.id,
                editingPerson.name,
                { name, phone, email, notes }
            );
            setSaving(false);
            if (error) {
                setFormError(error);
                return;
            }
            setModalOpen(false);
            onRefresh(`Updated borrower "${name.trim()}".`);
        } else {
            const { error } = await createLendingPerson(userId, {
                name,
                phone,
                email,
                notes,
            });
            setSaving(false);
            if (error) {
                setFormError(error);
                return;
            }
            setModalOpen(false);
            onRefresh(`Added borrower "${name.trim()}".`);
        }
    };

    const filteredStandings = standings.filter((s) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
            s.name.toLowerCase().includes(q) ||
            (s.phone || '').toLowerCase().includes(q) ||
            (s.email || '').toLowerCase().includes(q)
        );
    });

    const viewingRecords = viewingPerson
        ? records.filter(
              (r) => r.borrower_name.trim().toLowerCase() === viewingPerson.name.trim().toLowerCase()
          )
        : [];

    return (
        <section className="dash-card">
            <div className="dash-card-head">
                <div>
                    <h3>People Management ({filteredStandings.length})</h3>
                    <small>Person-wise lending balances &amp; history</small>
                </div>
                <button type="button" className="dash-btn-primary" onClick={openAdd}>
                    <UserPlus size={15} />
                    <span>Add Person</span>
                </button>
            </div>

            <div className="cal-filter-bar" style={{ marginBottom: '14px' }}>
                <div className="cal-search-box">
                    <Search size={14} />
                    <input
                        type="text"
                        placeholder="Search borrowers by name, phone, or email..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
            </div>

            {filteredStandings.length === 0 ? (
                <div className="dash-empty-box">
                    No borrowers added yet. Click &quot;Add Person&quot; or create a lending record.
                </div>
            ) : (
                <div className="dash-table-wrap">
                    <table className="dash-table">
                        <thead>
                            <tr>
                                <th>Person</th>
                                <th>Contact</th>
                                <th>Records</th>
                                <th className="align-right">Total Lent</th>
                                <th className="align-right">Returned</th>
                                <th className="align-right">Outstanding</th>
                                <th className="align-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredStandings.map((st) => (
                                <tr key={st.name}>
                                    <td className="tx-name">
                                        {st.name}
                                        {st.overdueCount > 0 && (
                                            <span className="ln-overdue-dot" title="Has overdue lending" />
                                        )}
                                    </td>
                                    <td>{st.phone || st.email || '—'}</td>
                                    <td>{st.recordCount}</td>
                                    <td className="align-right tx-amt">
                                        {formatCurrency(st.totalGiven)}
                                    </td>
                                    <td className="align-right tx-amt income">
                                        {formatCurrency(st.totalReturned)}
                                    </td>
                                    <td className="align-right tx-amt warn">
                                        {formatCurrency(st.outstanding)}
                                    </td>
                                    <td className="align-right">
                                        <div className="cal-row-actions">
                                            <button
                                                type="button"
                                                onClick={() => setViewingPerson(st)}
                                                title="View person details"
                                            >
                                                <Eye size={13} />
                                            </button>
                                            {st.personId && (
                                                <button
                                                    type="button"
                                                    onClick={() => openEdit(st)}
                                                    title="Edit person"
                                                >
                                                    <Pencil size={13} />
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => onFilterByPerson(st.name)}
                                                title="View in Lending History"
                                            >
                                                <Plus size={13} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* ADD / EDIT PERSON MODAL */}
            {modalOpen && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>{editingPerson ? 'Edit Person' : 'Add Borrower'}</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setModalOpen(false)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="cal-form">
                            <label>
                                Full Name *
                                <input
                                    type="text"
                                    placeholder="e.g., Arun Kumar"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    required
                                />
                            </label>
                            <div className="cal-form-row">
                                <label>
                                    Phone (Optional)
                                    <input
                                        type="tel"
                                        placeholder="e.g., 9876543210"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                    />
                                </label>
                                <label>
                                    Email (Optional)
                                    <input
                                        type="email"
                                        placeholder="name@example.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                    />
                                </label>
                            </div>
                            <label>
                                Notes (Optional)
                                <textarea
                                    rows={2}
                                    placeholder="Relationship or notes..."
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                />
                            </label>

                            {formError && <div className="cal-form-error">{formError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setModalOpen(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={saving}
                                >
                                    {saving ? 'Saving...' : editingPerson ? 'Update' : 'Add Person'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* PERSON DETAILS MODAL */}
            {viewingPerson && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal ln-detail-modal">
                        <div className="dash-card-head">
                            <h3>{viewingPerson.name} — Lending History</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setViewingPerson(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="ln-person-kpis">
                            <div>
                                <span>Total Given</span>
                                <strong>{formatCurrency(viewingPerson.totalGiven)}</strong>
                            </div>
                            <div>
                                <span>Returned</span>
                                <strong className="income">
                                    {formatCurrency(viewingPerson.totalReturned)}
                                </strong>
                            </div>
                            <div>
                                <span>Outstanding</span>
                                <strong className="warn">
                                    {formatCurrency(viewingPerson.outstanding)}
                                </strong>
                            </div>
                        </div>

                        {viewingRecords.length === 0 ? (
                            <div className="dash-empty-box compact">
                                No lending records for this person yet.
                            </div>
                        ) : (
                            <ul className="cal-event-list">
                                {viewingRecords.map((rec) => {
                                    const st = deriveLendingStatus(rec);
                                    const out = Math.max(
                                        0,
                                        Number(rec.amount_lent) - Number(rec.amount_repaid)
                                    );
                                    return (
                                        <li key={rec.id} className="cal-event-row">
                                            <div className="cal-event-info">
                                                <strong>
                                                    {formatCurrency(Number(rec.amount_lent))} on{' '}
                                                    {formatShortDate(rec.lending_date)}
                                                </strong>
                                                <small>
                                                    Returned: {formatCurrency(Number(rec.amount_repaid))}{' '}
                                                    • Outstanding: {formatCurrency(out)} •{' '}
                                                    {getStatusLabel(st)}
                                                </small>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
