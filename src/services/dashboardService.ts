import { supabase } from './supabase';
import type {
    AccountRecord,
    CustodyHoldingRecord,
    CustodyLoanRecord,
    DashboardDataset,
    LendingRecord,
    SavingsGoalRecord,
    TransactionRecord,
} from '../utils/financialCalculations';

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
    );
}

async function fetchUserTable<T>(
    table: string,
    userId: string
): Promise<{ rows: T[]; error: string | null }> {
    const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('user_id', userId);

    if (error) {
        if (isMissingRelationError(error)) {
            return { rows: [], error: null };
        }
        return { rows: [], error: error.message };
    }

    return { rows: (data as T[]) ?? [], error: null };
}

export async function fetchDashboardDataset(userId: string): Promise<{
    dataset: DashboardDataset;
    error: string | null;
}> {
    const [
        accountsRes,
        transactionsRes,
        lendingsRes,
        goalsRes,
        custodyRes,
        loansRes,
        custPeopleRes,
    ] = await Promise.all([
        fetchUserTable<AccountRecord>('accounts', userId),
        fetchUserTable<TransactionRecord>('transactions', userId),
        fetchUserTable<LendingRecord>('lending_records', userId),
        fetchUserTable<SavingsGoalRecord>('savings_goals', userId),
        fetchUserTable<CustodyHoldingRecord>('custody_holdings', userId),
        fetchUserTable<CustodyLoanRecord>('custody_loans', userId),
        fetchUserTable<{ id: string; name: string }>('custody_people', userId),
    ]);

    const firstError =
        accountsRes.error ||
        transactionsRes.error ||
        lendingsRes.error ||
        goalsRes.error ||
        custodyRes.error ||
        loansRes.error ||
        custPeopleRes.error ||
        null;

    const peopleMap = new Map(custPeopleRes.rows.map((p) => [p.id, p.name]));

    return {
        dataset: {
            accounts: accountsRes.rows,
            transactions: transactionsRes.rows,
            lendings: lendingsRes.rows,
            savingsGoals: goalsRes.rows,
            custodyHoldings: custodyRes.rows.map((h) => ({
                ...h,
                person_name: peopleMap.get(h.person_id),
            })),
            custodyLoans: loansRes.rows.map((l) => ({
                ...l,
                person_name: peopleMap.get(l.person_id),
            })),
        },
        error: firstError,
    };
}
