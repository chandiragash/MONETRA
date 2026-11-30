import { supabase } from './supabase';
import type { AccountKind } from '../utils/financialCalculations';

function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = (error.message || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
    );
}

/**
 * Safely adjusts a user's Cash or Bank account balance by `delta`.
 * Positive delta credits the account; negative delta debits it.
 */
export async function adjustUserAccountBalance(
    userId: string,
    accountType: AccountKind | null,
    delta: number
): Promise<void> {
    if (!accountType || delta === 0) return;

    const { data: existing, error } = await supabase
        .from('accounts')
        .select('id, balance')
        .eq('user_id', userId)
        .eq('account_type', accountType)
        .maybeSingle();

    if (error && isMissingRelation(error)) return;

    if (existing) {
        const nextBalance = Number(existing.balance || 0) + delta;
        await supabase
            .from('accounts')
            .update({ balance: nextBalance, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
            .eq('user_id', userId);
    } else {
        await supabase.from('accounts').insert({
            user_id: userId,
            account_type: accountType,
            balance: delta,
        });
    }
}
