import { supabase } from './supabase';
import type { AccountKind, AccountRecord } from '../utils/financialCalculations';

export type CustodyHoldingStatus =
    | 'active'
    | 'partially_returned'
    | 'fully_returned'
    | 'overdue'
    | 'reversed';

export type CustodyLoanStatus =
    | 'active'
    | 'partially_repaid'
    | 'fully_repaid'
    | 'overdue'
    | 'reversed';

export type CustodyTxType =
    | 'money_received'
    | 'money_returned'
    | 'money_borrowed'
    | 'borrowed_spending'
    | 'loan_repayment'
    | 'interest_payment'
    | 'cash_to_bank'
    | 'bank_to_cash'
    | 'adjustment'
    | 'reversal';

export type CustodyStorageLocation =
    | 'cash'
    | 'bank'
    | 'cash_to_bank'
    | 'bank_to_cash';

export interface CustodyPersonRow {
    id: string;
    user_id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    notes: string | null;
    is_archived: boolean;
    created_at: string;
    updated_at: string;
}

export interface CustodyHoldingRow {
    id: string;
    user_id: string;
    person_id: string;
    original_amount: number;
    returned_amount: number;
    cash_held: number;
    bank_held: number;
    received_date: string;
    expected_return_date: string | null;
    purpose: string | null;
    status: CustodyHoldingStatus;
    destination_account_id: string | null;
    notes: string | null;
    receipt_path?: string | null;
    idempotency_key: string | null;
    created_at: string;
    updated_at: string;
}

export interface CustodyLoanRow {
    id: string;
    user_id: string;
    person_id: string;
    principal_amount: number;
    repaid_amount: number;
    amount_spent: number;
    interest_rate: number | null;
    explicit_interest_due: number;
    interest_paid: number;
    borrowed_date: string;
    expected_repayment_date: string | null;
    storage_location: AccountKind;
    account_id: string | null;
    purpose: string | null;
    notes: string | null;
    attachment_path: string | null;
    status: CustodyLoanStatus;
    idempotency_key: string | null;
    created_at: string;
    updated_at: string;
}

export interface CustodyRepaymentRow {
    id: string;
    user_id: string;
    loan_id: string;
    person_id: string;
    principal_paid: number;
    interest_paid: number;
    repayment_date: string;
    payment_method: AccountKind;
    account_id: string | null;
    linked_interest_tx_id: string | null;
    notes: string | null;
    is_reversed: boolean;
    idempotency_key: string;
    created_at: string;
}

export interface CustodyBorrowedExpenseRow {
    id: string;
    user_id: string;
    title: string;
    category: string;
    amount: number;
    payment_method: string;
    account_type: AccountKind | null;
    transaction_date: string;
    description: string | null;
    custody_loan_id: string | null;
    funding_source: 'borrowed' | string;
}

export interface CustodyTransactionRow {
    id: string;
    user_id: string;
    person_id: string | null;
    holding_id: string | null;
    loan_id?: string | null;
    repayment_id?: string | null;
    transaction_type: CustodyTxType;
    amount: number;
    storage_location: CustodyStorageLocation;
    account_id: string | null;
    destination_account_id: string | null;
    transaction_date: string;
    notes: string | null;
    allocation_details?: { holding_id: string; person_id: string; amount: number }[] | null;
    reversed_transaction_id: string | null;
    is_reversed: boolean;
    idempotency_key: string;
    created_at: string;
}

export interface CustodyAuditLogRow {
    id: string;
    user_id: string;
    action: 'edit' | 'delete' | 'reverse' | 'repair';
    entity_type: string;
    transaction_id: string;
    before_data: Record<string, unknown> | null;
    after_data: Record<string, unknown> | null;
    reason: string | null;
    created_at: string;
}

export interface CustodyPersonInput {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
}

export interface ReceiveCustodyMoneyInput {
    personId: string;
    amount: number;
    receivedDate: string;
    storageLocation: AccountKind;
    accountId?: string | null;
    purpose?: string;
    expectedReturnDate?: string;
    notes?: string;
    receiptPath?: string | null;
    idempotencyKey: string;
}

export interface ReturnCustodyMoneyInput {
    personId: string;
    holdingId: string;
    amount: number;
    returnDate: string;
    storageLocation: AccountKind;
    accountId?: string | null;
    notes?: string;
    idempotencyKey: string;
}

export interface BorrowCustodyMoneyInput {
    personId: string;
    amount: number;
    borrowedDate: string;
    storageLocation: AccountKind;
    accountId?: string | null;
    interestRate?: number | null;
    explicitInterestDue?: number;
    expectedRepaymentDate?: string;
    purpose?: string;
    notes?: string;
    attachmentPath?: string | null;
    idempotencyKey: string;
}

export interface RepayCustodyLoanInput {
    personId: string;
    loanId: string;
    principalPaid: number;
    interestPaid?: number;
    addExplicitInterest?: number;
    repaymentDate: string;
    paymentMethod: AccountKind;
    accountId?: string | null;
    notes?: string;
    idempotencyKey: string;
}

export interface TransferCustodyFundsInput {
    direction: 'cash_to_bank' | 'bank_to_cash';
    amount: number;
    transferDate: string;
    holdingId?: string | null;
    targetAccountId?: string | null;
    notes?: string;
    idempotencyKey: string;
}

export interface EditCustodyTransactionInput {
    transactionId: string;
    sourceKind: 'custody_tx' | 'spendly_borrowed';
    personId?: string | null;
    amount?: number;
    interestPaid?: number;
    date?: string;
    storageLocation?: AccountKind | null;
    accountId?: string | null;
    purpose?: string | null;
    notes?: string | null;
    title?: string | null;
    category?: string | null;
}

const ATTACHMENT_BUCKET = 'custody-attachments';
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_BYTES = 5 * 1024 * 1024;

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === '42883' ||
        error.code === 'PGRST205' ||
        error.code === 'PGRST202' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table') ||
        msg.includes('could not find the function') ||
        msg.includes('schema cache')
    );
}

export function generateIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function deriveCustodyHoldingStatus(h: CustodyHoldingRow): CustodyHoldingStatus {
    if (h.status === 'reversed') return 'reversed';
    const orig = Number(h.original_amount || 0);
    const ret = Number(h.returned_amount || 0);
    const outstanding = Math.max(0, orig - ret);
    if (outstanding <= 0) return 'fully_returned';

    const todayIso = new Date().toISOString().slice(0, 10);
    if (h.expected_return_date && h.expected_return_date < todayIso) {
        return 'overdue';
    }
    if (ret > 0) return 'partially_returned';
    return 'active';
}

export function deriveCustodyLoanStatus(loan: CustodyLoanRow): CustodyLoanStatus {
    if (loan.status === 'reversed') return 'reversed';
    const principal = Number(loan.principal_amount || 0);
    const repaid = Number(loan.repaid_amount || 0);
    const outstanding = Math.max(0, principal - repaid);
    if (outstanding <= 0) return 'fully_repaid';

    const todayIso = new Date().toISOString().slice(0, 10);
    if (loan.expected_repayment_date && loan.expected_repayment_date < todayIso) {
        return 'overdue';
    }
    if (repaid > 0) return 'partially_repaid';
    return 'active';
}

export function getCustodyStatusLabel(status: CustodyHoldingStatus | CustodyLoanStatus): string {
    switch (status) {
        case 'active':
            return 'Active';
        case 'partially_returned':
            return 'Partially Returned';
        case 'fully_returned':
            return 'Fully Returned';
        case 'partially_repaid':
            return 'Partially Repaid';
        case 'fully_repaid':
            return 'Fully Repaid';
        case 'overdue':
            return 'Overdue';
        case 'reversed':
            return 'Reversed';
        default:
            return status;
    }
}

export function getCustodyTxTypeLabel(type: CustodyTxType): string {
    switch (type) {
        case 'money_received':
            return 'Money Received for Safekeeping';
        case 'money_returned':
            return 'Money Returned to Owner';
        case 'money_borrowed':
            return 'Money Borrowed';
        case 'borrowed_spending':
            return 'Borrowed Money Spending';
        case 'loan_repayment':
            return 'Loan Repayment';
        case 'interest_payment':
            return 'Interest Payment';
        case 'cash_to_bank':
            return 'Cash to Bank Transfer';
        case 'bank_to_cash':
            return 'Bank to Cash Transfer';
        case 'adjustment':
            return 'Adjustment';
        case 'reversal':
            return 'Reversal';
        default:
            return type;
    }
}

export function getCustodyStorageLabel(loc: CustodyStorageLocation): string {
    switch (loc) {
        case 'cash':
            return 'Cash';
        case 'bank':
            return 'Bank';
        case 'cash_to_bank':
            return 'Cash → Bank';
        case 'bank_to_cash':
            return 'Bank → Cash';
        default:
            return loc;
    }
}

export async function uploadCustodyAttachment(
    userId: string,
    file: File
): Promise<{ path: string | null; error: string | null }> {
    if (!ALLOWED_TYPES.has(file.type)) {
        return { path: null, error: 'Attachment must be JPG, PNG, WebP, or PDF.' };
    }
    if (file.size > MAX_BYTES) {
        return { path: null, error: 'Attachment exceeds the 5 MB limit.' };
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectPath = `${userId}/${Date.now()}-${safeName}`;

    const { error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .upload(objectPath, file, { upsert: false });

    if (error) {
        return { path: null, error: `Attachment upload failed: ${error.message}` };
    }
    return { path: objectPath, error: null };
}

export async function getCustodyAttachmentSignedUrl(path: string): Promise<string | null> {
    if (!path) return null;
    const { data, error } = await supabase.storage
        .from(ATTACHMENT_BUCKET)
        .createSignedUrl(path, 300);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
}

export async function fetchCustodyData(userId: string): Promise<{
    people: CustodyPersonRow[];
    holdings: CustodyHoldingRow[];
    loans: CustodyLoanRow[];
    repayments: CustodyRepaymentRow[];
    borrowedExpenses: CustodyBorrowedExpenseRow[];
    transactions: CustodyTransactionRow[];
    auditLogs: CustodyAuditLogRow[];
    accounts: AccountRecord[];
    tablesMissing: boolean;
    error: string | null;
}> {
    const [peopleRes, holdingsRes, loansRes, repRes, txRes, spendRes, auditRes, accRes] =
        await Promise.all([
            supabase
                .from('custody_people')
                .select('*')
                .eq('user_id', userId)
                .order('name', { ascending: true }),
            supabase
                .from('custody_holdings')
                .select('*')
                .eq('user_id', userId)
                .order('received_date', { ascending: false })
                .order('created_at', { ascending: false }),
            supabase
                .from('custody_loans')
                .select('*')
                .eq('user_id', userId)
                .order('borrowed_date', { ascending: false })
                .order('created_at', { ascending: false }),
            supabase
                .from('custody_repayments')
                .select('*')
                .eq('user_id', userId)
                .order('repayment_date', { ascending: false }),
            supabase
                .from('custody_transactions')
                .select('*')
                .eq('user_id', userId)
                .order('transaction_date', { ascending: false })
                .order('created_at', { ascending: false }),
            supabase
                .from('transactions')
                .select('*')
                .eq('user_id', userId)
                .eq('type', 'expense')
                .eq('funding_source', 'borrowed')
                .order('transaction_date', { ascending: false }),
            supabase
                .from('custody_audit_logs')
                .select('*')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(50),
            supabase.from('accounts').select('*').eq('user_id', userId),
        ]);

    const peopleMissing = isMissingRelation(peopleRes.error);
    const holdingsMissing = isMissingRelation(holdingsRes.error);
    const loansMissing = isMissingRelation(loansRes.error);
    const repMissing = isMissingRelation(repRes.error);
    const txMissing = isMissingRelation(txRes.error);
    const auditMissing = isMissingRelation(auditRes.error);
    const spendColMissing =
        Boolean(spendRes.error) &&
        (spendRes.error?.code === '42703' ||
            (spendRes.error?.message || '').toLowerCase().includes('funding_source'));
    const accMissing = isMissingRelation(accRes.error);

    const tablesMissing =
        peopleMissing ||
        holdingsMissing ||
        loansMissing ||
        repMissing ||
        txMissing ||
        auditMissing ||
        spendColMissing;

    const firstError =
        (!peopleMissing ? peopleRes.error?.message : null) ||
        (!holdingsMissing ? holdingsRes.error?.message : null) ||
        (!loansMissing ? loansRes.error?.message : null) ||
        (!repMissing ? repRes.error?.message : null) ||
        (!txMissing ? txRes.error?.message : null) ||
        (!auditMissing ? auditRes.error?.message : null) ||
        (!spendColMissing && !isMissingRelation(spendRes.error) ? spendRes.error?.message : null) ||
        (!accMissing ? accRes.error?.message : null) ||
        null;

    return {
        people: peopleMissing ? [] : ((peopleRes.data as CustodyPersonRow[]) ?? []),
        holdings: holdingsMissing ? [] : ((holdingsRes.data as CustodyHoldingRow[]) ?? []),
        loans: loansMissing ? [] : ((loansRes.data as CustodyLoanRow[]) ?? []),
        repayments: repMissing ? [] : ((repRes.data as CustodyRepaymentRow[]) ?? []),
        borrowedExpenses:
            spendColMissing || isMissingRelation(spendRes.error)
                ? []
                : ((spendRes.data as CustodyBorrowedExpenseRow[]) ?? []),
        transactions: txMissing ? [] : ((txRes.data as CustodyTransactionRow[]) ?? []),
        auditLogs: auditMissing ? [] : ((auditRes.data as CustodyAuditLogRow[]) ?? []),
        accounts: accMissing ? [] : ((accRes.data as AccountRecord[]) ?? []),
        tablesMissing,
        error: firstError,
    };
}

export async function createCustodyPerson(
    userId: string,
    input: CustodyPersonInput
): Promise<{ person: CustodyPersonRow | null; error: string | null }> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
        return { person: null, error: 'Full Name is required.' };
    }

    const { data, error } = await supabase
        .from('custody_people')
        .insert({
            user_id: userId,
            name: trimmedName,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || null,
        })
        .select('*')
        .single();

    if (error) {
        return {
            person: null,
            error: isMissingRelation(error)
                ? 'Custody tables are not created yet. Run the Custody SQL migrations in Supabase first.'
                : error.message,
        };
    }

    return { person: data as CustodyPersonRow, error: null };
}

export async function updateCustodyPerson(
    userId: string,
    personId: string,
    input: CustodyPersonInput
): Promise<{ error: string | null }> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
        return { error: 'Full Name is required.' };
    }

    const { error } = await supabase
        .from('custody_people')
        .update({
            name: trimmedName,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || null,
            updated_at: new Date().toISOString(),
        })
        .eq('id', personId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function setCustodyPersonArchived(
    userId: string,
    personId: string,
    isArchived: boolean
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('custody_people')
        .update({
            is_archived: isArchived,
            updated_at: new Date().toISOString(),
        })
        .eq('id', personId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function receiveCustodyMoney(
    input: ReceiveCustodyMoneyInput
): Promise<{
    duplicate: boolean;
    holding: CustodyHoldingRow | null;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: false,
            error: 'Amount must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_receive_money', {
        p_person_id: input.personId,
        p_amount: amount,
        p_received_date: input.receivedDate,
        p_storage_location: input.storageLocation,
        p_account_id: input.accountId || null,
        p_purpose: input.purpose?.trim() || null,
        p_expected_return_date: input.expectedReturnDate || null,
        p_notes: input.notes?.trim() || null,
        p_receipt_path: input.receiptPath ?? null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Run supabase/migrations/20261219_upgrade_custody_borrowing_and_integrations.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        holding?: CustodyHoldingRow;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        holding: payload?.holding ?? null,
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function returnCustodyMoney(
    input: ReturnCustodyMoneyInput
): Promise<{
    duplicate: boolean;
    holding: CustodyHoldingRow | null;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: false,
            error: 'Return amount must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_return_money', {
        p_person_id: input.personId,
        p_holding_id: input.holdingId,
        p_amount: amount,
        p_return_date: input.returnDate,
        p_storage_location: input.storageLocation,
        p_account_id: input.accountId || null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            holding: null,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Custody RPC functions are missing in Supabase. Run the Custody SQL migrations in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        holding?: CustodyHoldingRow;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        holding: payload?.holding ?? null,
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function borrowCustodyMoney(
    input: BorrowCustodyMoneyInput
): Promise<{
    duplicate: boolean;
    loan: CustodyLoanRow | null;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            loan: null,
            transaction: null,
            tablesMissing: false,
            error: 'Borrowed amount must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_borrow_money', {
        p_person_id: input.personId,
        p_amount: amount,
        p_borrowed_date: input.borrowedDate,
        p_storage_location: input.storageLocation,
        p_account_id: input.accountId || null,
        p_interest_rate:
            input.interestRate != null && Number.isFinite(input.interestRate)
                ? input.interestRate
                : null,
        p_explicit_interest_due: Math.max(0, Number(input.explicitInterestDue ?? 0)),
        p_expected_repayment_date: input.expectedRepaymentDate || null,
        p_purpose: input.purpose?.trim() || null,
        p_notes: input.notes?.trim() || null,
        p_attachment_path: input.attachmentPath ?? null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            loan: null,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Run supabase/migrations/20261219_upgrade_custody_borrowing_and_integrations.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        loan?: CustodyLoanRow;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        loan: payload?.loan ?? null,
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function repayCustodyLoan(
    input: RepayCustodyLoanInput
): Promise<{
    duplicate: boolean;
    loan: CustodyLoanRow | null;
    repayment: CustodyRepaymentRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const principal = Math.round(Math.max(0, input.principalPaid) * 100) / 100;
    const interest = Math.round(Math.max(0, input.interestPaid ?? 0) * 100) / 100;
    const addInterest = Math.round(Math.max(0, input.addExplicitInterest ?? 0) * 100) / 100;

    if (principal + interest <= 0) {
        return {
            duplicate: false,
            loan: null,
            repayment: null,
            tablesMissing: false,
            error: 'Total repayment (principal + interest) must be greater than zero.',
        };
    }

    const { data, error } = await supabase.rpc('custody_repay_loan', {
        p_person_id: input.personId,
        p_loan_id: input.loanId,
        p_principal_paid: principal,
        p_interest_paid: interest,
        p_add_explicit_interest: addInterest,
        p_repayment_date: input.repaymentDate,
        p_payment_method: input.paymentMethod,
        p_account_id: input.accountId || null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            loan: null,
            repayment: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Run supabase/migrations/20261219_upgrade_custody_borrowing_and_integrations.sql in Supabase SQL Editor.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        loan?: CustodyLoanRow;
        repayment?: CustodyRepaymentRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        loan: payload?.loan ?? null,
        repayment: payload?.repayment ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function transferCustodyFunds(
    input: TransferCustodyFundsInput
): Promise<{
    duplicate: boolean;
    transaction: CustodyTransactionRow | null;
    tablesMissing: boolean;
    error: string | null;
}> {
    const amount = Math.round(input.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
        return {
            duplicate: false,
            transaction: null,
            tablesMissing: false,
            error: 'Transfer amount must be greater than zero.',
        };
    }

    const rpcName =
        input.direction === 'cash_to_bank'
            ? 'custody_transfer_cash_to_bank'
            : 'custody_transfer_bank_to_cash';

    const params =
        input.direction === 'cash_to_bank'
            ? {
                  p_amount: amount,
                  p_transfer_date: input.transferDate,
                  p_holding_id: input.holdingId || null,
                  p_bank_account_id: input.targetAccountId || null,
                  p_notes: input.notes?.trim() || null,
                  p_idempotency_key: input.idempotencyKey,
              }
            : {
                  p_amount: amount,
                  p_transfer_date: input.transferDate,
                  p_holding_id: input.holdingId || null,
                  p_cash_account_id: input.targetAccountId || null,
                  p_notes: input.notes?.trim() || null,
                  p_idempotency_key: input.idempotencyKey,
              };

    const { data, error } = await supabase.rpc(rpcName, params);

    if (error) {
        return {
            duplicate: false,
            transaction: null,
            tablesMissing: isMissingRelation(error),
            error: isMissingRelation(error)
                ? 'Custody transfer RPCs are missing in Supabase. Run the Custody SQL migrations first.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        transaction: payload?.transaction ?? null,
        tablesMissing: false,
        error: null,
    };
}

export async function reverseCustodyTransaction(
    transactionId: string,
    reason: string,
    idempotencyKey: string
): Promise<{
    duplicate: boolean;
    transaction: CustodyTransactionRow | null;
    error: string | null;
}> {
    const { data, error } = await supabase.rpc('custody_reverse_transaction', {
        p_transaction_id: transactionId,
        p_reason: reason.trim() || null,
        p_reversal_date: new Date().toISOString().slice(0, 10),
        p_idempotency_key: idempotencyKey,
    });

    if (error) {
        return {
            duplicate: false,
            transaction: null,
            error: isMissingRelation(error)
                ? 'Custody reversal RPC is missing in Supabase.'
                : error.message,
        };
    }

    const payload = data as {
        duplicate?: boolean;
        transaction?: CustodyTransactionRow;
    } | null;

    return {
        duplicate: Boolean(payload?.duplicate),
        transaction: payload?.transaction ?? null,
        error: null,
    };
}

export async function editCustodyTransaction(
    input: EditCustodyTransactionInput
): Promise<{ error: string | null }> {
    const { error } = await supabase.rpc('custody_edit_transaction', {
        p_transaction_id: input.transactionId,
        p_source_kind: input.sourceKind,
        p_person_id: input.personId ?? null,
        p_amount: input.amount ?? null,
        p_interest_paid: input.interestPaid ?? null,
        p_date: input.date ?? null,
        p_storage_location: input.storageLocation ?? null,
        p_account_id: input.accountId ?? null,
        p_purpose: input.purpose ?? null,
        p_notes: input.notes ?? null,
        p_title: input.title ?? null,
        p_category: input.category ?? null,
    });

    if (error) {
        return {
            error: isMissingRelation(error)
                ? 'Custody edit RPC is missing in Supabase. Run the latest Custody SQL migration first.'
                : error.message,
        };
    }

    return { error: null };
}

export async function deleteCustodyTransaction(
    transactionId: string,
    sourceKind: 'custody_tx' | 'spendly_borrowed',
    reason?: string
): Promise<{ error: string | null }> {
    const { error } = await supabase.rpc('custody_delete_transaction', {
        p_transaction_id: transactionId,
        p_source_kind: sourceKind,
        p_reason: reason?.trim() || null,
    });

    if (error) {
        return {
            error: isMissingRelation(error)
                ? 'Custody delete RPC is missing in Supabase. Run the latest Custody SQL migration first.'
                : error.message,
        };
    }

    return { error: null };
}
