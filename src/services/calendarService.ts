import { supabase } from './supabase';
import type { DashboardDataset } from '../utils/financialCalculations';

export type CalendarEventType =
    | 'income'
    | 'expense'
    | 'lending'
    | 'expected_lending_return'
    | 'borrowing_repayment'
    | 'savings_contribution'
    | 'custody_return'
    | 'custody_loan_repayment'
    | 'bill_reminder'
    | 'custom_reminder';

export interface CalendarEventRow {
    id: string;
    user_id: string;
    title: string;
    description: string | null;
    event_type: CalendarEventType;
    event_date: string;
    amount: number | null;
    is_completed: boolean;
    created_at: string;
}

export interface UnifiedCalendarEvent {
    id: string;
    sourceId: string;
    source: 'manual' | 'spendly' | 'lendly' | 'inflow' | 'saveora' | 'custody';
    title: string;
    description: string | null;
    eventType: CalendarEventType;
    eventDate: string;
    amount: number | null;
    isCompleted: boolean;
    editable: boolean;
}

export interface CalendarEventInput {
    title: string;
    description?: string;
    event_type: CalendarEventType;
    event_date: string;
    amount?: number | null;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
    );
}

export async function fetchCalendarEvents(userId: string): Promise<{
    events: CalendarEventRow[];
    tableMissing: boolean;
    error: string | null;
}> {
    const { data, error } = await supabase
        .from('calendar_events')
        .select('*')
        .eq('user_id', userId)
        .order('event_date', { ascending: true });

    if (error) {
        if (isMissingTableError(error)) {
            return { events: [], tableMissing: true, error: null };
        }
        return { events: [], tableMissing: false, error: error.message };
    }

    return {
        events: (data as CalendarEventRow[]) ?? [],
        tableMissing: false,
        error: null,
    };
}

export async function createCalendarEvent(
    userId: string,
    input: CalendarEventInput
): Promise<{ event: CalendarEventRow | null; error: string | null }> {
    const { data, error } = await supabase
        .from('calendar_events')
        .insert({
            user_id: userId,
            title: input.title.trim(),
            description: input.description?.trim() || null,
            event_type: input.event_type,
            event_date: input.event_date,
            amount: input.amount ?? null,
            is_completed: false,
        })
        .select()
        .single();

    if (error) {
        return { event: null, error: error.message };
    }
    return { event: data as CalendarEventRow, error: null };
}

export async function updateCalendarEvent(
    userId: string,
    eventId: string,
    input: CalendarEventInput
): Promise<{ event: CalendarEventRow | null; error: string | null }> {
    const { data, error } = await supabase
        .from('calendar_events')
        .update({
            title: input.title.trim(),
            description: input.description?.trim() || null,
            event_type: input.event_type,
            event_date: input.event_date,
            amount: input.amount ?? null,
        })
        .eq('id', eventId)
        .eq('user_id', userId)
        .select()
        .single();

    if (error) {
        return { event: null, error: error.message };
    }
    return { event: data as CalendarEventRow, error: null };
}

export async function toggleCalendarEventCompleted(
    userId: string,
    eventId: string,
    isCompleted: boolean
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('calendar_events')
        .update({ is_completed: isCompleted })
        .eq('id', eventId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export async function deleteCalendarEvent(
    userId: string,
    eventId: string
): Promise<{ error: string | null }> {
    const { error } = await supabase
        .from('calendar_events')
        .delete()
        .eq('id', eventId)
        .eq('user_id', userId);

    return { error: error ? error.message : null };
}

export function buildUnifiedCalendarEvents(
    manualEvents: CalendarEventRow[],
    dataset: DashboardDataset
): UnifiedCalendarEvent[] {
    const unified: UnifiedCalendarEvent[] = [];

    // 1. Manual calendar_events
    for (const ev of manualEvents) {
        unified.push({
            id: `manual-${ev.id}`,
            sourceId: ev.id,
            source: 'manual',
            title: ev.title,
            description: ev.description,
            eventType: ev.event_type,
            eventDate: ev.event_date.slice(0, 10),
            amount: ev.amount !== null ? Number(ev.amount) : null,
            isCompleted: ev.is_completed,
            editable: true,
        });
    }

    // 2. Existing transactions from Spendly / Inflow / Lendly / Saveora (read-only, never duplicated)
    for (const tx of dataset.transactions) {
        const txDate = (tx.transaction_date || '').slice(0, 10);
        if (!txDate) continue;

        let eventType: CalendarEventType;
        let source: UnifiedCalendarEvent['source'];

        switch (tx.type) {
            case 'income':
                eventType = 'income';
                source = 'inflow';
                break;
            case 'expense':
                eventType = 'expense';
                source = 'spendly';
                break;
            case 'lending':
                eventType = 'lending';
                source = 'lendly';
                break;
            case 'lending_repayment':
                eventType = 'expected_lending_return';
                source = 'inflow';
                break;
            case 'borrowing':
            case 'borrowing_repayment':
                eventType = 'borrowing_repayment';
                source = 'inflow';
                break;
            case 'savings_allocation':
            case 'savings_withdrawal':
                eventType = 'savings_contribution';
                source = 'saveora';
                break;
            default:
                eventType = 'custom_reminder';
                source = 'spendly';
                break;
        }

        unified.push({
            id: `tx-${tx.id}`,
            sourceId: tx.id,
            source,
            title: tx.title,
            description: `${tx.category} • ${tx.payment_method.toUpperCase()}`,
            eventType,
            eventDate: txDate,
            amount: Number(tx.amount || 0),
            isCompleted: true,
            editable: false,
        });

        if (tx.due_date) {
            unified.push({
                id: `tx-due-${tx.id}`,
                sourceId: tx.id,
                source,
                title: `Due: ${tx.title}`,
                description: `${tx.category} payment due`,
                eventType: 'bill_reminder',
                eventDate: tx.due_date.slice(0, 10),
                amount: Number(tx.amount || 0),
                isCompleted: false,
                editable: false,
            });
        }
    }

    // 3. Expected lending returns from Lendly
    for (const lend of dataset.lendings) {
        const pending = Number(lend.amount_lent || 0) - Number(lend.amount_repaid || 0);
        if (pending > 0 && lend.expected_return_date) {
            unified.push({
                id: `lend-ret-${lend.id}`,
                sourceId: lend.id,
                source: 'lendly',
                title: `Expected Return: ${lend.borrower_name}`,
                description: `Pending lending return from ${lend.borrower_name}`,
                eventType: 'expected_lending_return',
                eventDate: lend.expected_return_date.slice(0, 10),
                amount: pending,
                isCompleted: false,
                editable: false,
            });
        }
    }

    // 4. Savings goal target dates from Saveora
    for (const goal of dataset.savingsGoals) {
        const remaining = Number(goal.target_amount || 0) - Number(goal.saved_amount || 0);
        if (remaining > 0 && goal.target_date) {
            unified.push({
                id: `goal-due-${goal.id}`,
                sourceId: goal.id,
                source: 'saveora',
                title: `Goal Target: ${goal.goal_name}`,
                description: `Remaining ${remaining.toLocaleString('en-IN')} to reach goal`,
                eventType: 'savings_contribution',
                eventDate: goal.target_date.slice(0, 10),
                amount: remaining,
                isCompleted: Boolean(goal.completed),
                editable: false,
            });
        }
    }

    // 5. Custody expected collection & loan repayment reminders (read-only, never duplicates)
    const todayIso = new Date().toISOString().slice(0, 10);

    for (const ch of dataset.custodyHoldings ?? []) {
        if (ch.status === 'reversed' || ch.status === 'fully_returned') continue;
        const remaining = Math.max(
            0,
            Number(ch.original_amount || 0) - Number(ch.returned_amount || 0)
        );
        if (remaining > 0 && ch.expected_return_date) {
            const dIso = ch.expected_return_date.slice(0, 10);
            const overdue = dIso < todayIso;
            unified.push({
                id: `cust-hold-${ch.id}`,
                sourceId: ch.id,
                source: 'custody',
                title: `${overdue ? 'Overdue Return' : 'Return Held Money'}: ${ch.person_name || 'Owner'}`,
                description: `${ch.purpose ? `${ch.purpose} • ` : ''}Custody safekeeping remaining`,
                eventType: 'custody_return',
                eventDate: dIso,
                amount: remaining,
                isCompleted: false,
                editable: false,
            });
        }
    }

    for (const cl of dataset.custodyLoans ?? []) {
        if (cl.status === 'reversed' || cl.status === 'fully_repaid') continue;
        const remaining = Math.max(
            0,
            Number(cl.principal_amount || 0) - Number(cl.repaid_amount || 0)
        );
        if (remaining > 0 && cl.expected_repayment_date) {
            const dIso = cl.expected_repayment_date.slice(0, 10);
            const overdue = dIso < todayIso;
            unified.push({
                id: `cust-loan-${cl.id}`,
                sourceId: cl.id,
                source: 'custody',
                title: `${overdue ? 'Overdue Loan' : 'Repay Loan'}: ${cl.person_name || 'Lender'}`,
                description: `${cl.purpose ? `${cl.purpose} • ` : ''}Borrowed principal outstanding`,
                eventType: 'custody_loan_repayment',
                eventDate: dIso,
                amount: remaining,
                isCompleted: false,
                editable: false,
            });
        }
    }

    return unified.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
}
