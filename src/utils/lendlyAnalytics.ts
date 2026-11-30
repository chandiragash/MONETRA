import {
    deriveLendingStatus,
    type LendingPersonRow,
    type LendingRecordRow,
    type LendingRepaymentRow,
} from '../services/lendlyService';

export interface LendlySummaryMetrics {
    totalLent: number;
    totalReturned: number;
    outstanding: number;
    activeCount: number;
    overdueCount: number;
    overdueAmount: number;
    thisMonthLent: number;
}

export interface PersonStanding {
    personId: string | null;
    name: string;
    phone: string | null;
    email: string | null;
    totalGiven: number;
    totalReturned: number;
    outstanding: number;
    recordCount: number;
    overdueCount: number;
}

export function computeLendlySummary(records: LendingRecordRow[]): LendlySummaryMetrics {
    const currentMonth = new Date().toISOString().slice(0, 7);

    let totalLent = 0;
    let totalReturned = 0;
    let activeCount = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    let thisMonthLent = 0;

    for (const rec of records) {
        const status = deriveLendingStatus(rec);
        if (status === 'cancelled') continue;

        const lent = Number(rec.amount_lent || 0);
        const repaid = Number(rec.amount_repaid || 0);
        const pending = Math.max(0, lent - repaid);

        totalLent += lent;
        totalReturned += repaid;

        if (rec.lending_date.startsWith(currentMonth)) {
            thisMonthLent += lent;
        }

        if (status === 'active' || status === 'partially_paid') {
            activeCount += 1;
        } else if (status === 'overdue') {
            overdueCount += 1;
            overdueAmount += pending;
        }
    }

    return {
        totalLent,
        totalReturned,
        outstanding: Math.max(0, totalLent - totalReturned),
        activeCount,
        overdueCount,
        overdueAmount,
        thisMonthLent,
    };
}

export function computePersonStandings(
    people: LendingPersonRow[],
    records: LendingRecordRow[]
): PersonStanding[] {
    const map = new Map<string, PersonStanding>();

    for (const p of people) {
        map.set(p.name.trim().toLowerCase(), {
            personId: p.id,
            name: p.name,
            phone: p.phone,
            email: p.email,
            totalGiven: 0,
            totalReturned: 0,
            outstanding: 0,
            recordCount: 0,
            overdueCount: 0,
        });
    }

    for (const rec of records) {
        const status = deriveLendingStatus(rec);
        if (status === 'cancelled') continue;

        const key = rec.borrower_name.trim().toLowerCase();
        const existing = map.get(key) ?? {
            personId: rec.person_id,
            name: rec.borrower_name,
            phone: null,
            email: null,
            totalGiven: 0,
            totalReturned: 0,
            outstanding: 0,
            recordCount: 0,
            overdueCount: 0,
        };

        const lent = Number(rec.amount_lent || 0);
        const repaid = Number(rec.amount_repaid || 0);

        existing.totalGiven += lent;
        existing.totalReturned += repaid;
        existing.outstanding = Math.max(0, existing.totalGiven - existing.totalReturned);
        existing.recordCount += 1;
        if (status === 'overdue') existing.overdueCount += 1;

        map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.outstanding - a.outstanding);
}

export function computeMonthlyLendingTrends(
    records: LendingRecordRow[],
    repayments: LendingRepaymentRow[]
): { label: string; lent: number; repaid: number; maxPctLent: number; maxPctRepaid: number }[] {
    const now = new Date();
    const months: { ym: string; label: string; lent: number; repaid: number }[] = [];

    for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('en-IN', { month: 'short' });
        months.push({ ym, label, lent: 0, repaid: 0 });
    }

    for (const r of records) {
        if (deriveLendingStatus(r) === 'cancelled') continue;
        const m = months.find((x) => r.lending_date.startsWith(x.ym));
        if (m) m.lent += Number(r.amount_lent || 0);
    }

    for (const rp of repayments) {
        const m = months.find((x) => rp.repayment_date.startsWith(x.ym));
        if (m) m.repaid += Number(rp.amount || 0);
    }

    const maxVal = Math.max(1, ...months.map((m) => Math.max(m.lent, m.repaid)));
    return months.map((m) => ({
        label: m.label,
        lent: m.lent,
        repaid: m.repaid,
        maxPctLent: m.lent > 0 ? Math.max(8, Math.round((m.lent / maxVal) * 100)) : 0,
        maxPctRepaid: m.repaid > 0 ? Math.max(8, Math.round((m.repaid / maxVal) * 100)) : 0,
    }));
}
