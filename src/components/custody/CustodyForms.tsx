import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
    ArrowLeftRight,
    Banknote,
    CheckCircle2,
    FileText,
    Info,
    Landmark,
    Paperclip,
    Plus,
    ShieldAlert,
    Trash2,
} from 'lucide-react';
import {
    createCustodyPerson,
    generateIdempotencyKey,
    receiveCustodyMoney,
    returnCustodyMoney,
    transferCustodyFunds,
    uploadCustodyAttachment,
    type CustodyPersonRow,
} from '../../services/custodyService';
import type { EnrichedCustodyHolding } from '../../utils/custodyAnalytics';
import {
    formatCurrency,
    formatShortDate,
    type AccountKind,
    type AccountRecord,
} from '../../utils/financialCalculations';

interface CustodyReceiveFormProps {
    userId: string;
    people: CustodyPersonRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    preselectedPersonId?: string;
    onSuccess: (message: string) => void;
    onPersonCreated: (person: CustodyPersonRow) => void;
}

export function CustodyReceiveForm({
    userId,
    people,
    accounts,
    tablesMissing,
    preselectedPersonId,
    onSuccess,
    onPersonCreated,
}: CustodyReceiveFormProps) {
    const activePeople = useMemo(
        () => people.filter((p) => !p.is_archived),
        [people]
    );
    const bankAccounts = useMemo(
        () => accounts.filter((a) => a.account_type === 'bank'),
        [accounts]
    );
    const cashAccounts = useMemo(
        () => accounts.filter((a) => a.account_type === 'cash'),
        [accounts]
    );

    const [personId, setPersonId] = useState(preselectedPersonId || '');
    const [amount, setAmount] = useState('');
    const [receivedDate, setReceivedDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [storageLocation, setStorageLocation] = useState<AccountKind>('cash');
    const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id ?? '');
    const [purpose, setPurpose] = useState('');
    const [expectedReturnDate, setExpectedReturnDate] = useState('');
    const [notes, setNotes] = useState('');
    const [receiptFile, setReceiptFile] = useState<File | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    // Inline quick person creator
    const [showNewPerson, setShowNewPerson] = useState(false);
    const [newName, setNewName] = useState('');
    const [newPhone, setNewPhone] = useState('');
    const [creatingPerson, setCreatingPerson] = useState(false);

    const effectivePersonId = useMemo(() => {
        if (personId && activePeople.some((p) => p.id === personId)) return personId;
        if (preselectedPersonId && activePeople.some((p) => p.id === preselectedPersonId)) {
            return preselectedPersonId;
        }
        return activePeople[0]?.id ?? '';
    }, [personId, preselectedPersonId, activePeople]);

    const effectiveBankAccountId = useMemo(() => {
        if (bankAccountId && bankAccounts.some((b) => b.id === bankAccountId)) {
            return bankAccountId;
        }
        return bankAccounts[0]?.id ?? '';
    }, [bankAccountId, bankAccounts]);

    const cashBal = cashAccounts.reduce((s, a) => s + Number(a.balance || 0), 0);
    const bankBal = bankAccounts.reduce((s, a) => s + Number(a.balance || 0), 0);
    const parsedAmt = Number(amount);
    const validAmt = Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 0;

    const handleQuickCreatePerson = async () => {
        if (!newName.trim()) {
            setError('Please enter a full name for the new person.');
            return;
        }
        setCreatingPerson(true);
        setError('');
        const res = await createCustodyPerson(userId, {
            name: newName,
            phone: newPhone,
        });
        setCreatingPerson(false);
        if (res.error || !res.person) {
            setError(res.error || 'Failed to add person.');
            return;
        }
        onPersonCreated(res.person);
        setPersonId(res.person.id);
        setNewName('');
        setNewPhone('');
        setShowNewPerson(false);
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError('');

        if (tablesMissing) {
            setError(
                'Custody database tables are not created yet. Run the Custody migrations in Supabase SQL Editor first.'
            );
            return;
        }
        if (!effectivePersonId) {
            setError('Please select or create a person.');
            return;
        }
        if (validAmt <= 0) {
            setError('Please enter a valid positive amount.');
            return;
        }
        if (!receivedDate) {
            setError('Received date is required.');
            return;
        }
        if (expectedReturnDate && expectedReturnDate < receivedDate) {
            setError('Expected return date cannot be earlier than the received date.');
            return;
        }

        setSubmitting(true);
        let uploadedPath: string | null = null;
        if (receiptFile) {
            const uploadRes = await uploadCustodyAttachment(userId, receiptFile);
            if (uploadRes.error) {
                setSubmitting(false);
                setError(uploadRes.error);
                return;
            }
            uploadedPath = uploadRes.path;
        }

        const res = await receiveCustodyMoney({
            personId: effectivePersonId,
            amount: validAmt,
            receivedDate,
            storageLocation,
            accountId:
                storageLocation === 'bank'
                    ? effectiveBankAccountId || null
                    : cashAccounts[0]?.id || null,
            purpose,
            expectedReturnDate,
            notes,
            receiptPath: uploadedPath,
            idempotencyKey: idemKey,
        });
        setSubmitting(false);

        if (res.error) {
            setError(res.error);
            return;
        }

        const personName =
            activePeople.find((p) => p.id === effectivePersonId)?.name ?? 'person';
        setAmount('');
        setPurpose('');
        setExpectedReturnDate('');
        setNotes('');
        setReceiptFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIdemKey(generateIdempotencyKey());
        onSuccess(
            res.duplicate
                ? 'Duplicate request prevented — custody receipt already recorded.'
                : `Recorded ${formatCurrency(validAmt)} custody receipt from ${personName} in ${
                      storageLocation === 'cash' ? 'Cash' : 'Bank'
                  }.`
        );
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <div>
                    <h3>Receive Money Held for Others</h3>
                    <small>
                        Increases physical Cash/Bank &amp; Custody liability without affecting
                        personal Income or Savings
                    </small>
                </div>
            </div>

            <form className="sp-form" onSubmit={handleSubmit}>
                <div className="cs-person-select-row">
                    <label style={{ flex: 1 }}>
                        Select Person *
                        <select
                            value={effectivePersonId}
                            onChange={(e) => setPersonId(e.target.value)}
                            required
                        >
                            {activePeople.length === 0 && (
                                <option value="">No active people yet — add one</option>
                            )}
                            {activePeople.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                    {p.phone ? ` (${p.phone})` : ''}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button
                        type="button"
                        className="dash-btn-outline cs-inline-add-btn"
                        onClick={() => setShowNewPerson((v) => !v)}
                    >
                        <Plus size={14} />
                        <span>{showNewPerson ? 'Cancel' : 'Quick Add Person'}</span>
                    </button>
                </div>

                {showNewPerson && (
                    <div className="cs-quick-person-box">
                        <div className="sp-form-grid">
                            <label>
                                Full Name *
                                <input
                                    type="text"
                                    placeholder="e.g., Arun Kumar"
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                />
                            </label>
                            <label>
                                Phone (Optional)
                                <input
                                    type="text"
                                    placeholder="e.g., 9876543210"
                                    value={newPhone}
                                    onChange={(e) => setNewPhone(e.target.value)}
                                />
                            </label>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                                type="button"
                                className="dash-btn-primary sp-sm-btn"
                                disabled={creatingPerson}
                                onClick={handleQuickCreatePerson}
                            >
                                {creatingPerson ? 'Adding...' : 'Save Person'}
                            </button>
                        </div>
                    </div>
                )}

                <div className="sp-form-grid">
                    <label>
                        Amount (₹) *
                        <input
                            type="number"
                            min="1"
                            step="0.01"
                            placeholder="5000"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Date Received *
                        <input
                            type="date"
                            value={receivedDate}
                            onChange={(e) => setReceivedDate(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Storage Location *
                        <select
                            value={storageLocation}
                            onChange={(e) =>
                                setStorageLocation(e.target.value as AccountKind)
                            }
                        >
                            <option value="cash">
                                Cash Wallet (Current: {formatCurrency(cashBal)})
                            </option>
                            <option value="bank">
                                Bank Account (Current: {formatCurrency(bankBal)})
                            </option>
                        </select>
                    </label>

                    {storageLocation === 'bank' ? (
                        <label>
                            Destination Account *
                            <select
                                value={effectiveBankAccountId}
                                onChange={(e) => setBankAccountId(e.target.value)}
                            >
                                {bankAccounts.length === 0 ? (
                                    <option value="">
                                        Primary Bank Account (auto-initialized)
                                    </option>
                                ) : (
                                    bankAccounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>
                                            Bank Account — {formatCurrency(Number(acc.balance || 0))}
                                        </option>
                                    ))
                                )}
                            </select>
                        </label>
                    ) : (
                        <label>
                            Expected Return Date (Optional)
                            <input
                                type="date"
                                value={expectedReturnDate}
                                onChange={(e) => setExpectedReturnDate(e.target.value)}
                            />
                        </label>
                    )}

                    <label>
                        Purpose (Optional)
                        <input
                            type="text"
                            placeholder="e.g., Family safe-keeping, Event fund"
                            value={purpose}
                            onChange={(e) => setPurpose(e.target.value)}
                        />
                    </label>

                    {storageLocation === 'bank' && (
                        <label>
                            Expected Return Date (Optional)
                            <input
                                type="date"
                                value={expectedReturnDate}
                                onChange={(e) => setExpectedReturnDate(e.target.value)}
                            />
                        </label>
                    )}
                </div>

                <label>
                    Notes (Optional)
                    <textarea
                        rows={2}
                        placeholder="Additional instructions or details..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                    />
                </label>

                <div className="cs-attachment-field">
                    <span className="cs-attachment-label">
                        Receipt Attachment (Optional — PNG, JPG, WebP, PDF up to 5 MB)
                    </span>
                    <div className="cs-attachment-row">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            className="cs-file-input"
                            onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const file = e.target.files?.[0] ?? null;
                                setReceiptFile(file);
                            }}
                        />
                        <button
                            type="button"
                            className="dash-btn-outline sp-sm-btn"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Paperclip size={13} />
                            <span>{receiptFile ? 'Change File' : 'Attach Receipt'}</span>
                        </button>
                        {receiptFile && (
                            <span className="cs-file-chip">
                                <FileText size={13} />
                                <span>{receiptFile.name}</span>
                                <button
                                    type="button"
                                    className="cs-file-clear"
                                    aria-label="Remove attachment"
                                    onClick={() => {
                                        setReceiptFile(null);
                                        if (fileInputRef.current) fileInputRef.current.value = '';
                                    }}
                                >
                                    <Trash2 size={12} />
                                </button>
                            </span>
                        )}
                    </div>
                </div>

                <div className="cs-impact-box">
                    <div className="cs-impact-head">
                        <Info size={14} />
                        <strong>Accounting Preview</strong>
                    </div>
                    <div className="cs-impact-grid">
                        <span>
                            Physical {storageLocation === 'cash' ? 'Cash' : 'Bank'}:{' '}
                            <strong className="income">+{formatCurrency(validAmt)}</strong>
                        </span>
                        <span>
                            Custody Liability:{' '}
                            <strong className="warn">+{formatCurrency(validAmt)}</strong>
                        </span>
                        <span>
                            Personal Income &amp; Savings: <strong>Unchanged</strong>
                        </span>
                        <span>
                            Personal Available Balance: <strong>Unchanged</strong>
                        </span>
                    </div>
                </div>

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions">
                    <button type="submit" className="dash-btn-primary" disabled={submitting}>
                        <CheckCircle2 size={15} />
                        <span>{submitting ? 'Recording...' : 'Record Custody Receipt'}</span>
                    </button>
                </div>
            </form>
        </div>
    );
}

interface CustodyReturnFormProps {
    people: CustodyPersonRow[];
    openHoldings: EnrichedCustodyHolding[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    preselectedPersonId?: string;
    preselectedHoldingId?: string;
    onSuccess: (message: string) => void;
    onOpenTransfer?: (holdingId?: string) => void;
}

export function CustodyReturnForm({
    people,
    openHoldings,
    accounts,
    tablesMissing,
    preselectedPersonId,
    preselectedHoldingId,
    onSuccess,
    onOpenTransfer,
}: CustodyReturnFormProps) {
    const peopleWithBalance = useMemo(() => {
        const idsWithOpen = new Set(openHoldings.map((h) => h.person_id));
        return people.filter((p) => idsWithOpen.has(p.id));
    }, [people, openHoldings]);

    const bankAccounts = useMemo(
        () => accounts.filter((a) => a.account_type === 'bank'),
        [accounts]
    );
    const cashAccounts = useMemo(
        () => accounts.filter((a) => a.account_type === 'cash'),
        [accounts]
    );

    const [personId, setPersonId] = useState(preselectedPersonId || '');
    const effectivePersonId = useMemo(() => {
        if (personId && peopleWithBalance.some((p) => p.id === personId)) return personId;
        if (preselectedPersonId && peopleWithBalance.some((p) => p.id === preselectedPersonId)) {
            return preselectedPersonId;
        }
        return peopleWithBalance[0]?.id ?? '';
    }, [personId, preselectedPersonId, peopleWithBalance]);

    const personHoldings = useMemo(
        () => openHoldings.filter((h) => h.person_id === effectivePersonId),
        [openHoldings, effectivePersonId]
    );
    const [holdingId, setHoldingId] = useState(preselectedHoldingId || '');
    const effectiveHoldingId = useMemo(() => {
        if (holdingId && personHoldings.some((h) => h.id === holdingId)) return holdingId;
        if (preselectedHoldingId && personHoldings.some((h) => h.id === preselectedHoldingId)) {
            return preselectedHoldingId;
        }
        return personHoldings[0]?.id ?? '';
    }, [holdingId, preselectedHoldingId, personHoldings]);

    const selectedHolding = useMemo(
        () => personHoldings.find((h) => h.id === effectiveHoldingId) ?? null,
        [personHoldings, effectiveHoldingId]
    );

    const [returnAmount, setReturnAmount] = useState('');
    const [returnDate, setReturnDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [locationChoice, setLocationChoice] = useState<AccountKind | null>(null);
    const storageLocation: AccountKind =
        locationChoice ??
        (selectedHolding && Number(selectedHolding.cash_held) <= 0 && Number(selectedHolding.bank_held) > 0
            ? 'bank'
            : 'cash');

    const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id ?? '');
    const effectiveBankAccountId = useMemo(() => {
        if (bankAccountId && bankAccounts.some((b) => b.id === bankAccountId)) {
            return bankAccountId;
        }
        return bankAccounts[0]?.id ?? '';
    }, [bankAccountId, bankAccounts]);

    const [notes, setNotes] = useState('');
    const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const outstanding = selectedHolding ? selectedHolding.outstandingAmount : 0;
    const holdingLocAvailable = selectedHolding
        ? storageLocation === 'cash'
            ? Number(selectedHolding.cash_held || 0)
            : Number(selectedHolding.bank_held || 0)
        : 0;
    const physicalLocBalance = (
        storageLocation === 'cash' ? cashAccounts : bankAccounts
    ).reduce((s, a) => s + Number(a.balance || 0), 0);

    const parsedReturn = Number(returnAmount);
    const validReturn =
        Number.isFinite(parsedReturn) && parsedReturn > 0 ? parsedReturn : 0;
    const remainingAfter = Math.max(0, outstanding - validReturn);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError('');

        if (tablesMissing) {
            setError(
                'Custody database tables are not created yet. Run supabase/migrations/20261219_create_custody_tables.sql first.'
            );
            return;
        }
        if (!selectedHolding) {
            setError('Please select a person and active holding to return.');
            return;
        }
        if (validReturn <= 0) {
            setError('Return amount must be greater than zero.');
            return;
        }
        if (validReturn > outstanding) {
            setError(
                `Return amount cannot exceed outstanding balance (${formatCurrency(outstanding)}).`
            );
            return;
        }
        if (validReturn > holdingLocAvailable) {
            setError(
                `Only ${formatCurrency(holdingLocAvailable)} is held in ${
                    storageLocation === 'cash' ? 'Cash' : 'Bank'
                } on this holding. Switch return method or transfer Cash ↔ Bank first.`
            );
            return;
        }
        if (validReturn > physicalLocBalance) {
            setError(
                `Insufficient physical ${
                    storageLocation === 'cash' ? 'Cash' : 'Bank'
                } account balance (${formatCurrency(physicalLocBalance)} available).`
            );
            return;
        }

        setSubmitting(true);
        const res = await returnCustodyMoney({
            personId: selectedHolding.person_id,
            holdingId: selectedHolding.id,
            amount: validReturn,
            returnDate,
            storageLocation,
            accountId:
                storageLocation === 'bank'
                    ? effectiveBankAccountId || null
                    : cashAccounts[0]?.id || null,
            notes,
            idempotencyKey: idemKey,
        });
        setSubmitting(false);

        if (res.error) {
            setError(res.error);
            return;
        }

        setReturnAmount('');
        setNotes('');
        setIdemKey(generateIdempotencyKey());
        onSuccess(
            res.duplicate
                ? 'Duplicate request prevented — return already recorded.'
                : `Returned ${formatCurrency(validReturn)} to ${selectedHolding.personName}. Remaining: ${formatCurrency(
                      remainingAfter
                  )}.`
        );
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <div>
                    <h3>Return Custody Money</h3>
                    <small>
                        Supports full or partial return — updates Cash/Bank and reduces custody
                        liability without recording an expense
                    </small>
                </div>
            </div>

            {openHoldings.length === 0 ? (
                <div className="dash-empty-box">
                    All custody holdings are currently settled (₹0 outstanding).
                </div>
            ) : (
                <form className="sp-form" onSubmit={handleSubmit}>
                    <div className="sp-form-grid">
                        <label>
                            Select Person *
                            <select
                                value={effectivePersonId}
                                onChange={(e) => {
                                    setPersonId(e.target.value);
                                    setLocationChoice(null);
                                }}
                                required
                            >
                                {peopleWithBalance.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            Select Holding *
                            <select
                                value={selectedHolding?.id || ''}
                                onChange={(e) => {
                                    setHoldingId(e.target.value);
                                    setLocationChoice(null);
                                }}
                                required
                            >
                                {personHoldings.map((h) => (
                                    <option key={h.id} value={h.id}>
                                        {formatShortDate(h.received_date)} •{' '}
                                        {h.purpose || 'Safe-keeping'} — Out:{' '}
                                        {formatCurrency(h.outstandingAmount)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    {selectedHolding && (
                        <div className="cs-holding-strip">
                            <div>
                                <span>Original</span>
                                <strong>{formatCurrency(Number(selectedHolding.original_amount))}</strong>
                            </div>
                            <div>
                                <span>Already Returned</span>
                                <strong className="income">
                                    {formatCurrency(Number(selectedHolding.returned_amount))}
                                </strong>
                            </div>
                            <div>
                                <span>Outstanding</span>
                                <strong className="warn">{formatCurrency(outstanding)}</strong>
                            </div>
                            <div>
                                <span>Cash / Bank Split</span>
                                <strong>
                                    {formatCurrency(Number(selectedHolding.cash_held))} /{' '}
                                    {formatCurrency(Number(selectedHolding.bank_held))}
                                </strong>
                            </div>
                        </div>
                    )}

                    <div className="sp-form-grid">
                        <label>
                            <div className="cs-label-row">
                                <span>Return Amount (₹) *</span>
                                {selectedHolding && (
                                    <span className="cs-quick-fills">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setReturnAmount(
                                                    String(Math.round((outstanding / 2) * 100) / 100)
                                                )
                                            }
                                        >
                                            50%
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setReturnAmount(String(outstanding))}
                                        >
                                            Full ({formatCurrency(outstanding)})
                                        </button>
                                    </span>
                                )}
                            </div>
                            <input
                                type="number"
                                min="1"
                                max={outstanding || undefined}
                                step="0.01"
                                placeholder="2000"
                                value={returnAmount}
                                onChange={(e) => setReturnAmount(e.target.value)}
                                required
                            />
                        </label>

                        <label>
                            Return Date *
                            <input
                                type="date"
                                value={returnDate}
                                onChange={(e) => setReturnDate(e.target.value)}
                                required
                            />
                        </label>

                        <label>
                            Return Method / Location *
                            <select
                                value={storageLocation}
                                onChange={(e) =>
                                    setLocationChoice(e.target.value as AccountKind)
                                }
                            >
                                <option value="cash">
                                    Cash Wallet (Holding Cash:{' '}
                                    {formatCurrency(Number(selectedHolding?.cash_held ?? 0))})
                                </option>
                                <option value="bank">
                                    Bank Account (Holding Bank:{' '}
                                    {formatCurrency(Number(selectedHolding?.bank_held ?? 0))})
                                </option>
                            </select>
                        </label>

                        {storageLocation === 'bank' && (
                            <label>
                                Source Bank Account *
                                <select
                                    value={effectiveBankAccountId}
                                    onChange={(e) => setBankAccountId(e.target.value)}
                                >
                                    {bankAccounts.length === 0 ? (
                                        <option value="">Primary Bank Account</option>
                                    ) : (
                                        bankAccounts.map((acc) => (
                                            <option key={acc.id} value={acc.id}>
                                                Bank Account — {formatCurrency(Number(acc.balance || 0))}
                                            </option>
                                        ))
                                    )}
                                </select>
                            </label>
                        )}
                    </div>

                    {selectedHolding && validReturn > holdingLocAvailable && (
                        <div className="sp-fallback-preview">
                            <ShieldAlert size={14} style={{ flexShrink: 0 }} />
                            <span>
                                This holding has only {formatCurrency(holdingLocAvailable)} in{' '}
                                {storageLocation === 'cash' ? 'Cash' : 'Bank'}. Switch return method
                                or{' '}
                                {onOpenTransfer && (
                                    <button
                                        type="button"
                                        className="cs-inline-link"
                                        onClick={() => onOpenTransfer(selectedHolding.id)}
                                    >
                                        transfer Custody Cash ↔ Bank
                                    </button>
                                )}
                                .
                            </span>
                        </div>
                    )}

                    <label>
                        Notes (Optional)
                        <textarea
                            rows={2}
                            placeholder="e.g., Partial UPI transfer, Final settlement..."
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                        />
                    </label>

                    <div className="cs-impact-box">
                        <div className="cs-impact-head">
                            <Info size={14} />
                            <strong>Return Preview</strong>
                        </div>
                        <div className="cs-impact-grid">
                            <span>
                                Returning Now:{' '}
                                <strong className="expense">−{formatCurrency(validReturn)}</strong>
                            </span>
                            <span>
                                Remaining Balance: <strong>{formatCurrency(remainingAfter)}</strong>
                            </span>
                            <span>
                                Ordinary Expense: <strong>Not Created</strong>
                            </span>
                            <span>
                                Account Deducted:{' '}
                                <strong>{storageLocation === 'cash' ? 'Cash' : 'Bank'}</strong>
                            </span>
                        </div>
                    </div>

                    {error && <div className="sp-alert error">{error}</div>}

                    <div className="sp-form-actions">
                        <button type="submit" className="dash-btn-primary" disabled={submitting}>
                            <CheckCircle2 size={15} />
                            <span>
                                {submitting
                                    ? 'Processing...'
                                    : validReturn > 0 && validReturn >= outstanding
                                      ? 'Complete Full Return'
                                      : 'Record Return'}
                            </span>
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}

interface CustodyTransferCardProps {
    openHoldings: EnrichedCustodyHolding[];
    accounts: AccountRecord[];
    totalCustodyCash: number;
    totalCustodyBank: number;
    tablesMissing: boolean;
    initialHoldingId?: string;
    onSuccess: (message: string) => void;
}

export function CustodyTransferCard({
    openHoldings,
    accounts,
    totalCustodyCash,
    totalCustodyBank,
    tablesMissing,
    initialHoldingId,
    onSuccess,
}: CustodyTransferCardProps) {
    const [direction, setDirection] = useState<'cash_to_bank' | 'bank_to_cash'>('cash_to_bank');
    const [holdingId, setHoldingId] = useState(initialHoldingId || '');
    const [amount, setAmount] = useState('');
    const [transferDate, setTransferDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [notes, setNotes] = useState('');
    const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const effectiveHoldingId =
        holdingId && openHoldings.some((h) => h.id === holdingId) ? holdingId : '';

    const cashAccount = accounts.find((a) => a.account_type === 'cash');
    const bankAccount = accounts.find((a) => a.account_type === 'bank');
    const selectedHolding = openHoldings.find((h) => h.id === effectiveHoldingId) ?? null;

    const maxCustodyMovable = selectedHolding
        ? direction === 'cash_to_bank'
            ? Number(selectedHolding.cash_held || 0)
            : Number(selectedHolding.bank_held || 0)
        : direction === 'cash_to_bank'
          ? totalCustodyCash
          : totalCustodyBank;

    const physicalSourceBal =
        direction === 'cash_to_bank'
            ? Number(cashAccount?.balance || 0)
            : Number(bankAccount?.balance || 0);

    const parsedAmt = Number(amount);
    const validAmt = Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 0;

    const handleSwap = () => {
        setError('');
        setDirection((d) => (d === 'cash_to_bank' ? 'bank_to_cash' : 'cash_to_bank'));
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError('');

        if (tablesMissing) {
            setError(
                'Custody database tables are not created yet. Run supabase/migrations/20261219_create_custody_tables.sql first.'
            );
            return;
        }
        if (validAmt <= 0) {
            setError('Enter a positive transfer amount.');
            return;
        }
        if (validAmt > maxCustodyMovable) {
            setError(
                `Maximum Custody ${
                    direction === 'cash_to_bank' ? 'Cash' : 'Bank'
                } available to transfer is ${formatCurrency(maxCustodyMovable)}.`
            );
            return;
        }
        if (validAmt > physicalSourceBal) {
            setError(
                `Physical ${
                    direction === 'cash_to_bank' ? 'Cash' : 'Bank'
                } account balance (${formatCurrency(physicalSourceBal)}) is insufficient.`
            );
            return;
        }

        setSubmitting(true);
        const res = await transferCustodyFunds({
            direction,
            amount: validAmt,
            transferDate,
            holdingId: effectiveHoldingId || null,
            targetAccountId:
                direction === 'cash_to_bank' ? bankAccount?.id ?? null : cashAccount?.id ?? null,
            notes,
            idempotencyKey: idemKey,
        });
        setSubmitting(false);

        if (res.error) {
            setError(res.error);
            return;
        }

        setAmount('');
        setNotes('');
        setIdemKey(generateIdempotencyKey());
        onSuccess(
            res.duplicate
                ? 'Duplicate request prevented — custody transfer already recorded.'
                : `Moved ${formatCurrency(validAmt)} from Custody ${
                      direction === 'cash_to_bank' ? 'Cash to Bank' : 'Bank to Cash'
                  }.`
        );
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <div>
                    <h3>Transfer Custody Cash ↔ Bank</h3>
                    <small>
                        Reallocate held money between Cash and Bank — Total Custody, Income &amp;
                        Expenses stay unchanged
                    </small>
                </div>
            </div>

            <form className="sp-form" onSubmit={handleSubmit}>
                <div className="cv-direction-strip">
                    <div className="cv-endpoint-box source">
                        <span className="cv-endpoint-tag">FROM CUSTODY</span>
                        <div className="cv-endpoint-title">
                            {direction === 'cash_to_bank' ? (
                                <Banknote size={15} />
                            ) : (
                                <Landmark size={15} />
                            )}
                            <span>{direction === 'cash_to_bank' ? 'Cash Held' : 'Bank Held'}</span>
                        </div>
                        <span className="cv-endpoint-bal">
                            Available: {formatCurrency(maxCustodyMovable)}
                        </span>
                    </div>

                    <button
                        type="button"
                        className="cv-swap-btn"
                        onClick={handleSwap}
                        title="Swap Cash ↔ Bank direction"
                        aria-label="Swap Cash to Bank or Bank to Cash"
                    >
                        <ArrowLeftRight size={17} />
                    </button>

                    <div className="cv-endpoint-box">
                        <span className="cv-endpoint-tag">TO CUSTODY</span>
                        <div className="cv-endpoint-title">
                            {direction === 'cash_to_bank' ? (
                                <Landmark size={15} />
                            ) : (
                                <Banknote size={15} />
                            )}
                            <span>{direction === 'cash_to_bank' ? 'Bank Held' : 'Cash Held'}</span>
                        </div>
                        <span className="cv-endpoint-bal">
                            Total Custody: {formatCurrency(totalCustodyCash + totalCustodyBank)}
                        </span>
                    </div>
                </div>

                <div className="sp-form-grid">
                    <label>
                        Apply To Holding (Optional)
                        <select
                            value={effectiveHoldingId}
                            onChange={(e) => setHoldingId(e.target.value)}
                        >
                            <option value="">
                                Entire Custody Pool (Cash: {formatCurrency(totalCustodyCash)} | Bank:{' '}
                                {formatCurrency(totalCustodyBank)})
                            </option>
                            {openHoldings.map((h) => (
                                <option key={h.id} value={h.id}>
                                    {h.personName} — Cash: {formatCurrency(Number(h.cash_held))} /
                                    Bank: {formatCurrency(Number(h.bank_held))}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        Transfer Amount (₹) *
                        <input
                            type="number"
                            min="1"
                            max={maxCustodyMovable || undefined}
                            step="0.01"
                            placeholder="3000"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Transfer Date *
                        <input
                            type="date"
                            value={transferDate}
                            onChange={(e) => setTransferDate(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Notes (Optional)
                        <input
                            type="text"
                            placeholder="e.g., Deposited held cash into bank"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                        />
                    </label>
                </div>

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions">
                    <button type="submit" className="dash-btn-primary" disabled={submitting}>
                        <ArrowLeftRight size={15} />
                        <span>
                            {submitting
                                ? 'Transferring...'
                                : direction === 'cash_to_bank'
                                  ? 'Transfer Cash → Bank'
                                  : 'Transfer Bank → Cash'}
                        </span>
                    </button>
                </div>
            </form>
        </div>
    );
}
