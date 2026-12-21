import {
    getReceiptSignedUrl,
    uploadReceipt,
    type ExpenseRecord,
    type PaymentMethodId,
} from './spendlyService';
import { supabase } from './supabase';
import {
    resolveReceiptMimeType,
    validateReceiptUploadFile,
    type ScanPayExtractedItem,
    type ScanPayExtractionResult,
    type ScanPayFieldConfidenceMap,
    type ScanRecordStatus,
} from '../utils/scanpayParser';

export interface ReceiptScanRow {
    id: string;
    user_id: string;
    expense_id: string | null;
    receipt_path: string | null;
    file_name: string;
    file_size: number;
    mime_type: string;
    scan_status: ScanRecordStatus;
    ocr_provider: string | null;
    merchant_name: string | null;
    extracted_amount: number | null;
    receipt_date: string | null;
    receipt_number: string | null;
    subtotal: number | null;
    tax_amount: number | null;
    suggested_category: string | null;
    payment_method_hint: string | null;
    items_json: ScanPayExtractedItem[];
    confidence_json: Partial<ScanPayFieldConfidenceMap>;
    error_message: string | null;
    created_at: string;
    updated_at: string;
}

export interface ScanHistoryItem {
    id: string;
    expenseId: string | null;
    expense: ExpenseRecord | null;
    receiptPath: string | null;
    thumbnailUrl: string | null;
    fileName: string;
    fileSize: number;
    mimeType: string;
    scanStatus: ScanRecordStatus;
    ocrProvider: string | null;
    merchantName: string;
    amount: number | null;
    receiptDate: string | null;
    scanDate: string;
    receiptNumber: string | null;
    subtotal: number | null;
    taxAmount: number | null;
    suggestedCategory: string | null;
    items: ScanPayExtractedItem[];
    errorMessage: string | null;
    fromLegacyExpenseOnly: boolean;
}

const RECEIPT_BUCKET = 'spendly-receipts';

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
 * Optimizes oversized receipt photos (>1.6 MB) down to max 1800px width before
 * storage & OCR transmission while preserving crisp readability. Leaves PDFs
 * and moderately sized files untouched.
 */
export async function optimizeReceiptImageIfNeeded(file: File): Promise<File> {
    const mime = resolveReceiptMimeType(file);
    if (mime === 'application/pdf' || file.size <= 1.6 * 1024 * 1024) {
        return file;
    }
    if (typeof createImageBitmap !== 'function' && typeof Image === 'undefined') {
        return file;
    }

    try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read image'));
            reader.readAsDataURL(file);
        });

        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Unreadable image file'));
            el.src = dataUrl;
        });

        const maxDim = 1800;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return file;

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
        );
        if (!blob || blob.size >= file.size) return file;

        const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
        return new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
        });
    } catch {
        return file;
    }
}

export async function fileToBase64Payload(file: File): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const raw = String(reader.result || '');
            const idx = raw.indexOf(',');
            resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
        };
        reader.onerror = () => reject(new Error('Unable to read receipt file bytes.'));
        reader.readAsDataURL(file);
    });
}

export async function uploadScanPayReceipt(
    userId: string,
    rawFile: File
): Promise<{
    path: string | null;
    processedFile: File;
    mimeType: string;
    error: string | null;
}> {
    const check = validateReceiptUploadFile(rawFile);
    if (!check.valid) {
        return {
            path: null,
            processedFile: rawFile,
            mimeType: check.mimeType,
            error: check.error,
        };
    }

    const optimized = await optimizeReceiptImageIfNeeded(rawFile);
    const { path, error } = await uploadReceipt(userId, optimized);
    return {
        path,
        processedFile: optimized,
        mimeType: resolveReceiptMimeType(optimized) || check.mimeType,
        error,
    };
}

export async function removeScanPayReceiptObject(
    userId: string,
    path: string | null
): Promise<void> {
    if (!path || !path.startsWith(`${userId}/`)) return;
    await supabase.storage.from(RECEIPT_BUCKET).remove([path]);
}

export async function runReceiptOcrRequest(
    file: File,
    mimeType: string,
    availableCategories: string[]
): Promise<{
    extraction: ScanPayExtractionResult | null;
    configured: boolean;
    error: string | null;
}> {
    try {
        const { data: sessionRes } = await supabase.auth.getSession();
        const token = sessionRes.session?.access_token;
        if (!token) {
            return {
                extraction: null,
                configured: true,
                error: 'Your session expired. Please sign in again.',
            };
        }

        const base64Data = await fileToBase64Payload(file);
        const resp = await fetch('/api/scanpay-ocr', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                base64Data,
                mimeType,
                fileName: file.name,
                availableCategories,
            }),
        });

        const contentType = resp.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
            return {
                extraction: null,
                configured: false,
                error:
                    'Server OCR endpoint is unreachable in this environment. Deploy to Vercel with GEMINI_API_KEY / OPENAI_API_KEY / OCR_SPACE_API_KEY or enter details manually.',
            };
        }

        const payload = (await resp.json()) as {
            extraction?: ScanPayExtractionResult;
            configured?: boolean;
            error?: string;
        };

        if (!resp.ok || !payload.extraction) {
            return {
                extraction: null,
                configured: payload.configured !== false,
                error:
                    payload.error ||
                    'OCR could not extract receipt text cleanly. Please retry or fill in fields manually.',
            };
        }

        return {
            extraction: payload.extraction,
            configured: true,
            error: null,
        };
    } catch {
        return {
            extraction: null,
            configured: false,
            error:
                'Network or OCR service error occurred while scanning. You can retry scanning or enter expense details manually.',
        };
    }
}

export async function createScanRecord(
    userId: string,
    payload: {
        receiptPath: string | null;
        fileName: string;
        fileSize: number;
        mimeType: string;
        scanStatus: ScanRecordStatus;
    }
): Promise<{ scanId: string | null; tableMissing: boolean }> {
    const { data, error } = await supabase
        .from('receipt_scans')
        .insert({
            user_id: userId,
            receipt_path: payload.receiptPath,
            file_name: payload.fileName,
            file_size: Math.max(1, payload.fileSize),
            mime_type: payload.mimeType,
            scan_status: payload.scanStatus,
        })
        .select('id')
        .single();

    if (error) {
        if (isMissingRelation(error)) {
            return { scanId: null, tableMissing: true };
        }
        return { scanId: null, tableMissing: false };
    }

    return {
        scanId: (data as { id?: string } | null)?.id ?? null,
        tableMissing: false,
    };
}

export async function updateScanRecord(
    userId: string,
    scanId: string | null,
    updates: {
        scanStatus?: ScanRecordStatus;
        expenseId?: string | null;
        receiptPath?: string | null;
        ocrProvider?: string | null;
        merchantName?: string | null;
        extractedAmount?: number | null;
        receiptDate?: string | null;
        receiptNumber?: string | null;
        subtotal?: number | null;
        taxAmount?: number | null;
        suggestedCategory?: string | null;
        paymentMethodHint?: PaymentMethodId | null;
        itemsJson?: ScanPayExtractedItem[];
        confidenceJson?: Partial<ScanPayFieldConfidenceMap>;
        errorMessage?: string | null;
    }
): Promise<void> {
    if (!scanId) return;

    const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };
    if (updates.scanStatus !== undefined) patch.scan_status = updates.scanStatus;
    if (updates.expenseId !== undefined) patch.expense_id = updates.expenseId;
    if (updates.receiptPath !== undefined) patch.receipt_path = updates.receiptPath;
    if (updates.ocrProvider !== undefined) patch.ocr_provider = updates.ocrProvider;
    if (updates.merchantName !== undefined) patch.merchant_name = updates.merchantName;
    if (updates.extractedAmount !== undefined) patch.extracted_amount = updates.extractedAmount;
    if (updates.receiptDate !== undefined) patch.receipt_date = updates.receiptDate || null;
    if (updates.receiptNumber !== undefined) patch.receipt_number = updates.receiptNumber || null;
    if (updates.subtotal !== undefined) patch.subtotal = updates.subtotal;
    if (updates.taxAmount !== undefined) patch.tax_amount = updates.taxAmount;
    if (updates.suggestedCategory !== undefined) patch.suggested_category = updates.suggestedCategory;
    if (updates.paymentMethodHint !== undefined) patch.payment_method_hint = updates.paymentMethodHint;
    if (updates.itemsJson !== undefined) patch.items_json = updates.itemsJson;
    if (updates.confidenceJson !== undefined) patch.confidence_json = updates.confidenceJson;
    if (updates.errorMessage !== undefined) patch.error_message = updates.errorMessage;

    await supabase
        .from('receipt_scans')
        .update(patch)
        .eq('id', scanId)
        .eq('user_id', userId);
}

export async function fetchScanHistory(
    userId: string,
    expenses: ExpenseRecord[]
): Promise<{
    items: ScanHistoryItem[];
    tableMissing: boolean;
    error: string | null;
}> {
    const expenseById = new Map(expenses.map((e) => [e.id, e]));

    const { data, error } = await supabase
        .from('receipt_scans')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(80);

    const tableMissing = isMissingRelation(error);
    const items: ScanHistoryItem[] = [];
    const seenExpenseIds = new Set<string>();
    const seenReceiptPaths = new Set<string>();

    if (!error && Array.isArray(data)) {
        for (const row of data as ReceiptScanRow[]) {
            const linkedExpense = row.expense_id
                ? expenseById.get(row.expense_id) ?? null
                : null;
            if (linkedExpense) seenExpenseIds.add(linkedExpense.id);
            if (row.receipt_path) seenReceiptPaths.add(row.receipt_path);

            items.push({
                id: row.id,
                expenseId: row.expense_id,
                expense: linkedExpense,
                receiptPath: row.receipt_path,
                thumbnailUrl: null,
                fileName: row.file_name,
                fileSize: Number(row.file_size || 0),
                mimeType: row.mime_type,
                scanStatus: row.scan_status,
                ocrProvider: row.ocr_provider,
                merchantName:
                    linkedExpense?.title || row.merchant_name || 'Unidentified Receipt',
                amount: linkedExpense
                    ? Number(linkedExpense.amount)
                    : row.extracted_amount !== null
                      ? Number(row.extracted_amount)
                      : null,
                receiptDate:
                    linkedExpense?.transaction_date?.slice(0, 10) ||
                    row.receipt_date ||
                    null,
                scanDate: (row.created_at || '').slice(0, 10),
                receiptNumber: row.receipt_number,
                subtotal: row.subtotal !== null ? Number(row.subtotal) : null,
                taxAmount: row.tax_amount !== null ? Number(row.tax_amount) : null,
                suggestedCategory:
                    linkedExpense?.category || row.suggested_category || null,
                items: Array.isArray(row.items_json) ? row.items_json : [],
                errorMessage: row.error_message,
                fromLegacyExpenseOnly: false,
            });
        }
    }

    // Include existing Spendly expenses with receipts that weren't created via receipt_scans
    for (const exp of expenses) {
        if (!exp.receipt_path) continue;
        if (seenExpenseIds.has(exp.id) || seenReceiptPaths.has(exp.receipt_path)) continue;

        const fileName = exp.receipt_path.split('/').pop() || 'receipt';
        const isPdf = fileName.toLowerCase().endsWith('.pdf');
        items.push({
            id: `legacy-${exp.id}`,
            expenseId: exp.id,
            expense: exp,
            receiptPath: exp.receipt_path,
            thumbnailUrl: null,
            fileName,
            fileSize: 0,
            mimeType: isPdf ? 'application/pdf' : 'image/jpeg',
            scanStatus: 'saved',
            ocrProvider: 'spendly-attachment',
            merchantName: exp.title,
            amount: Number(exp.amount),
            receiptDate: exp.transaction_date.slice(0, 10),
            scanDate: (exp.created_at || exp.transaction_date || '').slice(0, 10),
            receiptNumber: null,
            subtotal: null,
            taxAmount: null,
            suggestedCategory: exp.category,
            items: [],
            errorMessage: null,
            fromLegacyExpenseOnly: true,
        });
    }

    // Generate short-lived private signed URLs for thumbnails (latest 20 images)
    const imageItems = items
        .filter((it) => it.receiptPath && !it.mimeType.includes('pdf'))
        .slice(0, 20);
    await Promise.all(
        imageItems.map(async (it) => {
            if (!it.receiptPath) return;
            it.thumbnailUrl = await getReceiptSignedUrl(it.receiptPath);
        })
    );

    items.sort((a, b) => b.scanDate.localeCompare(a.scanDate));

    return {
        items,
        tableMissing,
        error: error && !tableMissing ? error.message : null,
    };
}

export function buildScanPayExpenseDescription(opts: {
    userNotes: string;
    receiptNumber: string;
    subtotal: string;
    taxAmount: string;
    items: ScanPayExtractedItem[];
}): string {
    const parts: string[] = [];
    if (opts.userNotes.trim()) parts.push(opts.userNotes.trim());
    const metaParts: string[] = [];
    if (opts.receiptNumber.trim()) metaParts.push(`Bill #${opts.receiptNumber.trim()}`);
    if (opts.subtotal.trim() && Number(opts.subtotal) > 0) {
        metaParts.push(`Subtotal: ${opts.subtotal.trim()}`);
    }
    if (opts.taxAmount.trim() && Number(opts.taxAmount) > 0) {
        metaParts.push(`GST/Tax: ${opts.taxAmount.trim()}`);
    }
    if (opts.items.length > 0) {
        const preview = opts.items
            .slice(0, 5)
            .map((it) =>
                it.quantity && it.quantity !== 1
                    ? `${it.name} x${it.quantity}`
                    : it.name
            )
            .join(', ');
        metaParts.push(`Items: ${preview}${opts.items.length > 5 ? '…' : ''}`);
    }
    if (metaParts.length > 0) {
        parts.push(`[ScanPay] ${metaParts.join(' | ')}`);
    }
    return parts.join('\n');
}
