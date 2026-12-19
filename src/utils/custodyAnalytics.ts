import {
    deriveCustodyHoldingStatus,
    deriveCustodyLoanStatus,
    getCustodyStatusLabel,
    getCustodyStorageLabel,
    getCustodyTxTypeLabel,
    type CustodyBorrowedExpenseRow,
    type CustodyHoldingRow,
    type CustodyHoldingStatus,
    type CustodyLoanRow,
    type CustodyLoanStatus,
    type CustodyPersonRow,
    type CustodyRepaymentRow,
    type CustodyTransactionRow,
    type CustodyTxType,
} from '../services/custodyService';
import type { AccountRecord } from './financialCalculations';

export interface EnrichedCustodyHolding extends CustodyHoldingRow {
    personName: string;
    outstandingAmount: number;
    effectiveStatus: CustodyHoldingStatus;
}

export interface EnrichedCustodyLoan extends CustodyLoanRow {
    personName: string;
    outstandingPrincipal: number;
    unspentAmount: number;
    remainingExplicitInterest: number;
    effectiveStatus: CustodyLoanStatus;
}

export interface UnifiedCustodyActivity {
    id: string;
    originalId: string;
    date: string;
    personId: string | null;
    personName: string;
    txType: CustodyTxType;
    typeLabel: string;
    amount: number;
    storageLabel: string;
    accountLabel: string;
    notes: string | null;
    isReversed: boolean;
    sourceKind: 'custody_tx' | 'spendly_borrowed';
    holdingId: string | null;
    loanId: string | null;
    rawTx?: CustodyTransactionRow;
    rawExpense?: CustodyBorrowedExpenseRow;
}

export interface PersonCustodySummary {
    person: CustodyPersonRow;
    // Money Held for Others
    totalReceived: number;
    totalReturned: number;
    outstandingHeld: number;
    cashHeld: number;
    bankHeld: number;
    activeHoldingsCount: number;
    // Money Borrowed from Others
    totalBorrowed: number;
    totalLoanRepaid: number;
    outstandingBorrowed: number;
    borrowedCashReceived: number;
    borrowedBankReceived: number;
    borrowedSpent: number;
    interestPaid: number;
    activeLoansCount: number;
    // Linked records
    holdings: EnrichedCustodyHolding[];
    loans: EnrichedCustodyLoan[];
    activities: UnifiedCustodyActivity[];
}

export interface CustodyOverviewSummary {
    totalMoneyHeld: number;
    cashHeld: number;
    bankHeld: number;
    cashHeldPct: number;
    bankHeldPct: number;
    totalMoneyBorrowedOutstanding: number;
    borrowedReceivedCash: number;
    borrowedReceivedBank: number;
    borrowedCashOutstanding: number;
    borrowedBankOutstanding: number;
    totalBorrowedPrincipal: number;
    totalBorrowedSpent: number;
    totalInterestPaid: number;
    totalReturned: number;
    totalLoanRepaid: number;
    returnedCash: number;
    returnedBank: number;
    repaidCash: number;
    repaidBank: number;
    activePeopleCount: number;
    activeHoldingsCount: number;
    activeLoansCount: number;
    overdueAmount: number;
    overdueHoldingsCount: number;
    overdueLoansCount: number;
}

export interface CustodyReportMetrics {
    totalHeldReceived: number;
    totalHeldReturned: number;
    currentHeldOutstanding: number;
    cashHeld: number;
    bankHeld: number;
    totalBorrowed: number;
    totalLoanRepaid: number;
    currentBorrowedOutstanding: number;
    borrowedCashReceived: number;
    borrowedBankReceived: number;
    borrowedSpent: number;
    interestPaid: number;
    personWiseSummary: {
        personId: string;
        personName: string;
        heldReceived: number;
        heldReturned: number;
        heldOutstanding: number;
        cashHeld: number;
        bankHeld: number;
        borrowedPrincipal: number;
        loanRepaid: number;
        borrowedOutstanding: number;
        borrowedSpent: number;
    }[];
    monthlyActivities: {
        ym: string;
        label: string;
        heldReceived: number;
        heldReturned: number;
        borrowed: number;
        loanRepaid: number;
        borrowedSpent: number;
    }[];
    overdueHoldings: EnrichedCustodyHolding[];
    overdueLoans: EnrichedCustodyLoan[];
}

function escapeCsvCell(val: string | number | null | undefined): string {
    const s = val == null ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

function triggerCsvDownload(
    filename: string,
    headers: string[],
    rows: (string | number)[][]
): void {
    const csvLines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob(['\ufeff' + csvLines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

export function enrichCustodyHoldings(
    holdings: CustodyHoldingRow[],
    peopleMap: Map<string, CustodyPersonRow>
): EnrichedCustodyHolding[] {
    return holdings.map((h) => {
        const effectiveStatus = deriveCustodyHoldingStatus(h);
        const outstandingAmount =
            effectiveStatus === 'reversed'
                ? 0
                : Math.max(
                      0,
                      Number(h.original_amount || 0) - Number(h.returned_amount || 0)
                  );
        return {
            ...h,
            personName: peopleMap.get(h.person_id)?.name ?? 'Unknown Person',
            outstandingAmount,
            effectiveStatus,
        };
    });
}

export function enrichCustodyLoans(
    loans: CustodyLoanRow[],
    peopleMap: Map<string, CustodyPersonRow>
): EnrichedCustodyLoan[] {
    return loans.map((l) => {
        const effectiveStatus = deriveCustodyLoanStatus(l);
        const outstandingPrincipal =
            effectiveStatus === 'reversed'
                ? 0
                : Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0));
        const unspentAmount =
            effectiveStatus === 'reversed'
                ? 0
                : Math.max(0, Number(l.principal_amount || 0) - Number(l.amount_spent || 0));
        const remainingExplicitInterest = Math.max(
            0,
            Number(l.explicit_interest_due || 0) - Number(l.interest_paid || 0)
        );
        return {
            ...l,
            personName: peopleMap.get(l.person_id)?.name ?? 'Unknown Lender',
            outstandingPrincipal,
            unspentAmount,
            remainingExplicitInterest,
            effectiveStatus,
        };
    });
}

export function buildUnifiedCustodyActivities(
    transactions: CustodyTransactionRow[],
    borrowedExpenses: CustodyBorrowedExpenseRow[],
    loansMap: Map<string, EnrichedCustodyLoan>,
    peopleMap: Map<string, CustodyPersonRow>,
    accountsMap: Map<string, AccountRecord>
): UnifiedCustodyActivity[] {
    const items: UnifiedCustodyActivity[] = [];

    for (const tx of transactions) {
        const personName = tx.person_id
            ? peopleMap.get(tx.person_id)?.name ?? 'Unknown Person'
            : 'Custody Pool';
        const isHeldActivity =
            tx.transaction_type === 'money_received' ||
            tx.transaction_type === 'money_returned' ||
            tx.transaction_type === 'cash_to_bank' ||
            tx.transaction_type === 'bank_to_cash';
        const acct = tx.account_id ? accountsMap.get(tx.account_id) : undefined;
        const accountLabel = isHeldActivity
            ? tx.storage_location === 'cash'
                ? 'Custody Cash (Separate)'
                : tx.storage_location === 'bank'
                  ? 'Custody Bank (Separate)'
                  : 'Custody Cash ↔ Bank'
            : acct
              ? acct.account_type === 'bank'
                  ? 'Bank Account'
                  : 'Cash Wallet'
              : tx.storage_location === 'cash'
                ? 'Cash Wallet'
                : tx.storage_location === 'bank'
                  ? 'Bank Account'
                  : 'Cash ↔ Bank';

        items.push({
            id: `ct-${tx.id}`,
            originalId: tx.id,
            date: (tx.transaction_date || '').slice(0, 10),
            personId: tx.person_id,
            personName,
            txType: tx.transaction_type,
            typeLabel: getCustodyTxTypeLabel(tx.transaction_type),
            amount: Number(tx.amount || 0),
            storageLabel: getCustodyStorageLabel(tx.storage_location),
            accountLabel,
            notes: tx.notes ?? null,
            isReversed: tx.is_reversed,
            sourceKind: 'custody_tx',
            holdingId: tx.holding_id,
            loanId: tx.loan_id ?? null,
            rawTx: tx,
        });
    }

    for (const exp of borrowedExpenses) {
        const loan = exp.custody_loan_id ? loansMap.get(exp.custody_loan_id) : undefined;
        const personId = loan?.person_id ?? null;
        const personName = loan?.personName ?? 'Borrowed Loan';
        const acctLoc = exp.account_type === 'cash' ? 'Cash' : exp.account_type === 'bank' ? 'Bank' : 'Account';

        items.push({
            id: `sp-${exp.id}`,
            originalId: exp.id,
            date: (exp.transaction_date || '').slice(0, 10),
            personId,
            personName,
            txType: 'borrowed_spending',
            typeLabel: 'Borrowed Money Spending',
            amount: Number(exp.amount || 0),
            storageLabel: acctLoc,
            accountLabel: `${acctLoc} (${exp.category})`,
            notes: exp.title + (exp.description ? ` — ${exp.description}` : ''),
            isReversed: false,
            sourceKind: 'spendly_borrowed',
            holdingId: null,
            loanId: exp.custody_loan_id,
            rawExpense: exp,
        });
    }

    return items.sort((a, b) => b.date.localeCompare(a.date));
}

export function computeCustodyOverview(
    people: CustodyPersonRow[],
    holdings: EnrichedCustodyHolding[],
    loans: EnrichedCustodyLoan[],
    repayments: CustodyRepaymentRow[],
    transactions: CustodyTransactionRow[]
): CustodyOverviewSummary {
    const validHoldings = holdings.filter((h) => h.effectiveStatus !== 'reversed');
    const openHoldings = validHoldings.filter((h) => h.outstandingAmount > 0);
    const cashHeld = openHoldings.reduce((s, h) => s + Number(h.cash_held || 0), 0);
    const bankHeld = openHoldings.reduce((s, h) => s + Number(h.bank_held || 0), 0);
    const totalMoneyHeld = cashHeld + bankHeld;

    const validLoans = loans.filter((l) => l.effectiveStatus !== 'reversed');
    const openLoans = validLoans.filter((l) => l.outstandingPrincipal > 0);
    const totalMoneyBorrowedOutstanding = openLoans.reduce(
        (s, l) => s + l.outstandingPrincipal,
        0
    );
    const totalBorrowedPrincipal = validLoans.reduce(
        (s, l) => s + Number(l.principal_amount || 0),
        0
    );
    const totalBorrowedSpent = validLoans.reduce(
        (s, l) => s + Number(l.amount_spent || 0),
        0
    );
    const totalInterestPaid = validLoans.reduce(
        (s, l) => s + Number(l.interest_paid || 0),
        0
    );

    const borrowedReceivedCash = validLoans
        .filter((l) => l.storage_location === 'cash')
        .reduce((s, l) => s + Number(l.principal_amount || 0), 0);
    const borrowedReceivedBank = validLoans
        .filter((l) => l.storage_location === 'bank')
        .reduce((s, l) => s + Number(l.principal_amount || 0), 0);

    const borrowedCashOutstanding = openLoans
        .filter((l) => l.storage_location === 'cash')
        .reduce((s, l) => s + l.outstandingPrincipal, 0);
    const borrowedBankOutstanding = openLoans
        .filter((l) => l.storage_location === 'bank')
        .reduce((s, l) => s + l.outstandingPrincipal, 0);

    const totalReturned = validHoldings.reduce(
        (s, h) => s + Number(h.returned_amount || 0),
        0
    );
    const totalLoanRepaid = validLoans.reduce(
        (s, l) => s + Number(l.repaid_amount || 0),
        0
    );

    const returnedCash = transactions
        .filter(
            (tx) =>
                !tx.is_reversed &&
                tx.transaction_type === 'money_returned' &&
                tx.storage_location === 'cash'
        )
        .reduce((s, tx) => s + Number(tx.amount || 0), 0);
    const returnedBank = transactions
        .filter(
            (tx) =>
                !tx.is_reversed &&
                tx.transaction_type === 'money_returned' &&
                tx.storage_location === 'bank'
        )
        .reduce((s, tx) => s + Number(tx.amount || 0), 0);

    const activeRepayments = repayments.filter((r) => !r.is_reversed);
    const repaidCash = activeRepayments
        .filter((r) => r.payment_method === 'cash')
        .reduce((s, r) => s + Number(r.principal_paid || 0), 0);
    const repaidBank = activeRepayments
        .filter((r) => r.payment_method === 'bank')
        .reduce((s, r) => s + Number(r.principal_paid || 0), 0);

    const overdueHoldings = openHoldings.filter((h) => h.effectiveStatus === 'overdue');
    const overdueLoans = openLoans.filter((l) => l.effectiveStatus === 'overdue');
    const overdueAmount =
        overdueHoldings.reduce((s, h) => s + h.outstandingAmount, 0) +
        overdueLoans.reduce((s, l) => s + l.outstandingPrincipal, 0);

    const cashHeldPct = totalMoneyHeld > 0 ? Math.round((cashHeld / totalMoneyHeld) * 100) : 0;

    return {
        totalMoneyHeld,
        cashHeld,
        bankHeld,
        cashHeldPct,
        bankHeldPct: totalMoneyHeld > 0 ? 100 - cashHeldPct : 0,
        totalMoneyBorrowedOutstanding,
        borrowedReceivedCash,
        borrowedReceivedBank,
        borrowedCashOutstanding,
        borrowedBankOutstanding,
        totalBorrowedPrincipal,
        totalBorrowedSpent,
        totalInterestPaid,
        totalReturned,
        totalLoanRepaid,
        returnedCash,
        returnedBank,
        repaidCash,
        repaidBank,
        activePeopleCount: people.filter((p) => !p.is_archived).length,
        activeHoldingsCount: openHoldings.length,
        activeLoansCount: openLoans.length,
        overdueAmount,
        overdueHoldingsCount: overdueHoldings.length,
        overdueLoansCount: overdueLoans.length,
    };
}

export function computePersonSummaries(
    people: CustodyPersonRow[],
    holdings: EnrichedCustodyHolding[],
    loans: EnrichedCustodyLoan[],
    activities: UnifiedCustodyActivity[]
): PersonCustodySummary[] {
    return people.map((person) => {
        const personHoldings = holdings.filter((h) => h.person_id === person.id);
        const validH = personHoldings.filter((h) => h.effectiveStatus !== 'reversed');
        const totalReceived = validH.reduce((s, h) => s + Number(h.original_amount || 0), 0);
        const totalReturned = validH.reduce((s, h) => s + Number(h.returned_amount || 0), 0);
        const cashHeld = validH.reduce((s, h) => s + Number(h.cash_held || 0), 0);
        const bankHeld = validH.reduce((s, h) => s + Number(h.bank_held || 0), 0);
        const outstandingHeld = Math.max(0, totalReceived - totalReturned);
        const activeHoldingsCount = validH.filter((h) => h.outstandingAmount > 0).length;

        const personLoans = loans.filter((l) => l.person_id === person.id);
        const validL = personLoans.filter((l) => l.effectiveStatus !== 'reversed');
        const totalBorrowed = validL.reduce((s, l) => s + Number(l.principal_amount || 0), 0);
        const totalLoanRepaid = validL.reduce((s, l) => s + Number(l.repaid_amount || 0), 0);
        const borrowedSpent = validL.reduce((s, l) => s + Number(l.amount_spent || 0), 0);
        const interestPaid = validL.reduce((s, l) => s + Number(l.interest_paid || 0), 0);
        const borrowedCashReceived = validL
            .filter((l) => l.storage_location === 'cash')
            .reduce((s, l) => s + Number(l.principal_amount || 0), 0);
        const borrowedBankReceived = validL
            .filter((l) => l.storage_location === 'bank')
            .reduce((s, l) => s + Number(l.principal_amount || 0), 0);
        const outstandingBorrowed = Math.max(0, totalBorrowed - totalLoanRepaid);
        const activeLoansCount = validL.filter((l) => l.outstandingPrincipal > 0).length;

        const personActivities = activities.filter((a) => a.personId === person.id);

        return {
            person,
            totalReceived,
            totalReturned,
            outstandingHeld,
            cashHeld,
            bankHeld,
            activeHoldingsCount,
            totalBorrowed,
            totalLoanRepaid,
            outstandingBorrowed,
            borrowedCashReceived,
            borrowedBankReceived,
            borrowedSpent,
            interestPaid,
            activeLoansCount,
            holdings: personHoldings,
            loans: personLoans,
            activities: personActivities,
        };
    });
}

function formatMonthLabel(ym: string): string {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
    });
}

export function computeCustodyReport(
    holdings: EnrichedCustodyHolding[],
    loans: EnrichedCustodyLoan[],
    activities: UnifiedCustodyActivity[],
    peopleMap: Map<string, CustodyPersonRow>,
    dateFrom: string,
    dateTo: string
): CustodyReportMetrics {
    const inRange = (d: string) => {
        const clean = (d || '').slice(0, 10);
        if (dateFrom && clean < dateFrom) return false;
        if (dateTo && clean > dateTo) return false;
        return true;
    };

    const scoped = activities.filter((a) => !a.isReversed && inRange(a.date));

    let totalHeldReceived = 0;
    let totalHeldReturned = 0;
    let totalBorrowed = 0;
    let totalLoanRepaid = 0;
    let borrowedSpent = 0;
    let interestPaid = 0;

    const monthMap = new Map<
        string,
        {
            heldReceived: number;
            heldReturned: number;
            borrowed: number;
            loanRepaid: number;
            borrowedSpent: number;
        }
    >();

    for (const a of scoped) {
        const ym = a.date.slice(0, 7);
        const bucket = ym
            ? monthMap.get(ym) ?? {
                  heldReceived: 0,
                  heldReturned: 0,
                  borrowed: 0,
                  loanRepaid: 0,
                  borrowedSpent: 0,
              }
            : null;

        if (a.txType === 'money_received') {
            totalHeldReceived += a.amount;
            if (bucket) bucket.heldReceived += a.amount;
        } else if (a.txType === 'money_returned') {
            totalHeldReturned += a.amount;
            if (bucket) bucket.heldReturned += a.amount;
        } else if (a.txType === 'money_borrowed') {
            totalBorrowed += a.amount;
            if (bucket) bucket.borrowed += a.amount;
        } else if (a.txType === 'loan_repayment') {
            totalLoanRepaid += a.amount;
            if (bucket) bucket.loanRepaid += a.amount;
        } else if (a.txType === 'borrowed_spending') {
            borrowedSpent += a.amount;
            if (bucket) bucket.borrowedSpent += a.amount;
        } else if (a.txType === 'interest_payment') {
            interestPaid += a.amount;
        }

        if (ym && bucket) monthMap.set(ym, bucket);
    }

    const openHoldings = holdings.filter(
        (h) => h.effectiveStatus !== 'reversed' && h.outstandingAmount > 0
    );
    const cashHeld = openHoldings.reduce((s, h) => s + Number(h.cash_held || 0), 0);
    const bankHeld = openHoldings.reduce((s, h) => s + Number(h.bank_held || 0), 0);
    const currentHeldOutstanding = cashHeld + bankHeld;

    const validLoans = loans.filter((l) => l.effectiveStatus !== 'reversed');
    const openLoans = validLoans.filter((l) => l.outstandingPrincipal > 0);
    const currentBorrowedOutstanding = openLoans.reduce(
        (s, l) => s + l.outstandingPrincipal,
        0
    );
    const borrowedCashReceived = validLoans
        .filter((l) => l.storage_location === 'cash')
        .reduce((s, l) => s + Number(l.principal_amount || 0), 0);
    const borrowedBankReceived = validLoans
        .filter((l) => l.storage_location === 'bank')
        .reduce((s, l) => s + Number(l.principal_amount || 0), 0);

    const personAgg = new Map<
        string,
        CustodyReportMetrics['personWiseSummary'][number]
    >();

    const ensurePerson = (personId: string, fallbackName: string) => {
        const cur = personAgg.get(personId);
        if (cur) return cur;
        const created = {
            personId,
            personName: peopleMap.get(personId)?.name ?? fallbackName,
            heldReceived: 0,
            heldReturned: 0,
            heldOutstanding: 0,
            cashHeld: 0,
            bankHeld: 0,
            borrowedPrincipal: 0,
            loanRepaid: 0,
            borrowedOutstanding: 0,
            borrowedSpent: 0,
        };
        personAgg.set(personId, created);
        return created;
    };

    for (const h of holdings) {
        if (h.effectiveStatus === 'reversed') continue;
        const p = ensurePerson(h.person_id, h.personName);
        p.heldReceived += Number(h.original_amount || 0);
        p.heldReturned += Number(h.returned_amount || 0);
        p.heldOutstanding += h.outstandingAmount;
        p.cashHeld += Number(h.cash_held || 0);
        p.bankHeld += Number(h.bank_held || 0);
    }

    for (const l of validLoans) {
        const p = ensurePerson(l.person_id, l.personName);
        p.borrowedPrincipal += Number(l.principal_amount || 0);
        p.loanRepaid += Number(l.repaid_amount || 0);
        p.borrowedOutstanding += l.outstandingPrincipal;
        p.borrowedSpent += Number(l.amount_spent || 0);
    }

    const personWiseSummary = Array.from(personAgg.values()).sort(
        (a, b) =>
            b.heldOutstanding + b.borrowedOutstanding - (a.heldOutstanding + a.borrowedOutstanding)
    );

    const monthlyActivities = Array.from(monthMap.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([ym, vals]) => ({
            ym,
            label: formatMonthLabel(ym),
            ...vals,
        }));

    return {
        totalHeldReceived,
        totalHeldReturned,
        currentHeldOutstanding,
        cashHeld,
        bankHeld,
        totalBorrowed,
        totalLoanRepaid,
        currentBorrowedOutstanding,
        borrowedCashReceived,
        borrowedBankReceived,
        borrowedSpent,
        interestPaid,
        personWiseSummary,
        monthlyActivities,
        overdueHoldings: openHoldings.filter((h) => h.effectiveStatus === 'overdue'),
        overdueLoans: openLoans.filter((l) => l.effectiveStatus === 'overdue'),
    };
}

export function exportCustodyHoldingsToCsv(holdings: EnrichedCustodyHolding[]): void {
    const headers = [
        'Person',
        'Purpose',
        'Original Amount',
        'Returned Amount',
        'Outstanding Amount',
        'Cash Held',
        'Bank Held',
        'Received Date',
        'Expected Collection Date',
        'Status',
    ];
    const rows = holdings.map((h) => [
        h.personName,
        h.purpose || '',
        Number(h.original_amount || 0).toFixed(2),
        Number(h.returned_amount || 0).toFixed(2),
        h.outstandingAmount.toFixed(2),
        Number(h.cash_held || 0).toFixed(2),
        Number(h.bank_held || 0).toFixed(2),
        h.received_date,
        h.expected_return_date || '',
        getCustodyStatusLabel(h.effectiveStatus),
    ]);
    triggerCsvDownload(
        `monetra-custody-holdings-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
    );
}

export function exportCustodyLoansToCsv(loans: EnrichedCustodyLoan[]): void {
    const headers = [
        'Lender',
        'Purpose',
        'Borrowed Principal',
        'Amount Spent',
        'Principal Repaid',
        'Outstanding Loan',
        'Interest Paid',
        'Interest Rate (%)',
        'Received Into',
        'Borrowed Date',
        'Expected Repayment Date',
        'Status',
    ];
    const rows = loans.map((l) => [
        l.personName,
        l.purpose || '',
        Number(l.principal_amount || 0).toFixed(2),
        Number(l.amount_spent || 0).toFixed(2),
        Number(l.repaid_amount || 0).toFixed(2),
        l.outstandingPrincipal.toFixed(2),
        Number(l.interest_paid || 0).toFixed(2),
        l.interest_rate != null ? String(l.interest_rate) : '',
        l.storage_location === 'cash' ? 'Cash' : 'Bank',
        l.borrowed_date,
        l.expected_repayment_date || '',
        getCustodyStatusLabel(l.effectiveStatus),
    ]);
    triggerCsvDownload(
        `monetra-custody-loans-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
    );
}

export function exportCustodyTransactionsToCsv(activities: UnifiedCustodyActivity[]): void {
    const headers = [
        'Transaction ID',
        'Date',
        'Person',
        'Transaction Type',
        'Amount',
        'Storage Location',
        'Account / Category',
        'Status',
        'Notes',
    ];
    const rows = activities.map((a) => [
        a.originalId,
        a.date,
        a.personName,
        a.typeLabel,
        a.amount.toFixed(2),
        a.storageLabel,
        a.accountLabel,
        a.isReversed ? 'Reversed' : 'Completed',
        a.notes || '',
    ]);
    triggerCsvDownload(
        `monetra-custody-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
    );
}

export function exportCustodyReportToCsv(
    report: CustodyReportMetrics,
    dateFrom: string,
    dateTo: string
): void {
    const headers = [
        'Person',
        'Held Received',
        'Held Returned',
        'Held Outstanding',
        'Cash Held',
        'Bank Held',
        'Borrowed Principal',
        'Loan Repaid',
        'Borrowed Outstanding',
        'Borrowed Funds Spent',
    ];
    const rows: (string | number)[][] = [
        [
            `Period Totals (${dateFrom || 'Start'} to ${dateTo || 'Present'})`,
            report.totalHeldReceived.toFixed(2),
            report.totalHeldReturned.toFixed(2),
            report.currentHeldOutstanding.toFixed(2),
            report.cashHeld.toFixed(2),
            report.bankHeld.toFixed(2),
            report.totalBorrowed.toFixed(2),
            report.totalLoanRepaid.toFixed(2),
            report.currentBorrowedOutstanding.toFixed(2),
            report.borrowedSpent.toFixed(2),
        ],
        ...report.personWiseSummary.map((p) => [
            p.personName,
            p.heldReceived.toFixed(2),
            p.heldReturned.toFixed(2),
            p.heldOutstanding.toFixed(2),
            p.cashHeld.toFixed(2),
            p.bankHeld.toFixed(2),
            p.borrowedPrincipal.toFixed(2),
            p.loanRepaid.toFixed(2),
            p.borrowedOutstanding.toFixed(2),
            p.borrowedSpent.toFixed(2),
        ]),
    ];
    triggerCsvDownload(
        `monetra-custody-report-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
    );
}
