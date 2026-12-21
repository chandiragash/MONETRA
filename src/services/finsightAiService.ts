import { loadCachedPreferences } from './settingsService';
import { supabase } from './supabase';
import {
    formatMonthLongLabel,
    safePercentChange,
    type FinSightAiContextSnapshot,
} from '../utils/finsightAnalytics';
import { formatCurrency } from '../utils/financialCalculations';

export interface FinSightChatMessage {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    timestamp: string;
    sourceMode?: 'server-ai' | 'local-engine';
    periodCited?: string;
    containsEstimate?: boolean;
}

export const SUGGESTED_FINSIGHT_QUESTIONS: string[] = [
    'How much did I spend this month?',
    'Which category has the highest expenses?',
    'How much did I save this year?',
    'How much money do I owe?',
    'How much money do others owe me?',
    'Compare my expenses with last month.',
    'Am I spending more than I earn?',
    'Can I afford a laptop worth ₹40,000?',
    'How much should I save every month?',
    'What are my biggest financial problems?',
];

function extractRequestedAmount(question: string): number | null {
    // Match patterns like ₹40,000, Rs 40000, 40k, 1.5L, $500, or plain numbers >= 100
    const kMatch = question.match(/(?:₹|rs\.?|inr|\$)?\s*(\d+(?:\.\d+)?)\s*k\b/i);
    if (kMatch) {
        const val = Number(kMatch[1]) * 1000;
        if (Number.isFinite(val) && val > 0) return Math.round(val);
    }

    const numMatch = question.match(/(?:₹|rs\.?|inr|\$|€|£)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)/i);
    if (numMatch) {
        const clean = Number(numMatch[1].replace(/,/g, ''));
        if (Number.isFinite(clean) && clean > 0) return clean;
    }

    return null;
}

/**
 * Deterministic real-data analyzer used when server LLM keys are unavailable or
 * running offline. Never invents values and strictly reports source periods.
 */
export function answerFinancialQuestionLocally(
    rawQuestion: string,
    ctx: FinSightAiContextSnapshot,
    moneyFmt: (amt: number) => string = formatCurrency
): {
    answer: string;
    periodCited: string;
    containsEstimate: boolean;
} {
    const q = rawQuestion.trim().toLowerCase();
    const curMonthName = formatMonthLongLabel(ctx.thisMonth.month);
    const prevMonthName = formatMonthLongLabel(ctx.lastMonth.month);

    // 1. Affordability question (e.g., "Can I afford a laptop worth ₹40,000?")
    if (/\b(afford|buy|purchase|spend on)\b/i.test(q)) {
        const targetAmount = extractRequestedAmount(rawQuestion);
        if (!targetAmount) {
            return {
                answer: `Right now, your Available to Spend balance (Total Money minus Reserved Savings) is ${moneyFmt(ctx.balances.availableToSpend)} across Cash (${moneyFmt(ctx.balances.cashBalance)}) and Bank (${moneyFmt(ctx.balances.bankBalance)}). Share a specific purchase amount (for example, "Can I afford ₹40,000?") so I can calculate exact feasibility.`,
                periodCited: `As of ${curMonthName}`,
                containsEstimate: true,
            };
        }

        const avail = ctx.balances.availableToSpend;
        const afterPurchaseAvail = avail - targetAmount;
        const netAfterDebt = ctx.balances.netPersonalMoney;
        const monthlySurplus = ctx.thisMonth.earnedIncome - ctx.thisMonth.expenses;

        const lines: string[] = [];
        if (avail >= targetAmount) {
            lines.push(
                `Yes — based strictly on your current Available to Spend balance of ${moneyFmt(avail)} (Total Money ${moneyFmt(ctx.balances.totalMoney)} minus Reserved Savings ${moneyFmt(ctx.balances.reservedSavings)}), you can cover ${moneyFmt(targetAmount)} without touching reserved savings.`
            );
            lines.push(
                `• Remaining Available to Spend after purchase (estimate): ${moneyFmt(afterPurchaseAvail)}.`
            );
        } else {
            const shortfall = targetAmount - avail;
            lines.push(
                `Not comfortably right now from Available to Spend alone. Your Available to Spend is ${moneyFmt(avail)}, leaving a shortfall of ${moneyFmt(shortfall)} for a ${moneyFmt(targetAmount)} purchase without drawing down your Reserved Savings (${moneyFmt(ctx.balances.reservedSavings)}).`
            );
            if (monthlySurplus > 0) {
                const estMonths = Math.ceil(shortfall / monthlySurplus);
                lines.push(
                    `• Estimate: At ${curMonthName}'s current net surplus pace (${moneyFmt(monthlySurplus)}/month), saving the shortfall could take roughly ${estMonths} month(s).`
                );
            }
        }

        if (ctx.lendingAndBorrowing.moneyYouOweBorrowed > 0) {
            lines.push(
                `• Important debt note: You also have ${moneyFmt(ctx.lendingAndBorrowing.moneyYouOweBorrowed)} in borrowed money outstanding, making your Net Personal Money ${moneyFmt(netAfterDebt)}.`
            );
        }
        if (ctx.balances.moneyHeldForOthersSeparate > 0) {
            lines.push(
                `• Custody excluded: ${moneyFmt(ctx.balances.moneyHeldForOthersSeparate)} held for others is kept strictly excluded from your affordability.`
            );
        }
        lines.push('Note: Affordability projections are estimates, not guarantees.');

        return {
            answer: lines.join('\n'),
            periodCited: `Balances as of today • Surplus benchmark from ${curMonthName}`,
            containsEstimate: true,
        };
    }

    // 2. Compare expenses / cash flow with last month
    if (/\b(compare|comparison|last month|previous month|vs)\b/i.test(q)) {
        const expDiff = ctx.thisMonth.expenses - ctx.lastMonth.expenses;
        const expPct = safePercentChange(ctx.thisMonth.expenses, ctx.lastMonth.expenses);
        const incPct = safePercentChange(ctx.thisMonth.earnedIncome, ctx.lastMonth.earnedIncome);

        const lines: string[] = [
            `Comparison between ${curMonthName} and ${prevMonthName}:`,
            `• Expenses: ${moneyFmt(ctx.thisMonth.expenses)} (${curMonthName}) vs ${moneyFmt(ctx.lastMonth.expenses)} (${prevMonthName}) — ${expDiff >= 0 ? `+${moneyFmt(expDiff)}` : `-${moneyFmt(Math.abs(expDiff))}`}${expPct !== null ? ` (${expPct >= 0 ? '+' : ''}${expPct}%)` : ' (no percentage change from zero baseline)'}.`,
            `• Earned Income: ${moneyFmt(ctx.thisMonth.earnedIncome)} vs ${moneyFmt(ctx.lastMonth.earnedIncome)}${incPct !== null ? ` (${incPct >= 0 ? '+' : ''}${incPct}%)` : ''}.`,
            `• Net Cash Flow: ${moneyFmt(ctx.thisMonth.netCashFlow)} vs ${moneyFmt(ctx.lastMonth.netCashFlow)}.`,
            `• Savings Contributions: ${moneyFmt(ctx.thisMonth.savingsContributions)} vs ${moneyFmt(ctx.lastMonth.savingsContributions)}.`,
        ];

        return {
            answer: lines.join('\n'),
            periodCited: `${curMonthName} vs ${prevMonthName}`,
            containsEstimate: false,
        };
    }

    // 3. Highest expense category / spending breakdown
    if (/\b(category|categories|highest|most|top spend)\b/i.test(q)) {
        const list =
            ctx.topExpenseCategoriesThisMonth.length > 0
                ? ctx.topExpenseCategoriesThisMonth
                : ctx.topExpenseCategoriesAllTime;
        const scopeLabel =
            ctx.topExpenseCategoriesThisMonth.length > 0 ? curMonthName : 'Recorded History';

        if (list.length === 0) {
            return {
                answer: 'No Spendly expense records are available yet to determine a highest-spending category. Add expenses in Spendly to view category breakdowns.',
                periodCited: curMonthName,
                containsEstimate: false,
            };
        }

        const top = list[0];
        const runnersUp = list
            .slice(1, 4)
            .map((c) => `${c.category}: ${moneyFmt(c.amount)} (${c.percentage}%)`)
            .join(' • ');

        return {
            answer: [
                `In ${scopeLabel}, ${top.category} has your highest expenses at ${moneyFmt(top.amount)} (${top.percentage}% of period spending).`,
                runnersUp ? `Next highest categories: ${runnersUp}.` : '',
            ]
                .filter(Boolean)
                .join('\n'),
            periodCited: scopeLabel,
            containsEstimate: false,
        };
    }

    // 4. Borrowing / "How much money do I owe?"
    if (/\b(owe\b|borrowed|debt|loan|repay)\b/i.test(q) && !/\bowe me\b/i.test(q)) {
        const owed = ctx.lendingAndBorrowing.moneyYouOweBorrowed;
        const held = ctx.balances.moneyHeldForOthersSeparate;
        const lines: string[] = [];

        if (owed === 0 && held === 0) {
            lines.push(`You currently have ${moneyFmt(0)} in outstanding borrowed debt and ${moneyFmt(0)} in Custody held for others.`);
        } else {
            lines.push(
                `• Money Borrowed Outstanding: ${moneyFmt(owed)} across ${ctx.lendingAndBorrowing.activeLoansCount} active loan(s) (with ${moneyFmt(ctx.lendingAndBorrowing.borrowedFundsSpent)} tracked as spent from borrowed funds).`
            );
            if (held > 0) {
                lines.push(
                    `• Separate Safekeeping (Custody Held for Others): ${moneyFmt(held)} — this belongs to other people and is excluded from your personal cash, income, and net personal balance.`
                );
            }
        }

        return {
            answer: lines.join('\n'),
            periodCited: 'Current open Custody & borrowing records',
            containsEstimate: false,
        };
    }

    // 5. Lending / "How much money do others owe me?"
    if (/\b(others owe me|owe me|lent|lendly|borrowers)\b/i.test(q)) {
        const pending = ctx.lendingAndBorrowing.moneyOthersOweYou;
        if (pending <= 0) {
            return {
                answer: `Others currently owe you ${moneyFmt(0)} across active Lendly records.`,
                periodCited: 'Current active Lendly records',
                containsEstimate: false,
            };
        }
        return {
            answer: `Others currently owe you ${moneyFmt(pending)} across ${ctx.lendingAndBorrowing.activeBorrowersCount} active borrower(s) in Lendly. Remember: when they repay principal, MONETRA classifies it as a Lending Repayment rather than new earned income.`,
            periodCited: 'Current active Lendly records',
            containsEstimate: false,
        };
    }

    // 6. Spending more than earning check
    if (/\b(more than i earn|overspend|earn vs spend|spending more|within income)\b/i.test(q)) {
        const inc = ctx.thisMonth.earnedIncome;
        const exp = ctx.thisMonth.expenses;
        if (inc === 0 && exp === 0) {
            return {
                answer: `No earned income or expenses have been recorded in ${curMonthName} yet. For ${ctx.thisYear.year} so far, earned income is ${moneyFmt(ctx.thisYear.earnedIncome)} and expenses are ${moneyFmt(ctx.thisYear.expenses)}.`,
                periodCited: `${curMonthName} & Year ${ctx.thisYear.year}`,
                containsEstimate: false,
            };
        }
        const net = inc - exp;
        const verdict =
            net < 0
                ? `Yes — in ${curMonthName}, your expenses (${moneyFmt(exp)}) exceed your earned income (${moneyFmt(inc)}) by ${moneyFmt(Math.abs(net))}.`
                : inc === 0
                  ? `You have recorded ${moneyFmt(exp)} in expenses during ${curMonthName} with ${moneyFmt(0)} earned income recorded this month.`
                  : `No — in ${curMonthName}, your expenses (${moneyFmt(exp)}) remain within your earned income (${moneyFmt(inc)}), leaving a positive net cash flow of ${moneyFmt(net)}.`;

        return {
            answer: `${verdict}\n(Calculation counts strictly Inflow earned income vs Spendly expenses; borrowed funds and loan repayments are excluded.)`,
            periodCited: curMonthName,
            containsEstimate: false,
        };
    }

    // 7. Savings this year / overall savings / goal summary
    if (/\b(save|saved|savings|goal)\b/i.test(q) && !/\bhow much should i save\b/i.test(q)) {
        const netYear = ctx.thisYear.savingsContributions - ctx.thisYear.savingsWithdrawals;
        const goalLine =
            ctx.savingsGoals.length > 0
                ? `Active goals (${ctx.savingsGoals.length}): ${ctx.savingsGoals
                      .slice(0, 3)
                      .map((g) => `${g.name} (${g.progressPct}%)`)
                      .join(', ')}.`
                : 'No Saveora savings goals created yet.';
        return {
            answer: [
                `In ${ctx.thisYear.year}, you contributed ${moneyFmt(ctx.thisYear.savingsContributions)} to savings goals and withdrew ${moneyFmt(ctx.thisYear.savingsWithdrawals)} (net ${moneyFmt(netYear)} added this year).`,
                `• Current Total Reserved Savings: ${moneyFmt(ctx.balances.reservedSavings)}.`,
                `• ${goalLine}`,
            ].join('\n'),
            periodCited: `Year ${ctx.thisYear.year}`,
            containsEstimate: false,
        };
    }

    // 8. How much should I save every month?
    if (/\b(should i save|save every month|monthly savings|recommend)\b/i.test(q)) {
        const target = ctx.suggestedSafeMonthlySavings;
        const currentSurplus = ctx.thisMonth.earnedIncome - ctx.thisMonth.expenses;
        if (target <= 0) {
            return {
                answer: 'Not enough earned income history is available yet to suggest a specific monthly savings target. Record Inflow earned income to establish a reliable baseline.',
                periodCited: 'Last 6 Months Earned Income',
                containsEstimate: true,
            };
        }

        const lines = [
            `Estimate based on your active earned income history: aiming for ~20% gives a suggested monthly savings target of around ${moneyFmt(target)}/month.`,
            `• In ${curMonthName}, your current earned income minus expenses is ${moneyFmt(currentSurplus)}, and you have already saved ${moneyFmt(ctx.thisMonth.savingsContributions)} this month.`,
        ];
        if (currentSurplus < target && currentSurplus > 0) {
            lines.push(
                `• Practical step (estimate): Starting with ${moneyFmt(Math.round(currentSurplus * 0.75))}/month fits comfortably inside this month's net cash flow while trimming discretionary categories helps reach the full 20% mark.`
            );
        }
        lines.push('Note: Recommended targets are general guidelines, not financial guarantees.');
        return {
            answer: lines.join('\n'),
            periodCited: `${curMonthName} & Last 6 Months Average`,
            containsEstimate: true,
        };
    }

    // 9. Biggest financial problems / health / insights / forecasts
    if (/\b(problem|problems|issue|weakness|health|score|improve|risk|forecast|predict)\b/i.test(q)) {
        const issues: string[] = [];
        if (ctx.thisMonth.expenses > ctx.thisMonth.earnedIncome && ctx.thisMonth.earnedIncome > 0) {
            issues.push(
                `• Cash flow deficit in ${curMonthName}: Expenses (${moneyFmt(ctx.thisMonth.expenses)}) exceed earned income (${moneyFmt(ctx.thisMonth.earnedIncome)}).`
            );
        }
        if (
            ctx.thisMonth.monthlyBudgetLimit > 0 &&
            ctx.thisMonth.expenses > ctx.thisMonth.monthlyBudgetLimit
        ) {
            issues.push(
                `• Over monthly budget: Spent ${moneyFmt(ctx.thisMonth.expenses)} vs limit ${moneyFmt(ctx.thisMonth.monthlyBudgetLimit)}.`
            );
        }
        if (ctx.lendingAndBorrowing.moneyYouOweBorrowed > 0) {
            issues.push(
                `• Active borrowed debt: ${moneyFmt(ctx.lendingAndBorrowing.moneyYouOweBorrowed)} outstanding across ${ctx.lendingAndBorrowing.activeLoansCount} loan(s).`
            );
        }
        if (ctx.lendingAndBorrowing.overdueLoansOrReturnsCount > 0) {
            issues.push(
                `• Overdue obligations/collections: ${ctx.lendingAndBorrowing.overdueLoansOrReturnsCount} overdue item(s) need attention.`
            );
        }
        if (ctx.thisMonth.earnedIncome > 0 && ctx.thisMonth.savingsContributions === 0) {
            issues.push(`• Zero new savings contributions recorded in ${curMonthName} so far.`);
        }
        if (ctx.topExpenseCategoriesThisMonth[0]?.percentage >= 45) {
            const top = ctx.topExpenseCategoriesThisMonth[0];
            issues.push(
                `• Heavy spending concentration: ${top.category} consumes ${top.percentage}% of ${curMonthName} expenses.`
            );
        }

        const header =
            ctx.healthScore.status === 'ready'
                ? `Current MONETRA Health Score: ${ctx.healthScore.score}/100 (${ctx.healthScore.bandLabel}).`
                : 'Health Score: Not enough data yet.';
        const body =
            issues.length > 0
                ? `Key areas detected from your records:\n${issues.join('\n')}`
                : 'No major overspending, budget breach, or overdue alerts were detected in your current records. Continue building your emergency savings runway.';
        const predLine =
            ctx.predictions.hasSufficientHistory && ctx.predictions.projectedNextMonthExpenses !== null
                ? `\nForecast (Estimate): Next month expenses projected near ${moneyFmt(ctx.predictions.projectedNextMonthExpenses)} with ${ctx.predictions.cashShortageRiskLevel} cash shortage risk.`
                : '';

        return {
            answer: `${header}\n${body}${predLine}`,
            periodCited: `${curMonthName} & Historical Trend`,
            containsEstimate: Boolean(predLine),
        };
    }

    // 10. Specific month/year spending check (default fallback for expense / spend queries)
    if (/\b(spend|spent|expense|expenses|this month)\b/i.test(q)) {
        const isYear = /\b(this year|year)\b/i.test(q);
        const amount = isYear ? ctx.thisYear.expenses : ctx.thisMonth.expenses;
        const inc = isYear ? ctx.thisYear.earnedIncome : ctx.thisMonth.earnedIncome;
        const periodLabel = isYear ? `Year ${ctx.thisYear.year}` : curMonthName;
        const topCat = ctx.topExpenseCategoriesThisMonth[0];

        const extra =
            !isYear && ctx.thisMonth.monthlyBudgetLimit > 0
                ? ` (Budget limit: ${moneyFmt(ctx.thisMonth.monthlyBudgetLimit)})`
                : '';
        const catNote =
            !isYear && topCat
                ? `\n• Highest category in ${curMonthName}: ${topCat.category} (${moneyFmt(topCat.amount)}).`
                : '';

        return {
            answer: `You spent ${moneyFmt(amount)} in ${periodLabel}${extra}, compared with ${moneyFmt(inc)} in earned income.${catNote}`,
            periodCited: periodLabel,
            containsEstimate: false,
        };
    }

    // General informative financial snapshot if question isn't matched tightly
    return {
        answer: [
            `Here is your verified MONETRA summary for ${curMonthName}:`,
            `• Earned Income: ${moneyFmt(ctx.thisMonth.earnedIncome)} | Expenses: ${moneyFmt(ctx.thisMonth.expenses)} | Net Cash Flow: ${moneyFmt(ctx.thisMonth.netCashFlow)}.`,
            `• Available to Spend: ${moneyFmt(ctx.balances.availableToSpend)} | Reserved Savings: ${moneyFmt(ctx.balances.reservedSavings)}.`,
            `• Lent Outstanding: ${moneyFmt(ctx.lendingAndBorrowing.moneyOthersOweYou)} | Borrowed Outstanding: ${moneyFmt(ctx.lendingAndBorrowing.moneyYouOweBorrowed)}.`,
            'Try asking about monthly spending, top category, savings this year, debt, lending, month-over-month comparison, or affordability of a specific amount.',
        ].join('\n'),
        periodCited: curMonthName,
        containsEstimate: false,
    };
}

export async function askFinSightAssistant(
    question: string,
    context: FinSightAiContextSnapshot,
    history: FinSightChatMessage[]
): Promise<{
    answer: string;
    sourceMode: 'server-ai' | 'local-engine';
    periodCited?: string;
    containsEstimate?: boolean;
}> {
    const trimmed = question.trim();
    const prefs = loadCachedPreferences();

    // First attempt authenticated server-side AI endpoint (/api/finsight-assistant)
    try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;

        if (token) {
            const resp = await fetch('/api/finsight-assistant', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    question: trimmed,
                    currencySymbol: prefs.currency_symbol || '₹',
                    history: history.slice(-4).map((m) => ({
                        role: m.role,
                        text: m.text,
                    })),
                    summaryContext: context,
                }),
            });

            if (resp.ok) {
                const json = (await resp.json()) as {
                    answer?: string;
                    mode?: 'server-ai';
                };
                if (json.answer && json.answer.trim()) {
                    return {
                        answer: json.answer.trim(),
                        sourceMode: 'server-ai',
                    };
                }
            }
        }
    } catch {
        // Gracefully fall back to deterministic real-data analytical engine below
    }

    const local = answerFinancialQuestionLocally(trimmed, context, formatCurrency);
    return {
        answer: local.answer,
        sourceMode: 'local-engine',
        periodCited: local.periodCited,
        containsEstimate: local.containsEstimate,
    };
}
