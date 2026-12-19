import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
    CheckCircle2,
    FileText,
    Info,
    Paperclip,
    Plus,
    Trash2,
} from 'lucide-react';
import {
    borrowCustodyMoney,
    createCustodyPerson,
    generateIdempotencyKey,
    repayCustodyLoan,
    uploadCustodyAttachment,
    type CustodyPersonRow,
} from '../../services/custodyService';
import type { EnrichedCustodyLoan } from '../../utils/custodyAnalytics';
import {
    formatCurrency,
    formatShortDate,
    type AccountKind,
    type AccountRecord,
} from '../../utils/financialCalculations';

interface CustodyBorrowFormProps {
    userId: string;
    people: CustodyPersonRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    preselectedPersonId?: string;
    onSuccess: (message: string) => void;
    onPersonCreated: (person: CustodyPersonRow) => void;
}

export function CustodyBorrowForm({
    userId,
    people,
    accounts,
    tablesMissing,
    preselectedPersonId,
    onSuccess,
    onPersonCreated,
}: CustodyBorrowFormProps) {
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
    const [borrowedDate, setBorrowedDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [storageLocation, setStorageLocation] = useState<AccountKind>('cash');
    const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id ?? '');
    const [interestRate, setInterestRate] = useState('');
    const [explicitInterestDue, setExplicitInterestDue] = useState('');
    const [expectedRepaymentDate, setExpectedRepaymentDate] = useState('');
    const [purpose, setPurpose] = useState('');
    const [notes, setNotes] = useState('');
    const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey());
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    // Inline quick lender creator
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
    const parsedInterestDue = explicitInterestDue.trim() ? Number(explicitInterestDue) : 0;
    const validInterestDue =
        Number.isFinite(parsedInterestDue) && parsedInterestDue >= 0 ? parsedInterestDue : 0;

    const handleQuickCreatePerson = async () => {
        if (!newName.trim()) {
            setError('Please enter a full name for the lender.');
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
            setError(res.error || 'Failed to add lender.');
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
                'Custody borrowing tables are not created yet. Run the Custody migrations in Supabase SQL Editor first.'
            );
            return;
        }
        if (!effectivePersonId) {
            setError('Please select or add a lender.');
            return;
        }
        if (validAmt <= 0) {
            setError('Borrowed amount must be greater than zero.');
            return;
        }
        if (!borrowedDate) {
            setError('Borrowing date is required.');
            return;
        }
        const parsedRate = interestRate.trim() ? Number(interestRate) : null;
        if (parsedRate !== null && (!Number.isFinite(parsedRate) || parsedRate < 0)) {
            setError('Interest rate cannot be negative.');
            return;
        }
        if (explicitInterestDue.trim() && (!Number.isFinite(parsedInterestDue) || parsedInterestDue < 0)) {
            setError('Explicit payable interest cannot be negative.');
            return;
        }
        if (expectedRepaymentDate && expectedRepaymentDate < borrowedDate) {
            setError('Expected repayment date cannot be earlier than the borrowing date.');
            return;
        }

        setSubmitting(true);
        let uploadedPath: string | null = null;
        if (attachmentFile) {
            const uploadRes = await uploadCustodyAttachment(userId, attachmentFile);
            if (uploadRes.error) {
                setSubmitting(false);
                setError(uploadRes.error);
                return;
            }
            uploadedPath = uploadRes.path;
        }

        const res = await borrowCustodyMoney({
            personId: effectivePersonId,
            amount: validAmt,
            borrowedDate,
            storageLocation,
            accountId:
                storageLocation === 'bank'
                    ? effectiveBankAccountId || null
                    : cashAccounts[0]?.id || null,
            interestRate: parsedRate,
            explicitInterestDue: validInterestDue,
            expectedRepaymentDate,
            purpose,
            notes,
            attachmentPath: uploadedPath,
            idempotencyKey: idemKey,
        });
        setSubmitting(false);

        if (res.error) {
            setError(res.error);
            return;
        }

        const personName =
            activePeople.find((p) => p.id === effectivePersonId)?.name ?? 'lender';
        setAmount('');
        setInterestRate('');
        setExplicitInterestDue('');
        setExpectedRepaymentDate('');
        setPurpose('');
        setNotes('');
        setAttachmentFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIdemKey(generateIdempotencyKey());
        onSuccess(
            res.duplicate
                ? 'Duplicate request prevented — loan already recorded.'
                : `Recorded ${formatCurrency(validAmt)} borrowed from ${personName} into ${
                      storageLocation === 'cash' ? 'Cash' : 'Bank'
                  }. Available balance increased; Earned Income unchanged.`
        );
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <div>
                    <h3>Record Money Borrowed</h3>
                    <small>
                        Adds funds to Cash or Bank &amp; creates a loan liability — never classified
                        as earned income
                    </small>
                </div>
            </div>

            <form className="sp-form" onSubmit={handleSubmit}>
                <div className="cs-person-select-row">
                    <label style={{ flex: 1 }}>
                        Select Lender / Person *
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
                        <span>{showNewPerson ? 'Cancel' : 'Quick Add Lender'}</span>
                    </button>
                </div>

                {showNewPerson && (
                    <div className="cs-quick-person-box">
                        <div className="sp-form-grid">
                            <label>
                                Lender Full Name *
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
                        Borrowed Amount (₹) *
                        <input
                            type="number"
                            min="1"
                            step="0.01"
                            placeholder="20000"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Borrowing Date *
                        <input
                            type="date"
                            value={borrowedDate}
                            onChange={(e) => setBorrowedDate(e.target.value)}
                            required
                        />
                    </label>

                    <label>
                        Received Into *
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
                            Destination Bank Account *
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
                            Expected Repayment Date (Optional)
                            <input
                                type="date"
                                value={expectedRepaymentDate}
                                onChange={(e) => setExpectedRepaymentDate(e.target.value)}
                            />
                        </label>
                    )}

                    <label>
                        Interest Rate % p.a. (Optional)
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0"
                            value={interestRate}
                            onChange={(e) => setInterestRate(e.target.value)}
                        />
                    </label>

                    <label>
                        Agreed Payable Interest ₹ (Optional)
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0"
                            value={explicitInterestDue}
                            onChange={(e) => setExplicitInterestDue(e.target.value)}
                        />
                    </label>

                    {storageLocation === 'bank' && (
                        <label>
                            Expected Repayment Date (Optional)
                            <input
                                type="date"
                                value={expectedRepaymentDate}
                                onChange={(e) => setExpectedRepaymentDate(e.target.value)}
                            />
                        </label>
                    )}

                    <label>
                        Purpose (Optional)
                        <input
                            type="text"
                            placeholder="e.g., Medical bill, Business stock, Emergency"
                            value={purpose}
                            onChange={(e) => setPurpose(e.target.value)}
                        />
                    </label>
                </div>

                <label>
                    Notes (Optional)
                    <textarea
                        rows={2}
                        placeholder="Repayment agreement or reference..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                    />
                </label>

                <div className="cs-attachment-field">
                    <span className="cs-attachment-label">
                        Loan Note / Agreement Attachment (Optional — PNG, JPG, WebP, PDF up to 5 MB)
                    </span>
                    <div className="cs-attachment-row">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            className="cs-file-input"
                            onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const file = e.target.files?.[0] ?? null;
                                setAttachmentFile(file);
                            }}
                        />
                        <button
                            type="button"
                            className="dash-btn-outline sp-sm-btn"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Paperclip size={13} />
                            <span>{attachmentFile ? 'Change File' : 'Attach Agreement'}</span>
                        </button>
                        {attachmentFile && (
                            <span className="cs-file-chip">
                                <FileText size={13} />
                                <span>{attachmentFile.name}</span>
                                <button
                                    type="button"
                                    className="cs-file-clear"
                                    aria-label="Remove attachment"
                                    onClick={() => {
                                        setAttachmentFile(null);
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
                            Spendable {storageLocation === 'cash' ? 'Cash' : 'Bank'}:{' '}
                            <strong className="income">+{formatCurrency(validAmt)}</strong>
                        </span>
                        <span>
                            Loan Liability:{' '}
                            <strong className="warn">
                                +{formatCurrency(validAmt)}
                                {validInterestDue > 0
                                    ? ` (+ ${formatCurrency(validInterestDue)} explicit interest)`
                                    : ''}
                            </strong>
                        </span>
                        <span>
                            Earned Income: <strong>Unchanged</strong>
                        </span>
                        <span>
                            Net Personal Money: <strong>Unchanged (Asset + Debt)</strong>
                        </span>
                    </div>
                </div>

                {error && <div className="sp-alert error">{error}</div>}

                <div className="sp-form-actions">
                    <button type="submit" className="dash-btn-primary" disabled={submitting}>
                        <CheckCircle2 size={15} />
                        <span>{submitting ? 'Recording...' : 'Record Money Borrowed'}</span>
                    </button>
                </div>
            </form>
        </div>
    );
}

interface CustodyRepaymentFormProps {
    people: CustodyPersonRow[];
    openLoans: EnrichedCustodyLoan[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    preselectedPersonId?: string;
    preselectedLoanId?: string;
    onSuccess: (message: string) => void;
}

export function CustodyRepaymentForm({
    people,
    openLoans,
    accounts,
    tablesMissing,
    preselectedPersonId,
    preselectedLoanId,
    onSuccess,
}: CustodyRepaymentFormProps) {
    const lendersWithDebt = useMemo(() => {
        const ids = new Set(openLoans.map((l) => l.person_id));
        return people.filter((p) => ids.has(p.id));
    }, [people, openLoans]);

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
        if (personId && lendersWithDebt.some((p) => p.id === personId)) return personId;
        if (preselectedPersonId && lendersWithDebt.some((p) => p.id === preselectedPersonId)) {
            return preselectedPersonId;
        }
        return lendersWithDebt[0]?.id ?? '';
    }, [personId, preselectedPersonId, lendersWithDebt]);

    const personLoans = useMemo(
        () => openLoans.filter((l) => l.person_id === effectivePersonId),
        [openLoans, effectivePersonId]
    );
    const [loanId, setLoanId] = useState(preselectedLoanId || '');
    const effectiveLoanId = useMemo(() => {
        if (loanId && personLoans.some((l) => l.id === loanId)) return loanId;
        if (preselectedLoanId && personLoans.some((l) => l.id === preselectedLoanId)) {
            return preselectedLoanId;
        }
        return personLoans[0]?.id ?? '';
    }, [loanId, preselectedLoanId, personLoans]);

    const selectedLoan = useMemo(
        () => personLoans.find((l) => l.id === effectiveLoanId) ?? null,
        [personLoans, effectiveLoanId]
    );

    const [principalAmount, setPrincipalAmount] = useState('');
    const [interestAmount, setInterestAmount] = useState('');
    const [confirmExtraInterest, setConfirmExtraInterest] = useState(false);
    const [repaymentDate, setRepaymentDate] = useState(() =>
        new Date().toISOString().slice(0, 10)
    );
    const [methodChoice, setMethodChoice] = useState<AccountKind | null>(null);
    const paymentMethod: AccountKind =
        methodChoice ?? (selectedLoan ? selectedLoan.storage_location : 'cash');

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

    const outstandingPrincipal = selectedLoan ? selectedLoan.outstandingPrincipal : 0;
    const recordedInterestRemaining = selectedLoan ? selectedLoan.remainingExplicitInterest : 0;

    const physicalLocBalance = (
        paymentMethod === 'cash' ? cashAccounts : bankAccounts
    ).reduce((s, a) => s + Number(a.balance || 0), 0);

    const parsedPrincipal = principalAmount.trim() ? Number(principalAmount) : 0;
    const validPrincipal =
        Number.isFinite(parsedPrincipal) && parsedPrincipal > 0 ? parsedPrincipal : 0;
    const parsedInterest = interestAmount.trim() ? Number(interestAmount) : 0;
    const validInterest =
        Number.isFinite(parsedInterest) && parsedInterest > 0 ? parsedInterest : 0;
    const extraExplicitInterestNeeded = Math.max(
        0,
        validInterest - recordedInterestRemaining
    );
    const totalOutflow = validPrincipal + validInterest;
    const remainingAfter = Math.max(0, outstandingPrincipal - validPrincipal);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError('');

        if (tablesMissing) {
            setError(
                'Custody borrowing tables are not created yet. Run the Custody migrations in Supabase SQL Editor first.'
            );
            return;
        }
        if (!selectedLoan) {
            setError('Please select a lender and active loan to repay.');
            return;
        }
        if (totalOutflow <= 0) {
            setError('Enter a principal repayment amount and/or interest payment.');
            return;
        }
        if (validPrincipal > outstandingPrincipal) {
            setError(
                `Principal repayment cannot exceed outstanding loan (${formatCurrency(
                    outstandingPrincipal
                )}).`
            );
            return;
        }
        if (extraExplicitInterestNeeded > 0 && !confirmExtraInterest) {
            setError(
                `Entered interest exceeds explicitly recorded payable interest (${formatCurrency(
                    recordedInterestRemaining
                )}). Tick the confirmation box to explicitly record the extra ${formatCurrency(
                    extraExplicitInterestNeeded
                )} payable interest.`
            );
            return;
        }
        if (totalOutflow > physicalLocBalance) {
            setError(
                `Insufficient physical ${
                    paymentMethod === 'cash' ? 'Cash' : 'Bank'
                } balance (${formatCurrency(physicalLocBalance)} available).`
            );
            return;
        }

        setSubmitting(true);
        const res = await repayCustodyLoan({
            personId: selectedLoan.person_id,
            loanId: selectedLoan.id,
            principalPaid: validPrincipal,
            interestPaid: validInterest,
            addExplicitInterest: confirmExtraInterest ? extraExplicitInterestNeeded : 0,
            repaymentDate,
            paymentMethod,
            accountId:
                paymentMethod === 'bank'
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

        setPrincipalAmount('');
        setInterestAmount('');
        setConfirmExtraInterest(false);
        setNotes('');
        setIdemKey(generateIdempotencyKey());
        onSuccess(
            res.duplicate
                ? 'Duplicate request prevented — loan repayment already recorded.'
                : `Repaid ${formatCurrency(validPrincipal)} principal${
                      validInterest > 0 ? ` + ${formatCurrency(validInterest)} interest` : ''
                  } to ${selectedLoan.personName}. Remaining loan: ${formatCurrency(
                      remainingAfter
                  )}.`
        );
    };

    return (
        <div className="dash-card sp-form-card">
            <div className="dash-card-head">
                <div>
                    <h3>Loan Repayment</h3>
                    <small>
                        Principal repayments reduce debt without creating an ordinary expense;
                        optional interest is tracked separately as an Interest Payment expense
                    </small>
                </div>
            </div>

            {openLoans.length === 0 ? (
                <div className="dash-empty-box">
                    No active borrowed loans (₹0 loan debt outstanding).
                </div>
            ) : (
                <form className="sp-form" onSubmit={handleSubmit}>
                    <div className="sp-form-grid">
                        <label>
                            Select Lender *
                            <select
                                value={effectivePersonId}
                                onChange={(e) => {
                                    setPersonId(e.target.value);
                                    setMethodChoice(null);
                                }}
                                required
                            >
                                {lendersWithDebt.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label>
                            Select Active Loan *
                            <select
                                value={selectedLoan?.id || ''}
                                onChange={(e) => {
                                    setLoanId(e.target.value);
                                    setMethodChoice(null);
                                }}
                                required
                            >
                                {personLoans.map((l) => (
                                    <option key={l.id} value={l.id}>
                                        {formatShortDate(l.borrowed_date)} •{' '}
                                        {l.purpose || 'Borrowed loan'} — Out:{' '}
                                        {formatCurrency(l.outstandingPrincipal)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    {selectedLoan && (
                        <div className="cs-holding-strip cs-loan-strip">
                            <div>
                                <span>Borrowed Principal</span>
                                <strong>{formatCurrency(Number(selectedLoan.principal_amount))}</strong>
                            </div>
                            <div>
                                <span>Spent (Spendly)</span>
                                <strong>{formatCurrency(Number(selectedLoan.amount_spent))}</strong>
                            </div>
                            <div>
                                <span>Principal Repaid</span>
                                <strong className="income">
                                    {formatCurrency(Number(selectedLoan.repaid_amount))}
                                </strong>
                            </div>
                            <div>
                                <span>Principal Outstanding</span>
                                <strong className="expense">
                                    {formatCurrency(outstandingPrincipal)}
                                </strong>
                            </div>
                            <div>
                                <span>Payable Interest Due</span>
                                <strong className="warn">
                                    {formatCurrency(recordedInterestRemaining)}
                                </strong>
                            </div>
                        </div>
                    )}

                    <div className="sp-form-grid">
                        <label>
                            Principal Repayment (₹) *
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                max={outstandingPrincipal > 0 ? outstandingPrincipal : undefined}
                                placeholder={`Max ${outstandingPrincipal.toFixed(0)}`}
                                value={principalAmount}
                                onChange={(e) => setPrincipalAmount(e.target.value)}
                            />
                        </label>

                        <label>
                            Interest Payment (Optional, ₹)
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={interestAmount}
                                onChange={(e) => setInterestAmount(e.target.value)}
                            />
                        </label>

                        <label>
                            Repayment Date *
                            <input
                                type="date"
                                value={repaymentDate}
                                onChange={(e) => setRepaymentDate(e.target.value)}
                                required
                            />
                        </label>

                        <label>
                            Payment Method *
                            <select
                                value={paymentMethod}
                                onChange={(e) =>
                                    setMethodChoice(e.target.value as AccountKind)
                                }
                            >
                                <option value="cash">
                                    Cash Wallet (Avail:{' '}
                                    {formatCurrency(
                                        cashAccounts.reduce(
                                            (s, a) => s + Number(a.balance || 0),
                                            0
                                        )
                                    )}
                                    )
                                </option>
                                <option value="bank">
                                    Bank Account (Avail:{' '}
                                    {formatCurrency(
                                        bankAccounts.reduce(
                                            (s, a) => s + Number(a.balance || 0),
                                            0
                                        )
                                    )}
                                    )
                                </option>
                            </select>
                        </label>

                        {paymentMethod === 'bank' && (
                            <label>
                                Source Bank Account *
                                <select
                                    value={effectiveBankAccountId}
                                    onChange={(e) => setBankAccountId(e.target.value)}
                                >
                                    {bankAccounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>
                                            Bank Account —{' '}
                                            {formatCurrency(Number(acc.balance || 0))}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                    </div>

                    {outstandingPrincipal > 0 && (
                        <div className="cv-pct-row">
                            <button
                                type="button"
                                className="cv-pct-btn"
                                onClick={() =>
                                    setPrincipalAmount(String(outstandingPrincipal))
                                }
                            >
                                Full Principal ({formatCurrency(outstandingPrincipal)})
                            </button>
                            <button
                                type="button"
                                className="cv-pct-btn"
                                onClick={() =>
                                    setPrincipalAmount(
                                        String(Math.round(outstandingPrincipal * 0.5))
                                    )
                                }
                            >
                                Half (50%)
                            </button>
                            <button
                                type="button"
                                className="cv-pct-btn"
                                onClick={() =>
                                    setPrincipalAmount(
                                        String(Math.round(outstandingPrincipal * 0.25))
                                    )
                                }
                            >
                                Quarter (25%)
                            </button>
                        </div>
                    )}

                    {extraExplicitInterestNeeded > 0 && (
                        <label className="cs-confirm-check">
                            <input
                                type="checkbox"
                                checked={confirmExtraInterest}
                                onChange={(e) => setConfirmExtraInterest(e.target.checked)}
                            />
                            <span>
                                Explicitly record{' '}
                                <strong>{formatCurrency(extraExplicitInterestNeeded)}</strong> as
                                payable interest on this loan and log it as a separate{' '}
                                <strong>Interest Payment</strong> expense.
                            </span>
                        </label>
                    )}

                    <label>
                        Notes (Optional)
                        <textarea
                            rows={2}
                            placeholder="Repayment reference or receipt note..."
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                        />
                    </label>

                    <div className="cs-impact-box">
                        <div className="cs-impact-head">
                            <Info size={14} />
                            <strong>Repayment Preview</strong>
                        </div>
                        <div className="cs-impact-grid">
                            <span>
                                Physical {paymentMethod === 'cash' ? 'Cash' : 'Bank'}:{' '}
                                <strong className="expense">
                                    -{formatCurrency(totalOutflow)}
                                </strong>
                            </span>
                            <span>
                                Remaining Loan Principal:{' '}
                                <strong className={remainingAfter === 0 ? 'income' : 'warn'}>
                                    {formatCurrency(remainingAfter)}
                                </strong>
                            </span>
                            <span>
                                Ordinary Expense (Principal): <strong>None (Debt Repayment)</strong>
                            </span>
                            <span>
                                Separate Interest Expense:{' '}
                                <strong className={validInterest > 0 ? 'expense' : ''}>
                                    {validInterest > 0
                                        ? `${formatCurrency(validInterest)} (Interest Payment)`
                                        : '₹0'}
                                </strong>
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
                                    : totalOutflow > 0 && validPrincipal >= outstandingPrincipal
                                      ? 'Record Full Repayment'
                                      : 'Record Loan Repayment'}
                            </span>
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}
