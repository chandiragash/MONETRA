export type ScanPayPaymentMethodId =
    | 'cash'
    | 'upi'
    | 'debit_card'
    | 'credit_card'
    | 'bank_transfer'
    | 'other';

export type FieldConfidence = 'high' | 'medium' | 'low' | 'missing';

export type ScanPayProcessingStage =
    | 'idle'
    | 'uploading'
    | 'reading'
    | 'extracting'
    | 'preparing'
    | 'completed'
    | 'failed';

export type ScanRecordStatus =
    | 'uploading'
    | 'processing'
    | 'extracted'
    | 'saved'
    | 'failed';

export interface ScanPayExtractedItem {
    name: string;
    quantity: number | null;
    unitPrice: number | null;
    totalPrice: number | null;
}

export interface ScanPayFieldConfidenceMap {
    merchantName: FieldConfidence;
    totalAmount: FieldConfidence;
    receiptDate: FieldConfidence;
    receiptNumber: FieldConfidence;
    subtotal: FieldConfidence;
    taxAmount: FieldConfidence;
    paymentMethod: FieldConfidence;
    categorySuggestion: FieldConfidence;
}

export interface ScanPayCategorySuggestion {
    category: string;
    confidence: FieldConfidence;
    reason: string;
}

export interface ScanPayExtractionResult {
    merchantName: string;
    totalAmount: number | null;
    receiptDate: string;
    receiptNumber: string;
    subtotal: number | null;
    taxAmount: number | null;
    items: ScanPayExtractedItem[];
    paymentMethodHint: ScanPayPaymentMethodId | null;
    suggestedCategory: ScanPayCategorySuggestion;
    confidence: ScanPayFieldConfidenceMap;
    uncertainFields: string[];
    rawTextSnippet?: string;
    ocrProvider: string;
    warnings: string[];
}

export const SCANPAY_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const SCANPAY_ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'application/pdf',
]);

const EXTENSION_TO_MIME: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    pdf: 'application/pdf',
};

export function resolveReceiptMimeType(file: { name?: string; type?: string }): string {
    const raw = (file.type || '').toLowerCase().trim();
    if (raw === 'image/jpg') return 'image/jpeg';
    if (SCANPAY_ALLOWED_MIME_TYPES.has(raw)) return raw;
    const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
    return EXTENSION_TO_MIME[ext] || '';
}

export function validateReceiptUploadFile(file: {
    name: string;
    size: number;
    type: string;
}): { valid: boolean; mimeType: string; error: string | null } {
    const mimeType = resolveReceiptMimeType(file);
    if (!mimeType || !SCANPAY_ALLOWED_MIME_TYPES.has(mimeType)) {
        return {
            valid: false,
            mimeType: '',
            error: 'Unsupported file format. Please upload JPG, JPEG, PNG, WebP, or PDF receipts.',
        };
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
        return {
            valid: false,
            mimeType,
            error: 'The selected file is empty or unreadable.',
        };
    }
    if (file.size > SCANPAY_MAX_FILE_BYTES) {
        return {
            valid: false,
            mimeType,
            error: 'Receipt file exceeds the 5 MB maximum limit. Please compress or crop the image.',
        };
    }
    return { valid: true, mimeType, error: null };
}

export function formatBytesCompact(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseIndianAmountValue(raw: string): number | null {
    const cleaned = raw
        .replace(/[₹$€£]/g, '')
        .replace(/\b(?:rs\.?|inr)\b/gi, '')
        .replace(/,/g, '')
        .trim();
    if (!cleaned) return null;
    const match = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
    if (!match) return null;
    const val = Number(match[1]);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : null;
}

const MONTH_NAME_MAP: Record<string, number> = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
};

function toIsoDateIfValid(y: number, m: number, d: number): string {
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return '';
    const test = new Date(y, m - 1, d);
    if (
        test.getFullYear() !== y ||
        test.getMonth() !== m - 1 ||
        test.getDate() !== d
    ) {
        return '';
    }
    return `${String(y)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Normalizes common Indian and international date formats to YYYY-MM-DD.
 * Returns '' if no valid date is found — never invents a date.
 */
export function normalizeReceiptDate(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';

    // 1. ISO YYYY-MM-DD or YYYY/MM/DD
    const isoMatch = trimmed.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (isoMatch) {
        const res = toIsoDateIfValid(
            Number(isoMatch[1]),
            Number(isoMatch[2]),
            Number(isoMatch[3])
        );
        if (res) return res;
    }

    // 2. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY or DD/MM/YY
    const dmyMatch = trimmed.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (dmyMatch) {
        const d = Number(dmyMatch[1]);
        const m = Number(dmyMatch[2]);
        let y = Number(dmyMatch[3]);
        if (y < 100) y += 2000;
        const res = toIsoDateIfValid(y, m, d);
        if (res) return res;
    }

    // 3. DD MMM YYYY or DD-MMM-YYYY (e.g. 21 Dec 2026)
    const namedMatch = trimmed.match(
        /\b(\d{1,2})[\s,-]+([a-zA-Z]{3,9})[\s,.-]+(\d{2,4})\b/
    );
    if (namedMatch) {
        const d = Number(namedMatch[1]);
        const m = MONTH_NAME_MAP[namedMatch[2].toLowerCase()];
        let y = Number(namedMatch[3]);
        if (y < 100) y += 2000;
        if (m) {
            const res = toIsoDateIfValid(y, m, d);
            if (res) return res;
        }
    }

    return '';
}

const CATEGORY_KEYWORD_RULES: { category: string; keywords: string[] }[] = [
    {
        category: 'Food & Dining',
        keywords: [
            'restaurant',
            'cafe',
            'coffee',
            'bistro',
            'hotel',
            'kitchen',
            'bakery',
            'sweets',
            'pizza',
            'burger',
            'biryani',
            'zomato',
            'swiggy',
            'dominos',
            'kfc',
            'mcdonald',
            'starbucks',
            'chai',
            'dosa',
            'thali',
            'meal',
            'dinner',
            'lunch',
            'beverage',
        ],
    },
    {
        category: 'Groceries',
        keywords: [
            'supermarket',
            'mart',
            'grocery',
            'groceries',
            'kirana',
            'reliance fresh',
            'dmart',
            'd-mart',
            'bigbasket',
            'blinkit',
            'zepto',
            'instamart',
            'more mega',
            'spencer',
            'vegetables',
            'fruits',
            'dairy',
            'milk',
            'provision',
            'atta',
            'rice',
        ],
    },
    {
        category: 'Transportation',
        keywords: [
            'petrol',
            'diesel',
            'fuel',
            'iocl',
            'indian oil',
            'bpcl',
            'hpcl',
            'uber',
            'ola',
            'rapido',
            'metro',
            'auto',
            'parking',
            'toll',
            'fastag',
            'cab',
            'taxi',
            'bus',
            'rickshaw',
        ],
    },
    {
        category: 'Travel',
        keywords: [
            'indigo',
            'air india',
            'spicejet',
            'vistara',
            'irctc',
            'railway',
            'flight',
            'airlines',
            'airport',
            'makemytrip',
            'goibibo',
            'yatra',
            'resort',
            'lodge',
            'stay',
            'booking.com',
        ],
    },
    {
        category: 'Healthcare',
        keywords: [
            'pharmacy',
            'medical',
            'apollo',
            'medplus',
            '1mg',
            'pharmeasy',
            'netmeds',
            'clinic',
            'hospital',
            'diagnostic',
            'lab',
            'chemist',
            'tablet',
            'capsule',
            'doctor',
            'dental',
            'optical',
        ],
    },
    {
        category: 'Bills & Utilities',
        keywords: [
            'electricity',
            'bescom',
            'tneb',
            'msedcl',
            'water bill',
            'gas bill',
            'indane',
            'bharatgas',
            'hp gas',
            'broadband',
            'fiber',
            'airtel',
            'jio',
            'vodafone',
            'vi ',
            'bsnl',
            'recharge',
            'utility',
            'dth',
            'tata play',
            'postpaid',
        ],
    },
    {
        category: 'Shopping',
        keywords: [
            'amazon',
            'flipkart',
            'myntra',
            'ajio',
            'nykaa',
            'trends',
            'zudio',
            'westside',
            'pantaloons',
            'lifestyle',
            'decathlon',
            'croma',
            'reliance digital',
            'apparel',
            'garments',
            'electronics',
            'fashion',
            'footwear',
            'store',
        ],
    },
    {
        category: 'Education',
        keywords: [
            'books',
            'book store',
            'stationery',
            'tuition',
            'academy',
            'school',
            'college',
            'university',
            'udemy',
            'coursera',
            'exam',
            'library',
            'notebook',
        ],
    },
    {
        category: 'Entertainment',
        keywords: [
            'pvr',
            'inox',
            'cinema',
            'movie',
            'bookmyshow',
            'netflix',
            'spotify',
            'gaming',
            'bowling',
            'ticket',
            'multiplex',
            'park',
        ],
    },
    {
        category: 'Personal Care',
        keywords: [
            'salon',
            'spa',
            'barber',
            'hair',
            'grooming',
            'cosmetic',
            'skincare',
            'naturals',
            'lakme',
            'gym',
            'fitness',
        ],
    },
    {
        category: 'Rent',
        keywords: ['rent', 'lease', 'maintenance charge', 'housing society', 'pg rent'],
    },
];

export function suggestSpendlyCategory(
    merchantName: string,
    rawText: string,
    items: ScanPayExtractedItem[],
    availableCategories: string[]
): ScanPayCategorySuggestion {
    const corpus = [
        merchantName,
        rawText,
        ...items.map((it) => it.name),
    ]
        .join(' ')
        .toLowerCase();

    const availableSet = new Map<string, string>(
        availableCategories.map((c) => [c.toLowerCase(), c])
    );

    let bestCategory = availableSet.get('other') || availableCategories[0] || 'Other';
    let bestHits = 0;
    let matchedWord = '';

    for (const rule of CATEGORY_KEYWORD_RULES) {
        const targetName = availableSet.get(rule.category.toLowerCase());
        if (!targetName) continue;

        let hits = 0;
        let firstKw = '';
        for (const kw of rule.keywords) {
            if (corpus.includes(kw)) {
                hits += kw.length > 5 ? 2 : 1;
                if (!firstKw) firstKw = kw;
            }
        }
        if (hits > bestHits) {
            bestHits = hits;
            bestCategory = targetName;
            matchedWord = firstKw;
        }
    }

    if (bestHits >= 3) {
        return {
            category: bestCategory,
            confidence: 'high',
            reason: `Suggested based on receipt text match ("${matchedWord}"). Please verify before saving.`,
        };
    }
    if (bestHits >= 1) {
        return {
            category: bestCategory,
            confidence: 'medium',
            reason: `Suggested from keyword ("${matchedWord}"). Recommendation only — change if needed.`,
        };
    }
    return {
        category: bestCategory,
        confidence: 'low',
        reason: 'Could not confidently match merchant category; defaulted for your review.',
    };
}

export function detectPaymentMethodFromText(text: string): ScanPayPaymentMethodId | null {
    const lower = (text || '').toLowerCase();
    if (!lower) return null;
    if (/\b(upi|gpay|google pay|phonepe|paytm|bhim|vpa|qr)\b/.test(lower)) return 'upi';
    if (/\b(credit card|visa credit|mastercard credit|amex)\b/.test(lower))
        return 'credit_card';
    if (/\b(debit card|atm card|rupay debit)\b/.test(lower)) return 'debit_card';
    if (/\b(card|visa|mastercard|rupay|pos)\b/.test(lower)) return 'debit_card';
    if (/\b(neft|imps|rtgs|bank transfer|netbanking)\b/.test(lower))
        return 'bank_transfer';
    if (/\b(cash|tendered cash|cash paid)\b/.test(lower)) return 'cash';
    return null;
}

/**
 * Deterministic parser for Indian GST invoices and retail receipts from raw OCR text.
 * Leaves missing fields empty rather than inventing data.
 */
export function parseIndianReceiptText(
    rawText: string,
    availableCategories: string[],
    providerName = 'ocr-text-parser'
): ScanPayExtractionResult {
    const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    // 1. Merchant Name: first meaningful line not containing tax/invoice boilerplate
    const skipMerchantRegex =
        /^(tax invoice|retail invoice|invoice|bill of supply|cash memo|receipt|gstin|gst\s*no|phone|tel|mob|date|time|table|welcome|thank you|copy)/i;
    let merchantName = '';
    for (const line of lines.slice(0, 6)) {
        if (line.length < 3 || line.length > 64) continue;
        if (skipMerchantRegex.test(line)) continue;
        if (/^[\d\s\-/:.,₹]+$/.test(line)) continue;
        if (!/[a-zA-Z]{2,}/.test(line)) continue;
        if (/^[.\-_*~?!]+/.test(line)) continue;
        merchantName = line.replace(/\s{2,}/g, ' ');
        break;
    }

    // 2. Receipt / Invoice Date
    let receiptDate = '';
    for (const line of lines) {
        if (/date|dt|dated|bill/i.test(line) || /\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(line)) {
            const candidate = normalizeReceiptDate(line);
            if (candidate) {
                receiptDate = candidate;
                break;
            }
        }
    }

    // 3. Receipt / Invoice Number
    let receiptNumber = '';
    for (const line of lines) {
        const invMatch = line.match(
            /(?:invoice\s*no|inv\s*no|bill\s*no|receipt\s*no|bill\s*#|inv\s*#|ref\s*no)[.:\s#-]*([A-Za-z0-9/-]{2,28})/i
        );
        if (invMatch) {
            receiptNumber = invMatch[1].trim();
            break;
        }
    }

    // 4. Totals, Subtotal & GST / Tax
    let totalAmount: number | null = null;
    let subtotal: number | null = null;
    let taxAmount: number | null = null;
    let cgstFound = 0;
    let sgstFound = 0;
    let igstFound = 0;

    for (const line of lines) {
        const lower = line.toLowerCase();

        if (/\b(?:grand\s*total|net\s*payable|amount\s*payable|total\s*payable|bill\s*amount|net\s*amount)\b/i.test(lower)) {
            const amt = parseIndianAmountValue(line);
            if (amt !== null) totalAmount = amt;
            continue;
        }

        if (
            totalAmount === null &&
            /\btotal\b/i.test(lower) &&
            !/\b(?:sub\s*total|subtotal|before\s*tax|qty|items)\b/i.test(lower)
        ) {
            const amt = parseIndianAmountValue(line);
            if (amt !== null) totalAmount = amt;
            continue;
        }

        if (/\b(?:sub\s*-?\s*total|taxable\s*(?:value|amount)|item\s*total)\b/i.test(lower)) {
            const amt = parseIndianAmountValue(line);
            if (amt !== null) subtotal = amt;
            continue;
        }

        if (/\bcgst\b/i.test(lower)) {
            const parts = line.match(/(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*$/);
            const amt = parts ? parseIndianAmountValue(parts[1]) : null;
            if (amt !== null) cgstFound += amt;
            continue;
        }

        if (/\bsgst\b/i.test(lower)) {
            const parts = line.match(/(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*$/);
            const amt = parts ? parseIndianAmountValue(parts[1]) : null;
            if (amt !== null) sgstFound += amt;
            continue;
        }

        if (/\bigst\b/i.test(lower)) {
            const parts = line.match(/(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*$/);
            const amt = parts ? parseIndianAmountValue(parts[1]) : null;
            if (amt !== null) igstFound += amt;
            continue;
        }

        if (taxAmount === null && /\b(?:gst|vat|tax|service\s*charge)\b/i.test(lower) && !/gstin|gst\s*no/i.test(lower)) {
            const parts = line.match(/(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*$/);
            const amt = parts ? parseIndianAmountValue(parts[1]) : null;
            if (amt !== null) taxAmount = amt;
        }
    }

    if (cgstFound + sgstFound + igstFound > 0) {
        taxAmount = Math.round((cgstFound + sgstFound + igstFound) * 100) / 100;
    }

    // Fallback: pick largest currency amount near bottom if explicit total label missed
    if (totalAmount === null) {
        const candidates: number[] = [];
        for (const line of lines) {
            if (/gstin|phone|tel|mob|pin|invoice|bill\s*no/i.test(line)) continue;
            const curMatch = line.match(/(?:₹|rs\.?|inr)\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)/gi);
            if (curMatch) {
                for (const m of curMatch) {
                    const v = parseIndianAmountValue(m);
                    if (v !== null && v < 10000000) candidates.push(v);
                }
            }
        }
        if (candidates.length > 0) {
            totalAmount = Math.max(...candidates);
        }
    }

    // 5. Individual Line Items (best-effort)
    const items: ScanPayExtractedItem[] = [];
    const ignoreItemRegex =
        /\b(?:total|subtotal|sub total|gst|cgst|sgst|igst|tax|discount|round off|balance|change|cash|upi|card|thank|gstin|date|invoice|bill no)\b/i;
    for (const line of lines) {
        if (ignoreItemRegex.test(line)) continue;
        // Pattern: Name  qty x rate  total  OR  Name  total
        const qtyMatch = line.match(
            /^([A-Za-z][A-Za-z0-9\s&().,'-]{2,42}?)\s+(\d+(?:\.\d+)?)\s*[xX*]\s*(?:₹|rs\.?)?\s*(\d+(?:\.\d{1,2})?)\s+(?:₹|rs\.?)?\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)$/
        );
        if (qtyMatch) {
            items.push({
                name: qtyMatch[1].trim(),
                quantity: Number(qtyMatch[2]),
                unitPrice: Number(qtyMatch[3]),
                totalPrice: parseIndianAmountValue(qtyMatch[4]),
            });
            continue;
        }
        const simpleItem = line.match(
            /^([A-Za-z][A-Za-z0-9\s&().,'-]{2,42}?)\s{2,}(?:₹|rs\.?)?\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)$/
        );
        if (simpleItem) {
            const tp = parseIndianAmountValue(simpleItem[2]);
            if (tp !== null && (totalAmount === null || tp <= totalAmount)) {
                items.push({
                    name: simpleItem[1].trim(),
                    quantity: 1,
                    unitPrice: tp,
                    totalPrice: tp,
                });
            }
        }
    }

    const paymentMethodHint = detectPaymentMethodFromText(rawText);
    const suggestedCategory = suggestSpendlyCategory(
        merchantName,
        rawText,
        items,
        availableCategories
    );

    const confidence: ScanPayFieldConfidenceMap = {
        merchantName: merchantName
            ? lines.length >= 2 && lines[0] === merchantName
                ? 'high'
                : 'medium'
            : 'missing',
        totalAmount: totalAmount !== null ? 'medium' : 'missing',
        receiptDate: receiptDate ? 'high' : 'missing',
        receiptNumber: receiptNumber ? 'high' : 'missing',
        subtotal: subtotal !== null ? 'medium' : 'missing',
        taxAmount: taxAmount !== null ? 'medium' : 'missing',
        paymentMethod: paymentMethodHint ? 'medium' : 'missing',
        categorySuggestion: suggestedCategory.confidence,
    };

    const uncertainFields: string[] = [];
    if (confidence.merchantName !== 'high') uncertainFields.push('Merchant Name');
    if (confidence.totalAmount !== 'high') uncertainFields.push('Total Amount');
    if (confidence.receiptDate === 'missing') uncertainFields.push('Receipt Date');

    const warnings: string[] = [];
    if (lines.length < 2) {
        warnings.push(
            'Very little readable text was detected in the receipt. Please check image clarity or enter details manually.'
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
        rawTextSnippet: rawText.slice(0, 400),
        ocrProvider: providerName,
        warnings,
    };
}
