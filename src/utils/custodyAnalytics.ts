import {
    deriveCustodyHoldingStatus,
    getCustodyStatusLabel,
    getCustodyStorageLabel,
    getCustodyTxTypeLabel,
    type CustodyHoldingRow,
    type CustodyHoldingStatus,
    type CustodyPersonRow,
    type CustodyTransactionRow,
} from '../services/custodyService';
import type { AccountRecord } from './financialCalculations';

export interface EnrichedCustodyHolding extends CustodyHoldingRow {
    personName: string;
    outstandingAmount: number;
    effectiveStatus: CustodyHoldingStatus;
}

export interface PersonCustodySummary {
    person: CustodyPersonRow;
    totalReceived: number;
    totalReturned: number;
    outstanding: number;
    cashHeld: number;
    bankHeld: number;
    activeHoldingsCount: number;
    holdings: EnrichedCustodyHolding[];
    transactions: CustodyTransactionRow[];
}

export interface CustodyOverviewSummary {
    totalMoneyHeld: number;
    cashHeld: number;
    bankHeld: number;
    cashPct: number;
    bankPct: number;
    totalPeople: number;
    activeHoldingsCount: number;
    overdueHoldingsCount: number;
    overdueAmount: number;
    returnedThisMonth: number;
    totalReceivedNet: number;
    totalReturnedNet: number;
}

export interface CustodyReportMetrics {
    totalReceived: number;
    totalReturned: number;
    currentOutstanding: number;
    cashHeld: number;
    bankHeld: number;
    personWiseOutstanding: {
        personId: string;
        personName: string;
        received: number;
        returned: number;
        outstanding: number;
        cashHeld: number;
        bankHeld: number;
    }[];
    monthlyReceipts: { ym: string; label: string; amount: number }[];
    monthlyReturns: { ym: string; label: string; amount: number }[];
    overdueHoldings: EnrichedCustodyHolding[];
}

function escapeCsvCell(val: string | number | null | undefined): string {
    const s = val == null ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

function triggerCsvDownload(filename: string, headers: string[], rows: (string | number)[][]): void {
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
                : Math.max(0, Number(h.original_amount || 0) - Number(h.returned_amount || 0));

        return {
            ...h,
            personName: peopleMap.get(h.person_id)?.name ?? 'Unknown Person',
            outstandingAmount,
            effectiveStatus,
        };
    });
}

export function computeCustodyOverview(
    people: CustodyPersonRow[],
    enrichedHoldings: EnrichedCustodyHolding[],
    transactions: CustodyTransactionRow[]
): CustodyOverviewSummary {
    const currentMonth = new Date().toISOString().slice(0, 7);

    const openHoldings = enrichedHoldings.filter(
        (h) => h.effectiveStatus !== 'reversed' && h.outstandingAmount > 0
    );

    const cashHeld = openHoldings.reduce((s, h) => s + Number(h.cash_held || 0), 0);
    const bankHeld = openHoldings.reduce((s, h) => s + Number(h.bank_held || 0), 0);
    const totalMoneyHeld = cashHeld + bankHeld;

    const cashPct = totalMoneyHeld > 0 ? Math.round((cashHeld / totalMoneyHeld) * 100) : 0;
    const bankPct = totalMoneyHeld > 0 ? 100 - cashPct : 0;

    const overdueList = openHoldings.filter((h) => h.effectiveStatus === 'overdue');
    const overdueAmount = overdueList.reduce((s, h) => s + h.outstandingAmount, 0);

    const validHoldings = enrichedHoldings.filter((h) => h.effectiveStatus !== 'reversed');
    const totalReceivedNet = validHoldings.reduce((s, h) => s + Number(h.original_amount || 0), 0);
    const totalReturnedNet = validHoldings.reduce((s, h) => s + Number(h.returned_amount || 0), 0);

    const returnedThisMonth = transactions
        .filter(
            (tx) =>
                tx.transaction_type === 'money_returned' &&
                !tx.is_reversed &&
                (tx.transaction_date || '').startsWith(currentMonth)
        )
        .reduce((s, tx) => s + Number(tx.amount || 0), 0);

    return {
        totalMoneyHeld,
        cashHeld,
        bankHeld,
        cashPct,
        bankPct,
        totalPeople: people.filter((p) => !p.is_archived).length,
        activeHoldingsCount: openHoldings.length,
        overdueHoldingsCount: overdueList.length,
        overdueAmount,
        returnedThisMonth,
        totalReceivedNet,
        totalReturnedNet,
    };
}

export function computePersonSummaries(
    people: CustodyPersonRow[],
    enrichedHoldings: EnrichedCustodyHolding[],
    transactions: CustodyTransactionRow[]
): PersonCustodySummary[] {
    return people.map((person) => {
        const personHoldings = enrichedHoldings.filter((h) => h.person_id === person.id);
        const nonReversed = personHoldings.filter((h) => h.effectiveStatus !== 'reversed');
        const totalReceived = nonReversed.reduce((s, h) => s + Number(h.original_amount || 0), 0);
        const totalReturned = nonReversed.reduce((s, h) => s + Number(h.returned_amount || 0), 0);
        const cashHeld = nonReversed.reduce((s, h) => s + Number(h.cash_held || 0), 0);
        const bankHeld = nonReversed.reduce((s, h) => s + Number(h.bank_held || 0), 0);
        const outstanding = Math.max(0, totalReceived - totalReturned);
        const activeHoldingsCount = nonReversed.filter((h) => h.outstandingAmount > 0).length;
        const personTxs = transactions.filter((tx) => tx.person_id === person.id);

        return {
            person,
            totalReceived,
            totalReturned,
            outstanding,
            cashHeld,
            bankHeld,
            activeHoldingsCount,
            holdings: personHoldings,
            transactions: personTxs,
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
    enrichedHoldings: EnrichedCustodyHolding[],
    transactions: CustodyTransactionRow[],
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

    const scopedTxs = transactions.filter((tx) => !tx.is_reversed && inRange(tx.transaction_date));

    let totalReceived = 0;
    let totalReturned = 0;
    const monthReceipts = new Map<string, number>();
    const monthReturns = new Map<string, number>();

    for (const tx of scopedTxs) {
        const amt = Number(tx.amount || 0);
        const ym = (tx.transaction_date || '').slice(0, 7);
        if (tx.transaction_type === 'money_received') {
            totalReceived += amt;
            if (ym) monthReceipts.set(ym, (monthReceipts.get(ym) ?? 0) + amt);
        } else if (tx.transaction_type === 'money_returned') {
            totalReturned += amt;
            if (ym) monthReturns.set(ym, (monthReturns.get(ym) ?? 0) + amt);
        }
    }

    const openHoldings = enrichedHoldings.filter(
        (h) => h.effectiveStatus !== 'reversed' && h.outstandingAmount > 0
    );
    const cashHeld = openHoldings.reduce((s, h) => s + Number(h.cash_held || 0), 0);
    const bankHeld = openHoldings.reduce((s, h) => s + Number(h.bank_held || 0), 0);
    const currentOutstanding = cashHeld + bankHeld;

    const personAgg = new Map<
        string,
        {
            personId: string;
            personName: string;
            received: number;
            returned: number;
            outstanding: number;
            cashHeld: number;
            bankHeld: number;
        }
    >();

    for (const h of enrichedHoldings) {
        if (h.effectiveStatus === 'reversed') continue;
        const entry = personAgg.get(h.person_id) ?? {
            personId: h.person_id,
            personName: peopleMap.get(h.person_id)?.name ?? h.personName,
            received: 0,
            returned: 0,
            outstanding: 0,
            cashHeld: 0,
            bankHeld: 0,
        };
        entry.received += Number(h.original_amount || 0);
        entry.returned += Number(h.returned_amount || 0);
        entry.outstanding += h.outstandingAmount;
        entry.cashHeld += Number(h.cash_held || 0);
        entry.bankHeld += Number(h.bank_held || 0);
        personAgg.set(h.person_id, entry);
    }

    const personWiseOutstanding = Array.from(personAgg.values()).sort(
        (a, b) => b.outstanding - a.outstanding
    );

    const monthlyReceipts = Array.from(monthReceipts.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([ym, amount]) => ({ ym, label: formatMonthLabel(ym), amount }));

    const monthlyReturns = Array.from(monthReturns.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([ym, amount]) => ({ ym, label: formatMonthLabel(ym), amount }));

    const overdueHoldings = openHoldings.filter((h) => h.effectiveStatus === 'overdue');

    return {
        totalReceived,
        totalReturned,
        currentOutstanding,
        cashHeld,
        bankHeld,
        personWiseOutstanding,
        monthlyReceipts,
        monthlyReturns,
        overdueHoldings,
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
        'Expected Return Date',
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
    const today = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`monetra-custody-holdings-${today}.csv`, headers, rows);
}

export function exportCustodyTransactionsToCsv(
    transactions: CustodyTransactionRow[],
    peopleMap: Map<string, CustodyPersonRow>,
    accountsMap: Map<string, AccountRecord>
): void {
    const headers = [
        'Transaction ID',
        'Date',
        'Person',
        'Type',
        'Amount',
        'Storage Location',
        'Account',
        'Status',
        'Notes',
    ];
    const rows = transactions.map((tx) => {
        const acct = tx.account_id ? accountsMap.get(tx.account_id) : undefined;
        const acctLabel = acct ? (acct.account_type === 'bank' ? 'Bank' : 'Cash') : '—';
        return [
            tx.id,
            tx.transaction_date,
            tx.person_id ? peopleMap.get(tx.person_id)?.name ?? 'Unknown' : 'Custody Pool',
            getCustodyTxTypeLabel(tx.transaction_type),
            Number(tx.amount || 0).toFixed(2),
            getCustodyStorageLabel(tx.storage_location),
            acctLabel,
            tx.is_reversed ? 'Reversed' : 'Completed',
            tx.notes || '',
        ];
    });
    const today = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`monetra-custody-transactions-${today}.csv`, headers, rows);
}

export function exportCustodyReportToCsv(
    report: CustodyReportMetrics,
    dateFrom: string,
    dateTo: string
): void {
    const headers = [
        'Person',
        'Total Received (All-Time)',
        'Total Returned (All-Time)',
        'Current Outstanding',
        'Cash Held',
        'Bank Held',
    ];
    const rows: (string | number)[][] = [
        [
            `Period Summary (${dateFrom || 'Start'} to ${dateTo || 'Present'})`,
            report.totalReceived.toFixed(2),
            report.totalReturned.toFixed(2),
            report.currentOutstanding.toFixed(2),
            report.cashHeld.toFixed(2),
            report.bankHeld.toFixed(2),
        ],
        ...report.personWiseOutstanding.map((p) => [
            p.personName,
            p.received.toFixed(2),
            p.returned.toFixed(2),
            p.outstanding.toFixed(2),
            p.cashHeld.toFixed(2),
            p.bankHeld.toFixed(2),
        ]),
    ];
    const today = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`monetra-custody-report-${today}.csv`, headers, rows);
}
