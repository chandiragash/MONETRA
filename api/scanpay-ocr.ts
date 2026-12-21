/**
 * Vercel Serverless Function: Authenticated Receipt OCR & Extraction for Spendly ScanPay.
 *
 * Security & privacy:
 * - Requires a valid Supabase user JWT (`Authorization: Bearer <access_token>`).
 * - Validates session via Supabase Auth `/auth/v1/user`.
 * - Reads OCR API keys strictly from server environment variables (`GEMINI_API_KEY`,
 *   `OPENAI_API_KEY`, or `OCR_SPACE_API_KEY`) — NEVER exposed to frontend.
 * - Strictly validates file MIME type (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`)
 *   and payload size (`<= 5 MB` decoded).
 * - Never fabricates missing values or pretends OCR is active when unconfigured: returns HTTP 503
 *   `{ configured: false }` so UI switches cleanly to manual entry / retry.
 */

import {
    parseIndianReceiptText,
    suggestSpendlyCategory,
    normalizeReceiptDate,
    type FieldConfidence,
    type ScanPayExtractedItem,
    type ScanPayExtractionResult,
} from '../src/utils/scanpayParser';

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

interface OcrRequestBody {
    base64Data?: string;
    mimeType?: string;
    fileName?: string;
    availableCategories?: string[];
}

const ALLOWED_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
]);

const MAX_DECODED_BYTES = 5 * 1024 * 1024; // 5 MB

function getEnv(name: string): string {
    return typeof process !== 'undefined' && process.env ? process.env[name] ?? '' : '';
}

function readHeader(headers: MinimalReq['headers'], key: string): string {
    if (!headers) return '';
    const v = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(v)) return v[0] ?? '';
    return typeof v === 'string' ? v : '';
}

function toConf(val: unknown, fallbackPresent: boolean): FieldConfidence {
    if (val === 'high' || val === 'medium' || val === 'low' || val === 'missing') {
        return val;
    }
    return fallbackPresent ? 'medium' : 'missing';
}

function toNumOrNull(val: unknown): number | null {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n * 100) / 100;
}

function normalizeStructuredVisionJson(
    raw: Record<string, unknown>,
    availableCategories: string[],
    provider: string
): ScanPayExtractionResult {
    const merchantName =
        typeof raw.merchant_name === 'string' ? raw.merchant_name.trim() : '';
    const totalAmount = toNumOrNull(raw.total_amount);
    const receiptDateRaw =
        typeof raw.receipt_date === 'string' ? raw.receipt_date.trim() : '';
    const receiptDate = receiptDateRaw ? normalizeReceiptDate(receiptDateRaw) : '';
    const receiptNumber =
        typeof raw.receipt_number === 'string' ? raw.receipt_number.trim() : '';
    const subtotal = toNumOrNull(raw.subtotal);
    const taxAmount = toNumOrNull(raw.tax_amount);

    const rawMethod =
        typeof raw.payment_method === 'string' ? raw.payment_method.toLowerCase().trim() : '';
    const validMethods = new Set([
        'cash',
        'upi',
        'debit_card',
        'credit_card',
        'bank_transfer',
        'other',
    ]);
    const paymentMethodHint = validMethods.has(rawMethod)
        ? (rawMethod as ScanPayExtractionResult['paymentMethodHint'])
        : null;

    const items: ScanPayExtractedItem[] = Array.isArray(raw.items)
        ? raw.items
              .filter((x) => x && typeof x === 'object')
              .slice(0, 40)
              .map((it) => {
                  const row = it as Record<string, unknown>;
                  return {
                      name: typeof row.name === 'string' ? row.name.trim() : '',
                      quantity: toNumOrNull(row.quantity),
                      unitPrice: toNumOrNull(row.unit_price),
                      totalPrice: toNumOrNull(row.total_price),
                  };
              })
              .filter((it) => Boolean(it.name))
        : [];

    const rawNotes = typeof raw.raw_summary === 'string' ? raw.raw_summary : '';
    const suggestedCategory = suggestSpendlyCategory(
        merchantName,
        rawNotes,
        items,
        availableCategories
    );

    const confObj =
        typeof raw.confidence === 'object' && raw.confidence !== null
            ? (raw.confidence as Record<string, unknown>)
            : {};

    const confidence = {
        merchantName: toConf(confObj.merchant_name, Boolean(merchantName)),
        totalAmount: toConf(confObj.total_amount, totalAmount !== null),
        receiptDate: toConf(confObj.receipt_date, Boolean(receiptDate)),
        receiptNumber: toConf(confObj.receipt_number, Boolean(receiptNumber)),
        subtotal: toConf(confObj.subtotal, subtotal !== null),
        taxAmount: toConf(confObj.tax_amount, taxAmount !== null),
        paymentMethod: toConf(confObj.payment_method, Boolean(paymentMethodHint)),
        categorySuggestion: suggestedCategory.confidence,
    };

    const uncertainFields: string[] = [];
    if (confidence.merchantName === 'low' || confidence.merchantName === 'missing') {
        uncertainFields.push('Merchant Name');
    }
    if (confidence.totalAmount === 'low' || confidence.totalAmount === 'missing') {
        uncertainFields.push('Total Amount');
    }
    if (confidence.receiptDate === 'low' || confidence.receiptDate === 'missing') {
        uncertainFields.push('Receipt Date');
    }

    const warnings: string[] = [];
    if (raw.is_unreadable === true) {
        warnings.push(
            'The receipt image appears blurry or partially unreadable. Please review all fields carefully.'
        );
    }

    return {
        merchantName,
        totalAmount,
        receiptDate,
        receiptNumber,
        subtotal,
        taxAmount,
        items,
        paymentMethodHint,
        suggestedCategory,
        confidence,
        uncertainFields,
        ocrProvider: provider,
        warnings,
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
            error: 'Supabase authentication settings are not configured on the server.',
        });
        return;
    }

    try {
        const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
            method: 'GET',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`,
            },
        });
        if (!userResp.ok) {
            res.status(401).json({ error: 'Invalid or expired user session' });
            return;
        }
    } catch {
        res.status(502).json({ error: 'Failed to verify authentication session' });
        return;
    }

    const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as OcrRequestBody;
    const rawBase64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase().trim() : '';
    const availableCategories = Array.isArray(body.availableCategories)
        ? body.availableCategories.filter((c): c is string => typeof c === 'string' && c.length <= 48)
        : [
              'Food & Dining',
              'Groceries',
              'Transportation',
              'Travel',
              'Shopping',
              'Education',
              'Bills & Utilities',
              'Rent',
              'Healthcare',
              'Entertainment',
              'Personal Care',
              'Other',
          ];

    if (!ALLOWED_MIMES.has(mimeType)) {
        res.status(400).json({
            error: 'Unsupported receipt MIME type. Allowed: image/jpeg, image/png, image/webp, application/pdf.',
        });
        return;
    }

    const approxDecodedBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (!cleanBase64 || approxDecodedBytes > MAX_DECODED_BYTES) {
        res.status(400).json({
            error: 'Receipt file missing or exceeds 5 MB maximum upload limit.',
        });
        return;
    }

    const geminiKey = getEnv('GEMINI_API_KEY');
    const openaiKey = getEnv('OPENAI_API_KEY');
    const ocrSpaceKey = getEnv('OCR_SPACE_API_KEY');

    if (!geminiKey && !openaiKey && !ocrSpaceKey) {
        res.status(503).json({
            configured: false,
            error: 'No server OCR provider key is configured (GEMINI_API_KEY, OPENAI_API_KEY, or OCR_SPACE_API_KEY). Upload succeeded cleanly; please enter receipt details manually or configure a key.',
        });
        return;
    }

    const extractionPrompt = [
        'Extract receipt / Indian GST invoice details strictly from this document and return valid JSON ONLY matching this exact schema:',
        '{',
        '  "merchant_name": string | null,',
        '  "total_amount": number | null,',
        '  "receipt_date": "YYYY-MM-DD" | null,',
        '  "receipt_number": string | null,',
        '  "subtotal": number | null,',
        '  "tax_amount": number | null,',
        '  "payment_method": "cash" | "upi" | "debit_card" | "credit_card" | "bank_transfer" | "other" | null,',
        '  "items": [{"name": string, "quantity": number | null, "unit_price": number | null, "total_price": number | null}],',
        '  "raw_summary": string,',
        '  "is_unreadable": boolean,',
        '  "confidence": {',
        '    "merchant_name": "high" | "medium" | "low" | "missing",',
        '    "total_amount": "high" | "medium" | "low" | "missing",',
        '    "receipt_date": "high" | "medium" | "low" | "missing",',
        '    "receipt_number": "high" | "medium" | "low" | "missing",',
        '    "subtotal": "high" | "medium" | "low" | "missing",',
        '    "tax_amount": "high" | "medium" | "low" | "missing",',
        '    "payment_method": "high" | "medium" | "low" | "missing"',
        '  }',
        '}',
        'RULES: Never invent missing fields; use null if unreadable or absent. Sum CGST+SGST/IGST into tax_amount when itemized. Handle Indian rupees (₹ / Rs / INR) and DD/MM/YYYY dates accurately.',
    ].join('\n');

    try {
        // Provider 1: Google Gemini Vision (supports JPG, PNG, WebP, AND PDF natively)
        if (geminiKey) {
            const resp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [
                            {
                                role: 'user',
                                parts: [
                                    { text: extractionPrompt },
                                    {
                                        inlineData: {
                                            mimeType,
                                            data: cleanBase64,
                                        },
                                    },
                                ],
                            },
                        ],
                        generationConfig: {
                            temperature: 0,
                            responseMimeType: 'application/json',
                        },
                    }),
                }
            );

            if (!resp.ok) {
                res.status(502).json({
                    configured: true,
                    error: 'OCR vision service returned an error while reading this receipt.',
                });
                return;
            }

            const payload = (await resp.json()) as {
                candidates?: { content?: { parts?: { text?: string }[] } }[];
            };
            const textOut = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
            const parsed = JSON.parse(textOut) as Record<string, unknown>;
            const normalized = normalizeStructuredVisionJson(
                parsed,
                availableCategories,
                'gemini-vision'
            );
            res.status(200).json({ extraction: normalized });
            return;
        }

        // Provider 2: OpenAI Vision (supports images; PDF rejected gracefully if only OpenAI configured)
        if (openaiKey && mimeType !== 'application/pdf') {
            const resp = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${openaiKey}`,
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    response_format: { type: 'json_object' },
                    temperature: 0,
                    messages: [
                        {
                            role: 'user',
                            content: [
                                { type: 'text', text: extractionPrompt },
                                {
                                    type: 'image_url',
                                    image_url: { url: `data:${mimeType};base64,${cleanBase64}` },
                                },
                            ],
                        },
                    ],
                }),
            });

            if (!resp.ok) {
                res.status(502).json({
                    configured: true,
                    error: 'OpenAI receipt reader returned an error.',
                });
                return;
            }

            const payload = (await resp.json()) as {
                choices?: { message?: { content?: string } }[];
            };
            const textOut = payload.choices?.[0]?.message?.content ?? '';
            const parsed = JSON.parse(textOut) as Record<string, unknown>;
            const normalized = normalizeStructuredVisionJson(
                parsed,
                availableCategories,
                'openai-vision'
            );
            res.status(200).json({ extraction: normalized });
            return;
        }

        // Provider 3: OCR.space REST OCR (supports JPG, PNG, WebP, and PDF) + Indian receipt text parser
        if (ocrSpaceKey) {
            const form = new URLSearchParams();
            form.set('base64Image', `data:${mimeType};base64,${cleanBase64}`);
            form.set('language', 'eng');
            form.set('isTable', 'true');
            form.set('OCREngine', '2');

            const resp = await fetch('https://api.ocr.space/parse/image', {
                method: 'POST',
                headers: {
                    apikey: ocrSpaceKey,
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: form.toString(),
            });

            if (!resp.ok) {
                res.status(502).json({
                    configured: true,
                    error: 'OCR.space service failed to process the receipt.',
                });
                return;
            }

            const json = (await resp.json()) as {
                IsErroredOnProcessing?: boolean;
                ParsedResults?: { ParsedText?: string }[];
            };
            if (json.IsErroredOnProcessing) {
                res.status(422).json({
                    configured: true,
                    error: 'Receipt could not be read cleanly. Try a clearer image or enter manually.',
                });
                return;
            }

            const rawText = (json.ParsedResults ?? [])
                .map((r) => r.ParsedText || '')
                .join('\n');
            const extracted = parseIndianReceiptText(
                rawText,
                availableCategories,
                'ocr-space'
            );
            res.status(200).json({ extraction: extracted });
            return;
        }

        res.status(400).json({
            configured: true,
            error: 'PDF receipt scanning requires GEMINI_API_KEY or OCR_SPACE_API_KEY on the server. Please upload an image or enter details manually.',
        });
    } catch {
        res.status(502).json({
            configured: true,
            error: 'Receipt OCR parsing failed. You can retry or enter expense details manually.',
        });
    }
}
