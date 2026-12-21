/**
 * Vercel Serverless Function: Authenticated FinSight AI Financial Assistant.
 *
 * Security model:
 * - Requires a valid Supabase user JWT (`Authorization: Bearer <access_token>`).
 * - Verifies session via Supabase Auth `/auth/v1/user` and queries ONLY minimum
 *   required financial fields using the caller's own JWT so Postgres RLS enforces
 *   strict row ownership.
 * - Reads LLM API keys (`GEMINI_API_KEY` or `OPENAI_API_KEY`) strictly from server env.
 * - If no LLM API key is configured, returns HTTP 503 with `{ configured: false }`
 *   so the client smoothly falls back to its local real-data analytical responder.
 */

declare const process: { env?: Record<string, string | undefined> } | undefined;

interface MinimalReq {
    method?: string;
    headers?: Record<string, string | string[] | undefined>;
    body?: unknown;
}

interface MinimalRes {
    status: (code: number) => MinimalRes;
    json: (payload: unknown) => void;
    setHeader: (name: string, value: string) => void;
}

interface RequestBody {
    question?: string;
    currencySymbol?: string;
    history?: { role: 'user' | 'assistant'; text: string }[];
    summaryContext?: Record<string, unknown>;
}

const MAX_QUESTION_CHARS = 600;

function readHeader(
    headers: MinimalReq['headers'],
    key: string
): string {
    if (!headers) return '';
    const direct = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(direct)) return direct[0] ?? '';
    return typeof direct === 'string' ? direct : '';
}

function getEnv(name: string): string {
    return typeof process !== 'undefined' && process.env ? process.env[name] ?? '' : '';
}

async function fetchRlsTable<T>(
    supabaseUrl: string,
    anonKey: string,
    jwt: string,
    tableWithQuery: string
): Promise<T[]> {
    try {
        const resp = await fetch(`${supabaseUrl}/rest/v1/${tableWithQuery}`, {
            method: 'GET',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${jwt}`,
                Accept: 'application/json',
            },
        });
        if (!resp.ok) return [];
        const data = (await resp.json()) as unknown;
        return Array.isArray(data) ? (data as T[]) : [];
    } catch {
        return [];
    }
}

async function buildVerifiedRlsSnapshot(
    supabaseUrl: string,
    anonKey: string,
    jwt: string,
    userId: string
) {
    const uid = encodeURIComponent(userId);
    const [accounts, transactions, lendings, savingsGoals, custodyLoans, custodyHoldings] =
        await Promise.all([
            fetchRlsTable<{ account_type: string; balance: number }>(
                supabaseUrl,
                anonKey,
                jwt,
                `accounts?user_id=eq.${uid}&select=account_type,balance`
            ),
            fetchRlsTable<{
                type: string;
                category: string;
                amount: number;
                transaction_date: string;
            }>(
                supabaseUrl,
                anonKey,
                jwt,
                `transactions?user_id=eq.${uid}&select=type,category,amount,transaction_date&order=transaction_date.desc&limit=500`
            ),
            fetchRlsTable<{ amount_lent: number; amount_repaid: number; status?: string }>(
                supabaseUrl,
                anonKey,
                jwt,
                `lending_records?user_id=eq.${uid}&select=amount_lent,amount_repaid,status`
            ),
            fetchRlsTable<{
                goal_name: string;
                saved_amount: number;
                target_amount: number;
                status?: string;
            }>(
                supabaseUrl,
                anonKey,
                jwt,
                `savings_goals?user_id=eq.${uid}&select=goal_name,saved_amount,target_amount,status`
            ),
            fetchRlsTable<{
                principal_amount: number;
                repaid_amount: number;
                amount_spent: number;
                status?: string;
            }>(
                supabaseUrl,
                anonKey,
                jwt,
                `custody_loans?user_id=eq.${uid}&select=principal_amount,repaid_amount,amount_spent,status`
            ),
            fetchRlsTable<{ cash_held: number; bank_held: number; status?: string }>(
                supabaseUrl,
                anonKey,
                jwt,
                `custody_holdings?user_id=eq.${uid}&select=cash_held,bank_held,status`
            ),
        ]);

    const now = new Date();
    const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYm = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`;
    const curYr = String(now.getFullYear());

    const cashBalance = accounts
        .filter((a) => a.account_type === 'cash')
        .reduce((s, a) => s + Number(a.balance || 0), 0);
    const bankBalance = accounts
        .filter((a) => a.account_type === 'bank')
        .reduce((s, a) => s + Number(a.balance || 0), 0);
    const reservedSavings = savingsGoals
        .filter((g) => g.status !== 'cancelled')
        .reduce((s, g) => s + Number(g.saved_amount || 0), 0);

    let monthIncome = 0;
    let monthExpenses = 0;
    let prevMonthIncome = 0;
    let prevMonthExpenses = 0;
    let yearIncome = 0;
    let yearExpenses = 0;
    let yearSavings = 0;
    const catTotalsMonth = new Map<string, number>();

    for (const tx of transactions) {
        const d = (tx.transaction_date || '').slice(0, 10);
        const amt = Number(tx.amount || 0);
        if (tx.type === 'income') {
            if (d.startsWith(curYm)) monthIncome += amt;
            if (d.startsWith(prevYm)) prevMonthIncome += amt;
            if (d.startsWith(curYr)) yearIncome += amt;
        } else if (tx.type === 'expense') {
            if (d.startsWith(curYm)) {
                monthExpenses += amt;
                const c = tx.category || 'Other';
                catTotalsMonth.set(c, (catTotalsMonth.get(c) ?? 0) + amt);
            }
            if (d.startsWith(prevYm)) prevMonthExpenses += amt;
            if (d.startsWith(curYr)) yearExpenses += amt;
        } else if (tx.type === 'savings_allocation' && d.startsWith(curYr)) {
            yearSavings += amt;
        }
    }

    const moneyLentOutstanding = lendings
        .filter((l) => l.status !== 'cancelled')
        .reduce(
            (s, l) => s + Math.max(0, Number(l.amount_lent || 0) - Number(l.amount_repaid || 0)),
            0
        );
    const moneyBorrowedOutstanding = custodyLoans
        .filter((l) => l.status !== 'reversed')
        .reduce(
            (s, l) =>
                s + Math.max(0, Number(l.principal_amount || 0) - Number(l.repaid_amount || 0)),
            0
        );
    const custodyHeldSeparate = custodyHoldings
        .filter((h) => h.status !== 'reversed' && h.status !== 'fully_returned')
        .reduce((s, h) => s + Number(h.cash_held || 0) + Number(h.bank_held || 0), 0);

    return {
        currentMonth: curYm,
        previousMonth: prevYm,
        currentYear: curYr,
        cashBalance,
        bankBalance,
        totalMoney: cashBalance + bankBalance,
        reservedSavings,
        availableToSpend: Math.max(0, cashBalance + bankBalance - reservedSavings),
        custodyHeldSeparate,
        moneyLentOutstanding,
        moneyBorrowedOutstanding,
        thisMonth: {
            earnedIncome: monthIncome,
            expenses: monthExpenses,
            netCashFlow: monthIncome - monthExpenses,
            topCategories: Array.from(catTotalsMonth.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6)
                .map(([category, amount]) => ({ category, amount })),
        },
        lastMonth: {
            earnedIncome: prevMonthIncome,
            expenses: prevMonthExpenses,
        },
        thisYear: {
            earnedIncome: yearIncome,
            expenses: yearExpenses,
            savingsContributions: yearSavings,
        },
    };
}

export default async function handler(req: MinimalReq, res: MinimalRes) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }

    const authHeader = readHeader(req.headers, 'authorization');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }

    const supabaseUrl = (getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL')).replace(/\/+$/, '');
    const anonKey =
        getEnv('SUPABASE_ANON_KEY') ||
        getEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
        getEnv('VITE_SUPABASE_ANON_KEY');

    if (!supabaseUrl || !anonKey) {
        res.status(503).json({
            configured: false,
            error: 'Supabase environment variables are not configured on the server.',
        });
        return;
    }

    // Verify caller JWT strictly via Supabase Auth
    let userId: string;
    try {
        const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
            method: 'GET',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`,
            },
        });
        if (!userResp.ok) {
            res.status(401).json({ error: 'Invalid or expired Supabase session' });
            return;
        }
        const userPayload = (await userResp.json()) as { id?: string };
        if (!userPayload.id) {
            res.status(401).json({ error: 'Unable to verify authenticated user' });
            return;
        }
        userId = userPayload.id;
    } catch {
        res.status(502).json({ error: 'Failed to verify authentication session' });
        return;
    }

    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as RequestBody;
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > MAX_QUESTION_CHARS) {
        res.status(400).json({
            error: `Question must be between 1 and ${MAX_QUESTION_CHARS} characters.`,
        });
        return;
    }

    const geminiKey = getEnv('GEMINI_API_KEY');
    const openaiKey = getEnv('OPENAI_API_KEY');

    if (!geminiKey && !openaiKey) {
        res.status(503).json({
            configured: false,
            error: 'AI provider key is not configured on the server.',
        });
        return;
    }

    // Query RLS-protected tables directly with caller JWT so data cannot be spoofed
    const verifiedSnapshot = await buildVerifiedRlsSnapshot(
        supabaseUrl,
        anonKey,
        token,
        userId
    );
    const currencySymbol =
        typeof body.currencySymbol === 'string' && body.currencySymbol.length <= 6
            ? body.currencySymbol
            : '₹';

    const mergedContext = {
        currencySymbol,
        verifiedDatabaseSnapshot: verifiedSnapshot,
        additionalClientAnalytics:
            typeof body.summaryContext === 'object' && body.summaryContext !== null
                ? {
                      healthScore: body.summaryContext.healthScore,
                      predictions: body.summaryContext.predictions,
                      savingsGoals: body.summaryContext.savingsGoals,
                      monthlyBudgetLimit:
                          (body.summaryContext.thisMonth as Record<string, unknown> | undefined)
                              ?.monthlyBudgetLimit ?? 0,
                  }
                : undefined,
    };

    const systemInstruction = [
        'You are FinSight, the personal financial intelligence assistant inside MONETRA.',
        'STRICT RULES:',
        '1. Answer ONLY using numbers from the provided verified JSON financial snapshot. Never invent, extrapolate silently, or guess missing transactions.',
        '2. Always cite the exact time period (e.g., month or year) for every figure.',
        '3. Maintain strict MONETRA accounting separation: borrowed money is debt (never earned income); returned loan principal is not new earned income; Custody (Money Held for Others) belongs to others and is separate from personal assets; savings transfers are separate from expenses.',
        '4. Whenever giving forecasts, affordability projections, or monthly savings recommendations, clearly label them as estimates/projections, not guarantees.',
        '5. If the needed data is missing or zero, state that clearly and tell the user what to record.',
        `6. Format monetary figures clearly using currency symbol "${currencySymbol}". Keep responses concise, structured, and helpful.`,
    ].join('\n');

    const safeHistory = Array.isArray(body.history)
        ? body.history
              .slice(-4)
              .filter(
                  (m) =>
                      m &&
                      (m.role === 'user' || m.role === 'assistant') &&
                      typeof m.text === 'string'
              )
        : [];

    try {
        if (geminiKey) {
            const contents = [
                ...safeHistory.map((m) => ({
                    role: m.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: m.text.slice(0, 800) }],
                })),
                {
                    role: 'user',
                    parts: [
                        {
                            text: `Verified MONETRA Financial Snapshot:\n${JSON.stringify(mergedContext)}\n\nUser Question: ${question}`,
                        },
                    ],
                },
            ];

            const geminiResp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        systemInstruction: { parts: [{ text: systemInstruction }] },
                        contents,
                        generationConfig: {
                            temperature: 0.2,
                            maxOutputTokens: 600,
                        },
                    }),
                }
            );

            if (!geminiResp.ok) {
                res.status(502).json({
                    configured: true,
                    error: 'Upstream AI provider returned an error.',
                });
                return;
            }

            const geminiJson = (await geminiResp.json()) as {
                candidates?: { content?: { parts?: { text?: string }[] } }[];
            };
            const answer =
                geminiJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
            if (!answer) {
                res.status(502).json({ configured: true, error: 'Empty AI response.' });
                return;
            }

            res.status(200).json({
                answer,
                provider: 'gemini',
                mode: 'server-ai',
            });
            return;
        }

        // OpenAI server fallback if OPENAI_API_KEY is configured instead of GEMINI_API_KEY
        const openaiMessages = [
            { role: 'system', content: systemInstruction },
            ...safeHistory.map((m) => ({
                role: m.role,
                content: m.text.slice(0, 800),
            })),
            {
                role: 'user',
                content: `Verified MONETRA Financial Snapshot:\n${JSON.stringify(mergedContext)}\n\nUser Question: ${question}`,
            },
        ];

        const openaiResp = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${openaiKey}`,
            },
            body: JSON.stringify({
                model: 'gpt-4o-mini',
                messages: openaiMessages,
                temperature: 0.2,
                max_tokens: 600,
            }),
        });

        if (!openaiResp.ok) {
            res.status(502).json({
                configured: true,
                error: 'Upstream OpenAI provider returned an error.',
            });
            return;
        }

        const openaiJson = (await openaiResp.json()) as {
            choices?: { message?: { content?: string } }[];
        };
        const answer = openaiJson.choices?.[0]?.message?.content?.trim() ?? '';
        if (!answer) {
            res.status(502).json({ configured: true, error: 'Empty AI response.' });
            return;
        }

        res.status(200).json({
            answer,
            provider: 'openai',
            mode: 'server-ai',
        });
    } catch {
        res.status(502).json({
            configured: true,
            error: 'AI assistant request timed out or failed.',
        });
    }
}
