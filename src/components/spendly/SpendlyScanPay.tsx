import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type DragEvent,
    type FormEvent,
} from 'react';
import {
    AlertCircle,
    AlertTriangle,
    Camera,
    CheckCircle2,
    ExternalLink,
    Eye,
    FileText,
    Info,
    Plus,
    RefreshCw,
    RotateCcw,
    ScanLine,
    Search,
    ShieldAlert,
    Sparkles,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import {
    buildScanPayExpenseDescription,
    createScanRecord,
    fetchScanHistory,
    removeScanPayReceiptObject,
    runReceiptOcrRequest,
    updateScanRecord,
    uploadScanPayReceipt,
    type ScanHistoryItem,
} from '../../services/scanpayService';
import {
    createExpense,
    getPaymentMethodLabel,
    getReceiptSignedUrl,
    PAYMENT_METHOD_OPTIONS,
    type ExpenseCategoryRecord,
    type ExpenseRecord,
    type PaymentMethodId,
    type SpendlyBorrowedLoanOption,
} from '../../services/spendlyService';
import type { ExpenseSuccessInfo } from './SpendlyForm';
import {
    formatCurrency,
    formatShortDate,
    type AccountKind,
    type AccountRecord,
} from '../../utils/financialCalculations';
import {
    formatBytesCompact,
    validateReceiptUploadFile,
    type FieldConfidence,
    type ScanPayExtractedItem,
    type ScanPayExtractionResult,
    type ScanPayProcessingStage,
} from '../../utils/scanpayParser';

interface SpendlyScanPayProps {
    userId: string;
    expenses: ExpenseRecord[];
    categories: ExpenseCategoryRecord[];
    accounts: AccountRecord[];
    borrowedLoans?: SpendlyBorrowedLoanOption[];
    availableToSpend: number;
    reservedSavings: number;
    tablesMissing: boolean;
    onExpenseSaved: (message: string, fallbackInfo?: ExpenseSuccessInfo) => void;
    onOpenAllExpenses: (searchMerchant?: string) => void;
}

const PROGRESS_STEPS: { id: ScanPayProcessingStage; label: string }[] = [
    { id: 'uploading', label: 'Uploading Receipt' },
    { id: 'reading', label: 'Reading Receipt' },
    { id: 'extracting', label: 'Extracting Information' },
    { id: 'preparing', label: 'Preparing Expense Details' },
    { id: 'completed', label: 'Scan Completed' },
];

function generateUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function renderConfidenceBadge(level: FieldConfidence | undefined) {
    if (!level) return null;
    if (level === 'high') return <span className="sc-conf-pill high">High Confidence</span>;
    if (level === 'medium') return <span className="sc-conf-pill medium">Verify Value</span>;
    if (level === 'low') return <span className="sc-conf-pill low">Uncertain</span>;
    return <span className="sc-conf-pill missing">Not Found</span>;
}

export default function SpendlyScanPay({
    userId,
    expenses,
    categories,
    accounts,
    borrowedLoans = [],
    availableToSpend,
    reservedSavings,
    tablesMissing,
    onExpenseSaved,
    onOpenAllExpenses,
}: SpendlyScanPayProps) {
    const activeCategories = useMemo(
        () => categories.filter((c) => !c.is_disabled),
        [categories]
    );
    const activeCategoryNames = useMemo(
        () => activeCategories.map((c) => c.name),
        [activeCategories]
    );

    const fileInputRef = useRef<HTMLInputElement>(null);
    const nativeCameraRef = useRef<HTMLInputElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const lastScannedSigRef = useRef<string>('');

    // Upload & OCR Pipeline State
    const [dragActive, setDragActive] = useState(false);
    const [stage, setStage] = useState<ScanPayProcessingStage>('idle');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string>('');
    const [mimeType, setMimeType] = useState<string>('');
    const [uploadedPath, setUploadedPath] = useState<string | null>(null);
    const [activeScanId, setActiveScanId] = useState<string | null>(null);
    const [scanError, setScanError] = useState<string>('');
    const [ocrWarning, setOcrWarning] = useState<string>('');
    const [extraction, setExtraction] = useState<ScanPayExtractionResult | null>(null);
    const [reviewOpen, setReviewOpen] = useState(false);

    // Camera Modal State
    const [cameraModalOpen, setCameraModalOpen] = useState(false);
    const [cameraError, setCameraError] = useState('');
    const [cameraReady, setCameraReady] = useState(false);

    // Editable Review Form Fields
    const [merchantName, setMerchantName] = useState('');
    const [totalAmount, setTotalAmount] = useState('');
    const [expenseDate, setExpenseDate] = useState('');
    const [category, setCategory] = useState(activeCategories[0]?.name ?? 'Other');
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('upi');
    const [accountType, setAccountType] = useState<AccountKind | 'none'>('bank');
    const [fundingSource, setFundingSource] = useState<'personal' | 'borrowed'>('personal');
    const [custodyLoanId, setCustodyLoanId] = useState(borrowedLoans[0]?.id ?? '');
    const [receiptNumber, setReceiptNumber] = useState('');
    const [subtotal, setSubtotal] = useState('');
    const [taxAmount, setTaxAmount] = useState('');
    const [userNotes, setUserNotes] = useState('');
    const [items, setItems] = useState<ScanPayExtractedItem[]>([]);

    // Save Confirmation & Duplicate Prevention
    const [clientRequestId, setClientRequestId] = useState<string>(() => generateUuid());
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [savedResult, setSavedResult] = useState<{
        expense: ExpenseRecord;
        info: ExpenseSuccessInfo;
    } | null>(null);

    // Scan History State
    const [historyLoading, setHistoryLoading] = useState(true);
    const [scansTableMissing, setScansTableMissing] = useState(false);
    const [historyItems, setHistoryItems] = useState<ScanHistoryItem[]>([]);
    const [historySearch, setHistorySearch] = useState('');
    const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | ScanHistoryItem['scanStatus']>('all');
    const [historyDateFrom, setHistoryDateFrom] = useState('');
    const [historyDateTo, setHistoryDateTo] = useState('');
    const [detailModalItem, setDetailModalItem] = useState<ScanHistoryItem | null>(null);

    const cashBal = accounts.find((a) => a.account_type === 'cash')?.balance ?? 0;
    const bankBal = accounts.find((a) => a.account_type === 'bank')?.balance ?? 0;
    const combinedBalance = Math.max(0, availableToSpend + reservedSavings);

    const selectedBorrowedLoan =
        borrowedLoans.find((l) => l.id === custodyLoanId) ?? borrowedLoans[0] ?? null;
    const unspentBorrowed = selectedBorrowedLoan
        ? Math.max(
              0,
              Number(selectedBorrowedLoan.principal_amount || 0) -
                  Number(selectedBorrowedLoan.amount_spent || 0)
          )
        : 0;
    const usesBorrowedFunds = fundingSource === 'borrowed';
    const parsedTotal = Number(totalAmount);
    const hasPositiveTotal = Number.isFinite(parsedTotal) && parsedTotal > 0;
    const usesAccountFunds = accountType !== 'none';

    const previewAvailDeduct =
        !usesBorrowedFunds && usesAccountFunds && hasPositiveTotal
            ? Math.min(parsedTotal, availableToSpend)
            : 0;
    const previewSavingsDeduct =
        !usesBorrowedFunds && usesAccountFunds && hasPositiveTotal
            ? Math.max(0, Math.round((parsedTotal - previewAvailDeduct) * 100) / 100)
            : 0;
    const isInsufficientCombined =
        !usesBorrowedFunds && usesAccountFunds && hasPositiveTotal && parsedTotal > combinedBalance;
    const isInsufficientBorrowed =
        usesBorrowedFunds &&
        hasPositiveTotal &&
        (!selectedBorrowedLoan || parsedTotal > unspentBorrowed);

    const loadHistory = useCallback(async () => {
        if (!userId) return;
        setHistoryLoading(true);
        const res = await fetchScanHistory(userId, expenses);
        setHistoryItems(res.items);
        setScansTableMissing(res.tableMissing);
        setHistoryLoading(false);
    }, [userId, expenses]);

    useEffect(() => {
        if (!userId) return;
        let active = true;
        fetchScanHistory(userId, expenses).then((res) => {
            if (!active) return;
            setHistoryItems(res.items);
            setScansTableMissing(res.tableMissing);
            setHistoryLoading(false);
        });
        return () => {
            active = false;
        };
    }, [userId, expenses]);

    // Clean up local object URL on replacement / unmount
    useEffect(() => {
        return () => {
            if (previewUrl && previewUrl.startsWith('blob:')) {
                URL.revokeObjectURL(previewUrl);
            }
        };
    }, [previewUrl]);

    const stopCameraStream = useCallback(() => {
        if (streamRef.current) {
            for (const track of streamRef.current.getTracks()) {
                track.stop();
            }
            streamRef.current = null;
        }
        setCameraReady(false);
    }, []);

    useEffect(() => {
        return () => stopCameraStream();
    }, [stopCameraStream]);

    const populateReviewFromExtraction = useCallback(
        (res: ScanPayExtractionResult) => {
            setMerchantName(res.merchantName);
            setTotalAmount(res.totalAmount !== null ? String(res.totalAmount) : '');
            setExpenseDate(res.receiptDate);
            setCategory(res.suggestedCategory.category || activeCategories[0]?.name || 'Other');
            if (res.paymentMethodHint) {
                setPaymentMethod(res.paymentMethodHint);
                const opt = PAYMENT_METHOD_OPTIONS.find((m) => m.id === res.paymentMethodHint);
                setAccountType(opt?.defaultAccount ?? 'none');
            }
            setReceiptNumber(res.receiptNumber);
            setSubtotal(res.subtotal !== null ? String(res.subtotal) : '');
            setTaxAmount(res.taxAmount !== null ? String(res.taxAmount) : '');
            setItems(res.items);
        },
        [activeCategories]
    );

    const resetScannerState = useCallback(
        async (removeStorageDraft: boolean) => {
            if (removeStorageDraft && uploadedPath && !savedResult) {
                await removeScanPayReceiptObject(userId, uploadedPath);
            }
            if (previewUrl && previewUrl.startsWith('blob:')) {
                URL.revokeObjectURL(previewUrl);
            }
            setSelectedFile(null);
            setPreviewUrl('');
            setMimeType('');
            setUploadedPath(null);
            setActiveScanId(null);
            setStage('idle');
            setScanError('');
            setOcrWarning('');
            setExtraction(null);
            setReviewOpen(false);
            setSaveError('');
            setSavedResult(null);
            lastScannedSigRef.current = '';
            setMerchantName('');
            setTotalAmount('');
            setExpenseDate('');
            setCategory(activeCategories[0]?.name ?? 'Other');
            setPaymentMethod('upi');
            setAccountType('bank');
            setReceiptNumber('');
            setSubtotal('');
            setTaxAmount('');
            setUserNotes('');
            setItems([]);
            setClientRequestId(generateUuid());
        },
        [uploadedPath, savedResult, userId, previewUrl, activeCategories]
    );

    const processReceiptFile = async (rawFile: File, forceRetry = false) => {
        const validation = validateReceiptUploadFile(rawFile);
        if (!validation.valid) {
            setScanError(validation.error || 'Unsupported file.');
            setStage('failed');
            return;
        }

        const fileSig = `${rawFile.name}:${rawFile.size}:${rawFile.lastModified}`;
        if (!forceRetry && lastScannedSigRef.current === fileSig && reviewOpen) {
            return; // Avoid duplicate OCR & storage uploads for identical active receipt
        }

        setSaveError('');
        setSavedResult(null);
        setScanError('');
        setOcrWarning('');
        setExtraction(null);
        setClientRequestId(generateUuid());

        // Clean up any previous unsaved draft upload
        if (uploadedPath && !savedResult) {
            await removeScanPayReceiptObject(userId, uploadedPath);
            setUploadedPath(null);
        }

        if (previewUrl && previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(previewUrl);
        }
        const localUrl = URL.createObjectURL(rawFile);
        setPreviewUrl(localUrl);
        setSelectedFile(rawFile);
        setMimeType(validation.mimeType);
        lastScannedSigRef.current = fileSig;

        // Step 1: Uploading Receipt
        setStage('uploading');
        let currentPath = uploadedPath;
        let fileForOcr = rawFile;
        let effectiveMime = validation.mimeType;

        if (!forceRetry || !currentPath) {
            const upRes = await uploadScanPayReceipt(userId, rawFile);
            if (upRes.error || !upRes.path) {
                setStage('failed');
                setScanError(
                    upRes.error ||
                        'Failed to upload receipt securely to Supabase Storage. Please check storage permissions and try again.'
                );
                return;
            }
            currentPath = upRes.path;
            fileForOcr = upRes.processedFile;
            effectiveMime = upRes.mimeType;
            setUploadedPath(currentPath);
            setSelectedFile(fileForOcr);
            setMimeType(effectiveMime);
        }

        const draft = await createScanRecord(userId, {
            receiptPath: currentPath,
            fileName: fileForOcr.name,
            fileSize: fileForOcr.size,
            mimeType: effectiveMime,
            scanStatus: 'processing',
        });
        setScansTableMissing(draft.tableMissing);
        const scanId = draft.scanId;
        setActiveScanId(scanId);

        // Step 2: Reading Receipt
        setStage('reading');
        const ocrRes = await runReceiptOcrRequest(
            fileForOcr,
            effectiveMime,
            activeCategoryNames
        );

        // Step 3: Extracting Information
        setStage('extracting');

        if (!ocrRes.extraction) {
            await updateScanRecord(userId, scanId, {
                scanStatus: 'failed',
                errorMessage: ocrRes.error,
            });
            setStage('failed');
            setReviewOpen(true); // Open manual review beside receipt preview so user can fill details manually!
            setOcrWarning(
                ocrRes.error ||
                    'OCR could not extract values from this receipt. You can retry scanning or enter the expense details manually below.'
            );
            void loadHistory();
            return;
        }

        // Step 4: Preparing Expense Details
        setStage('preparing');
        const ext = ocrRes.extraction;
        setExtraction(ext);
        populateReviewFromExtraction(ext);

        const warningList = [...ext.warnings];
        if (ext.uncertainFields.length > 0) {
            warningList.push(
                `Please verify low-confidence or missing fields: ${ext.uncertainFields.join(', ')}.`
            );
        }
        setOcrWarning(warningList.join(' '));

        await updateScanRecord(userId, scanId, {
            scanStatus: 'extracted',
            ocrProvider: ext.ocrProvider,
            merchantName: ext.merchantName || null,
            extractedAmount: ext.totalAmount,
            receiptDate: ext.receiptDate || null,
            receiptNumber: ext.receiptNumber || null,
            subtotal: ext.subtotal,
            taxAmount: ext.taxAmount,
            suggestedCategory: ext.suggestedCategory.category,
            paymentMethodHint: ext.paymentMethodHint,
            itemsJson: ext.items,
            confidenceJson: ext.confidence,
            errorMessage: null,
        });

        setStage('completed');
        setReviewOpen(true);
        void loadHistory();
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
            void processReceiptFile(file);
        }
    };

    const openCameraCapture = async () => {
        setCameraError('');
        setCameraModalOpen(true);

        if (
            typeof navigator === 'undefined' ||
            !navigator.mediaDevices ||
            typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
            setCameraError(
                'Browser live camera is unavailable in this environment. Use "Take Photo with Device Camera" below or upload a receipt image.'
            );
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }
            setCameraReady(true);
        } catch (err) {
            const name = err instanceof Error ? err.name : '';
            if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
                setCameraError(
                    'Camera permission was denied. Please allow camera access in browser settings or use the native photo picker below.'
                );
            } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
                setCameraError(
                    'No camera hardware was detected on this device. Please upload a receipt photo instead.'
                );
            } else {
                setCameraError(
                    'Unable to start live camera preview. Use the native camera picker or upload a file.'
                );
            }
        }
    };

    const handleSnapPhoto = () => {
        const video = videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight) return;

        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
            (blob) => {
                if (!blob) return;
                const capturedFile = new File(
                    [blob],
                    `scanpay-camera-${Date.now()}.jpg`,
                    { type: 'image/jpeg' }
                );
                stopCameraStream();
                setCameraModalOpen(false);
                void processReceiptFile(capturedFile);
            },
            'image/jpeg',
            0.9
        );
    };

    const handlePaymentMethodChange = (nextMethod: PaymentMethodId) => {
        setPaymentMethod(nextMethod);
        const opt = PAYMENT_METHOD_OPTIONS.find((m) => m.id === nextMethod);
        setAccountType(opt?.defaultAccount ?? 'none');
    };

    const handleItemChange = (
        index: number,
        field: keyof ScanPayExtractedItem,
        value: string
    ) => {
        setItems((prev) =>
            prev.map((it, idx) => {
                if (idx !== index) return it;
                if (field === 'name') return { ...it, name: value };
                const n = Number(value);
                return {
                    ...it,
                    [field]: value.trim() === '' || !Number.isFinite(n) ? null : n,
                };
            })
        );
    };

    const handleSaveExpense = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving || savedResult) return;

        setSaveError('');

        if (tablesMissing) {
            setSaveError('Run the Spendly database migration before saving expenses.');
            return;
        }
        if (!merchantName.trim()) {
            setSaveError('Merchant Name / Expense Title is required.');
            return;
        }
        if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
            setSaveError('Total Amount must be greater than zero.');
            return;
        }
        if (!expenseDate) {
            setSaveError('Expense Date is required.');
            return;
        }
        if (!category) {
            setSaveError('Expense Category is required.');
            return;
        }
        if (usesBorrowedFunds) {
            if (!selectedBorrowedLoan) {
                setSaveError('Select an active borrowed loan record.');
                return;
            }
            if (parsedTotal > unspentBorrowed) {
                setSaveError(
                    `Amount (${formatCurrency(parsedTotal)}) exceeds unspent borrowed funds (${formatCurrency(unspentBorrowed)}).`
                );
                return;
            }
        }
        if (isInsufficientCombined) {
            setSaveError(
                `Insufficient combined balance (${formatCurrency(combinedBalance)}). Cannot cover ${formatCurrency(parsedTotal)} cleanly.`
            );
            return;
        }

        setSaving(true);
        try {
            let finalReceiptPath = uploadedPath;
            if (!finalReceiptPath && selectedFile) {
                const retryUpload = await uploadScanPayReceipt(userId, selectedFile);
                if (retryUpload.error || !retryUpload.path) {
                    setSaveError(retryUpload.error || 'Receipt upload failed before saving.');
                    setSaving(false);
                    return;
                }
                finalReceiptPath = retryUpload.path;
                setUploadedPath(finalReceiptPath);
            }

            const cleanedItems = items.filter((it) => it.name.trim().length > 0);
            const fullDescription = buildScanPayExpenseDescription({
                userNotes,
                receiptNumber,
                subtotal,
                taxAmount,
                items: cleanedItems,
            });

            const res = await createExpense(
                userId,
                {
                    title: merchantName.trim(),
                    amount: parsedTotal,
                    category,
                    transaction_date: expenseDate,
                    payment_method: paymentMethod,
                    account_type: accountType === 'none' ? null : accountType,
                    description: fullDescription,
                    receipt_path: finalReceiptPath ?? null,
                    funding_source: usesBorrowedFunds ? 'borrowed' : 'personal',
                    custody_loan_id:
                        usesBorrowedFunds && selectedBorrowedLoan
                            ? selectedBorrowedLoan.id
                            : null,
                },
                clientRequestId
            );

            if (res.error || !res.expense) {
                setSaveError(res.error || 'Failed to save expense. Please retry.');
                return;
            }

            await updateScanRecord(userId, activeScanId, {
                scanStatus: 'saved',
                expenseId: res.expense.id,
                receiptPath: finalReceiptPath,
                merchantName: merchantName.trim(),
                extractedAmount: parsedTotal,
                receiptDate: expenseDate,
                receiptNumber,
                subtotal: subtotal ? Number(subtotal) : null,
                taxAmount: taxAmount ? Number(taxAmount) : null,
                suggestedCategory: category,
                paymentMethodHint: paymentMethod,
                itemsJson: cleanedItems,
            });

            const info: ExpenseSuccessInfo = {
                message:
                    res.savingsDeducted > 0
                        ? `Saved "${merchantName.trim()}" (${formatCurrency(
                              parsedTotal
                          )}): ${formatCurrency(
                              res.availableDeducted
                          )} from Available to Spend + ${formatCurrency(
                              res.savingsDeducted
                          )} from Savings.`
                        : `Saved receipt expense "${merchantName.trim()}" (${formatCurrency(
                              parsedTotal
                          )}).`,
                savingsUsed: res.savingsDeducted > 0,
                availableDeducted: res.availableDeducted,
                savingsDeducted: res.savingsDeducted,
                remainingAvailable: res.remainingAvailable,
                remainingSavings: res.remainingSavings,
            };

            setSavedResult({ expense: res.expense, info });
            onExpenseSaved(info.message, info);
            void loadHistory();
        } catch {
            setSaveError('Unexpected error while saving expense. Please retry safely.');
        } finally {
            setSaving(false);
        }
    };

    const handleOpenSignedReceipt = async (path: string | null) => {
        if (!path) return;
        const url = await getReceiptSignedUrl(path);
        if (url) {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    };

    const filteredHistory = useMemo(() => {
        const q = historySearch.trim().toLowerCase();
        return historyItems.filter((item) => {
            if (historyStatusFilter !== 'all' && item.scanStatus !== historyStatusFilter) {
                return false;
            }
            const refDate = item.receiptDate || item.scanDate;
            if (historyDateFrom && refDate < historyDateFrom) return false;
            if (historyDateTo && refDate > historyDateTo) return false;
            if (
                q &&
                !item.merchantName.toLowerCase().includes(q) &&
                !item.fileName.toLowerCase().includes(q) &&
                !(item.receiptNumber || '').toLowerCase().includes(q) &&
                !(item.suggestedCategory || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });
    }, [
        historyItems,
        historyStatusFilter,
        historyDateFrom,
        historyDateTo,
        historySearch,
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const activeStepIndex = PROGRESS_STEPS.findIndex((s) => s.id === stage);

    return (
        <div className="sc-container">
            {/* ScanPay Header Card */}
            <section className="dash-card sc-hero-card">
                <div className="sc-hero-head">
                    <div>
                        <div className="sc-badge-row">
                            <span className="sc-brand-pill">
                                <ScanLine size={13} /> SCANPAY
                            </span>
                            <span className="sc-tagline">
                                SCAN YOUR BILL. TRACK YOUR SPENDING.
                            </span>
                        </div>
                        <h3 className="sc-title">ScanPay</h3>
                        <p className="sc-subtitle">
                            Scan your receipts and automatically extract expense details. Every
                            expense requires your review and confirmation before saving.
                        </p>
                    </div>
                </div>

                {/* Upload / Camera Dropzone */}
                {!reviewOpen && !savedResult && (
                    <div
                        className={`sc-dropzone ${dragActive ? 'drag-active' : ''}`}
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragActive(true);
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={handleDrop}
                    >
                        <div className="sc-dropzone-icon">
                            <ScanLine size={28} />
                        </div>
                        <strong>Drop your receipt or GST invoice here</strong>
                        <p>
                            Supports JPG, JPEG, PNG, WebP, and PDF up to 5 MB • Private user-only
                            storage
                        </p>

                        <div className="sc-upload-actions">
                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={
                                    stage === 'uploading' ||
                                    stage === 'reading' ||
                                    stage === 'extracting' ||
                                    stage === 'preparing'
                                }
                            >
                                <Upload size={15} />
                                <span>Upload Receipt</span>
                            </button>

                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => void openCameraCapture()}
                                disabled={
                                    stage === 'uploading' ||
                                    stage === 'reading' ||
                                    stage === 'extracting' ||
                                    stage === 'preparing'
                                }
                            >
                                <Camera size={15} />
                                <span>Take Photo</span>
                            </button>

                            <input
                                ref={fileInputRef}
                                type="file"
                                className="sc-hidden-input"
                                accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                                onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) void processReceiptFile(f);
                                }}
                            />

                            <input
                                ref={nativeCameraRef}
                                type="file"
                                className="sc-hidden-input"
                                accept="image/*"
                                capture="environment"
                                onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) void processReceiptFile(f);
                                }}
                            />
                        </div>
                    </div>
                )}

                {/* Selected File Info Bar + Processing Progress */}
                {selectedFile && (
                    <div className="sc-file-strip">
                        <div className="sc-file-meta">
                            <FileText size={16} />
                            <div>
                                <strong>{selectedFile.name}</strong>
                                <small>
                                    {formatBytesCompact(selectedFile.size)} •{' '}
                                    {mimeType === 'application/pdf' ? 'PDF Document' : 'Image'}
                                    {uploadedPath ? ' • Stored privately' : ''}
                                </small>
                            </div>
                        </div>

                        <div className="sc-file-btns">
                            {!savedResult && (
                                <>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        Replace Receipt
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn"
                                        onClick={() => void processReceiptFile(selectedFile, true)}
                                    >
                                        <RefreshCw size={12} /> Retry OCR
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline sp-xs-btn danger"
                                        onClick={() => void resetScannerState(true)}
                                    >
                                        <Trash2 size={12} /> Remove
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* Live OCR Pipeline Stepper */}
                {(stage === 'uploading' ||
                    stage === 'reading' ||
                    stage === 'extracting' ||
                    stage === 'preparing' ||
                    stage === 'completed') && (
                    <div className="sc-progress-panel" role="status">
                        <div className="sc-progress-steps">
                            {PROGRESS_STEPS.map((st, idx) => {
                                const done =
                                    stage === 'completed' ||
                                    (activeStepIndex >= 0 && idx < activeStepIndex);
                                const active =
                                    stage !== 'completed' && idx === activeStepIndex;
                                return (
                                    <div
                                        key={st.id}
                                        className={`sc-step ${done ? 'done' : ''} ${
                                            active ? 'active' : ''
                                        }`}
                                    >
                                        <span className="sc-step-dot">
                                            {done ? <CheckCircle2 size={13} /> : idx + 1}
                                        </span>
                                        <span>{st.label}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {scanError && (
                    <div className="sc-alert error" role="alert">
                        <AlertCircle size={16} />
                        <div>
                            <strong>Receipt processing error</strong>
                            <p>{scanError}</p>
                        </div>
                    </div>
                )}

                {ocrWarning && (
                    <div className="sc-alert warning" role="status">
                        <AlertTriangle size={16} />
                        <div>
                            <strong>OCR Notice &amp; Manual Verification</strong>
                            <p>{ocrWarning}</p>
                        </div>
                    </div>
                )}
            </section>

            {/* Saved Success Banner */}
            {savedResult && (
                <section className="dash-card sc-success-card" role="status">
                    <div className="sc-success-left">
                        <CheckCircle2 size={24} className="inc" />
                        <div>
                            <h3>Expense Saved to Spendly</h3>
                            <p>{savedResult.info.message}</p>
                        </div>
                    </div>
                    <div className="sc-success-actions">
                        <button
                            type="button"
                            className="dash-btn-outline"
                            onClick={() => onOpenAllExpenses(savedResult.expense.title)}
                        >
                            View in All Expenses
                        </button>
                        <button
                            type="button"
                            className="dash-btn-primary"
                            onClick={() => void resetScannerState(false)}
                        >
                            <RotateCcw size={14} /> Scan Another Receipt
                        </button>
                    </div>
                </section>
            )}

            {/* Review & Edit Workspace: Preview Alongside Form */}
            {reviewOpen && !savedResult && selectedFile && (
                <section className="sc-review-grid">
                    {/* Left Column: Receipt Preview & Extraction Confidence Summary */}
                    <div className="dash-card sc-preview-card">
                        <div className="dash-card-head">
                            <h3>Receipt Preview</h3>
                            {uploadedPath && (
                                <button
                                    type="button"
                                    className="dash-link-btn"
                                    onClick={() => void handleOpenSignedReceipt(uploadedPath)}
                                >
                                    Open Full <ExternalLink size={12} />
                                </button>
                            )}
                        </div>

                        {mimeType === 'application/pdf' ? (
                            <div className="sc-pdf-preview">
                                <FileText size={38} />
                                <strong>{selectedFile.name}</strong>
                                <p>PDF document uploaded securely to private receipt storage.</p>
                                {previewUrl && (
                                    <a
                                        href={previewUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="dash-btn-outline"
                                    >
                                        Preview PDF
                                    </a>
                                )}
                            </div>
                        ) : (
                            <div className="sc-img-frame">
                                {previewUrl && (
                                    <img
                                        src={previewUrl}
                                        alt="Uploaded receipt preview"
                                        className="sc-preview-img"
                                    />
                                )}
                            </div>
                        )}

                        {extraction && (
                            <div className="sc-ocr-summary-box">
                                <div className="sc-ocr-summary-head">
                                    <strong>Extracted Summary ({extraction.ocrProvider})</strong>
                                </div>
                                <p className="sc-cat-reason">
                                    <Sparkles size={13} />{' '}
                                    <span>
                                        Category suggestion:{' '}
                                        <b>{extraction.suggestedCategory.category}</b> —{' '}
                                        {extraction.suggestedCategory.reason}
                                    </span>
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Right Column: Review & Edit Expense Form */}
                    <form className="dash-card sc-form-card" onSubmit={handleSaveExpense}>
                        <div className="dash-card-head">
                            <div>
                                <h3>Review &amp; Confirm Expense</h3>
                                <p className="sp-page-sub">
                                    Edit any field below before clicking Save Expense.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="dash-btn-outline sp-xs-btn"
                                onClick={() => void resetScannerState(true)}
                            >
                                Cancel
                            </button>
                        </div>

                        <div className="sc-form-grid">
                            <label>
                                <span className="sc-label-row">
                                    Merchant Name / Title *
                                    {renderConfidenceBadge(extraction?.confidence.merchantName)}
                                </span>
                                <input
                                    type="text"
                                    placeholder="Enter merchant or store name"
                                    value={merchantName}
                                    onChange={(e) => setMerchantName(e.target.value)}
                                    required
                                />
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    Total Amount *
                                    {renderConfidenceBadge(extraction?.confidence.totalAmount)}
                                </span>
                                <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={totalAmount}
                                    onChange={(e) => setTotalAmount(e.target.value)}
                                    required
                                />
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    Expense Date *
                                    {renderConfidenceBadge(extraction?.confidence.receiptDate)}
                                </span>
                                <div className="sc-date-input-row">
                                    <input
                                        type="date"
                                        value={expenseDate}
                                        onChange={(e) => setExpenseDate(e.target.value)}
                                        required
                                    />
                                    {!expenseDate && (
                                        <button
                                            type="button"
                                            className="dash-btn-outline sp-xs-btn"
                                            onClick={() => setExpenseDate(todayIso)}
                                        >
                                            Use Today
                                        </button>
                                    )}
                                </div>
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    Expense Category *
                                    {extraction && (
                                        <span className="sc-conf-pill info">Suggested</span>
                                    )}
                                </span>
                                <select
                                    value={category}
                                    onChange={(e) => setCategory(e.target.value)}
                                    required
                                >
                                    {activeCategories.map((c) => (
                                        <option key={c.id} value={c.name}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    Payment Method *
                                    {renderConfidenceBadge(extraction?.confidence.paymentMethod)}
                                </span>
                                <select
                                    value={paymentMethod}
                                    onChange={(e) =>
                                        handlePaymentMethodChange(
                                            e.target.value as PaymentMethodId
                                        )
                                    }
                                    required
                                >
                                    {PAYMENT_METHOD_OPTIONS.map((m) => (
                                        <option key={m.id} value={m.id}>
                                            {m.label}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label>
                                <span className="sc-label-row">Deduct From Account</span>
                                <select
                                    value={accountType}
                                    onChange={(e) =>
                                        setAccountType(e.target.value as AccountKind | 'none')
                                    }
                                >
                                    <option value="cash">
                                        Cash ({formatCurrency(Number(cashBal))})
                                    </option>
                                    <option value="bank">
                                        Bank ({formatCurrency(Number(bankBal))})
                                    </option>
                                    <option value="none">No Account Deduction</option>
                                </select>
                            </label>

                            <label>
                                <span className="sc-label-row">Funding Source</span>
                                <select
                                    value={fundingSource}
                                    onChange={(e) =>
                                        setFundingSource(
                                            e.target.value as 'personal' | 'borrowed'
                                        )
                                    }
                                >
                                    <option value="personal">Personal Funds</option>
                                    <option value="borrowed">Borrowed Funds (Custody Loan)</option>
                                </select>
                            </label>

                            {usesBorrowedFunds && (
                                <label>
                                    <span className="sc-label-row">Borrowed Loan *</span>
                                    <select
                                        value={selectedBorrowedLoan?.id ?? ''}
                                        onChange={(e) => setCustodyLoanId(e.target.value)}
                                        required
                                    >
                                        {borrowedLoans.length === 0 ? (
                                            <option value="">No unspent borrowed loans</option>
                                        ) : (
                                            borrowedLoans.map((l) => (
                                                <option key={l.id} value={l.id}>
                                                    {l.lender_name} — Unspent{' '}
                                                    {formatCurrency(
                                                        Math.max(
                                                            0,
                                                            Number(l.principal_amount) -
                                                                Number(l.amount_spent)
                                                        )
                                                    )}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                </label>
                            )}

                            <label>
                                <span className="sc-label-row">
                                    Receipt / Invoice No.
                                    {renderConfidenceBadge(extraction?.confidence.receiptNumber)}
                                </span>
                                <input
                                    type="text"
                                    placeholder="Optional invoice number"
                                    value={receiptNumber}
                                    onChange={(e) => setReceiptNumber(e.target.value)}
                                />
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    Subtotal
                                    {renderConfidenceBadge(extraction?.confidence.subtotal)}
                                </span>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={subtotal}
                                    onChange={(e) => setSubtotal(e.target.value)}
                                />
                            </label>

                            <label>
                                <span className="sc-label-row">
                                    GST / Tax
                                    {renderConfidenceBadge(extraction?.confidence.taxAmount)}
                                </span>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={taxAmount}
                                    onChange={(e) => setTaxAmount(e.target.value)}
                                />
                            </label>
                        </div>

                        <label className="sc-full-field">
                            <span className="sc-label-row">Description / Notes</span>
                            <textarea
                                rows={2}
                                placeholder="Additional notes about this expense..."
                                value={userNotes}
                                onChange={(e) => setUserNotes(e.target.value)}
                            />
                        </label>

                        {/* Individual Items Table */}
                        <div className="sc-items-box">
                            <div className="sc-items-head">
                                <strong>Line Items ({items.length})</strong>
                                <button
                                    type="button"
                                    className="dash-link-btn"
                                    onClick={() =>
                                        setItems((prev) => [
                                            ...prev,
                                            {
                                                name: '',
                                                quantity: 1,
                                                unitPrice: null,
                                                totalPrice: null,
                                            },
                                        ])
                                    }
                                >
                                    <Plus size={13} /> Add Item
                                </button>
                            </div>

                            {items.length > 0 && (
                                <div className="sc-items-list">
                                    {items.map((it, idx) => (
                                        <div key={idx} className="sc-item-row">
                                            <input
                                                type="text"
                                                placeholder="Item description"
                                                value={it.name}
                                                onChange={(e) =>
                                                    handleItemChange(idx, 'name', e.target.value)
                                                }
                                            />
                                            <input
                                                type="number"
                                                placeholder="Qty"
                                                min="0"
                                                step="0.01"
                                                value={it.quantity ?? ''}
                                                onChange={(e) =>
                                                    handleItemChange(
                                                        idx,
                                                        'quantity',
                                                        e.target.value
                                                    )
                                                }
                                            />
                                            <input
                                                type="number"
                                                placeholder="Price"
                                                min="0"
                                                step="0.01"
                                                value={it.totalPrice ?? ''}
                                                onChange={(e) =>
                                                    handleItemChange(
                                                        idx,
                                                        'totalPrice',
                                                        e.target.value
                                                    )
                                                }
                                            />
                                            <button
                                                type="button"
                                                className="sc-remove-item-btn"
                                                onClick={() =>
                                                    setItems((prev) =>
                                                        prev.filter((_, i) => i !== idx)
                                                    )
                                                }
                                                aria-label="Remove item"
                                            >
                                                <X size={13} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Live Balance / Savings Fallback Check */}
                        {!usesBorrowedFunds && usesAccountFunds && (
                            <div className="sp-coverage-box">
                                <div className="sp-coverage-stats">
                                    <span>
                                        Available: <strong>{formatCurrency(availableToSpend)}</strong>
                                    </span>
                                    <span>
                                        Savings: <strong>{formatCurrency(reservedSavings)}</strong>
                                    </span>
                                    <span>
                                        Combined: <strong>{formatCurrency(combinedBalance)}</strong>
                                    </span>
                                </div>
                                {previewSavingsDeduct > 0 && !isInsufficientCombined && (
                                    <div className="sp-fallback-preview">
                                        <Info size={14} style={{ flexShrink: 0 }} />
                                        <span>
                                            Deducts {formatCurrency(previewAvailDeduct)} from
                                            Available + {formatCurrency(previewSavingsDeduct)} from
                                            Savings fallback.
                                        </span>
                                    </div>
                                )}
                                {isInsufficientCombined && (
                                    <div className="sc-alert error">
                                        <ShieldAlert size={14} />
                                        <span>
                                            Insufficient combined balance ({formatCurrency(combinedBalance)}) for {formatCurrency(parsedTotal)}.
                                        </span>
                                    </div>
                                )}
                            </div>
                        )}

                        {usesBorrowedFunds && isInsufficientBorrowed && (
                            <div className="sc-alert error">
                                <ShieldAlert size={14} />
                                <span>
                                    Select a borrowed loan with at least{' '}
                                    {formatCurrency(parsedTotal)} unspent funds.
                                </span>
                            </div>
                        )}

                        {saveError && (
                            <div className="sc-alert error" role="alert">
                                <AlertCircle size={15} />
                                <span>{saveError}</span>
                            </div>
                        )}

                        <div className="sc-form-footer">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => void resetScannerState(true)}
                                disabled={saving}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="dash-btn-primary"
                                disabled={saving}
                            >
                                {saving ? 'Saving Expense...' : 'Save Expense'}
                            </button>
                        </div>
                    </form>
                </section>
            )}

            {/* Scan History Section */}
            <section className="dash-card sc-history-card">
                <div className="dash-card-head dash-card-head-wrap">
                    <div>
                        <h3>Scan History ({filteredHistory.length})</h3>
                        <p className="sp-page-sub">
                            Private user receipts &amp; associated Spendly expense records (no
                            duplicate transactions)
                        </p>
                    </div>
                    <button
                        type="button"
                        className="dash-btn-outline sp-xs-btn"
                        onClick={() => void loadHistory()}
                        disabled={historyLoading}
                    >
                        <RefreshCw size={13} className={historyLoading ? 'sp-spin' : ''} /> Refresh
                    </button>
                </div>

                {scansTableMissing && (
                    <div className="cal-setup-banner">
                        <AlertCircle size={15} />
                        <span>
                            Run{' '}
                            <code>
                                supabase/migrations/20261221_create_scanpay_receipt_scans.sql
                            </code>{' '}
                            in Supabase SQL Editor to store full OCR metadata, failed scan logs, and
                            itemized history. Saved receipt attachments still appear automatically
                            below.
                        </span>
                    </div>
                )}

                <div className="sc-history-filters">
                    <div className="cal-search-box">
                        <Search size={14} />
                        <input
                            type="text"
                            placeholder="Search merchant, file name, invoice #..."
                            value={historySearch}
                            onChange={(e) => setHistorySearch(e.target.value)}
                        />
                    </div>

                    <select
                        className="cal-filter-select"
                        value={historyStatusFilter}
                        onChange={(e) =>
                            setHistoryStatusFilter(
                                e.target.value as 'all' | ScanHistoryItem['scanStatus']
                            )
                        }
                    >
                        <option value="all">All Statuses</option>
                        <option value="saved">Saved to Spendly</option>
                        <option value="extracted">Needs Review</option>
                        <option value="failed">Scan Failed / Manual</option>
                    </select>

                    <label className="sp-date-filter">
                        <span>FROM</span>
                        <input
                            type="date"
                            value={historyDateFrom}
                            onChange={(e) => setHistoryDateFrom(e.target.value)}
                        />
                    </label>
                    <label className="sp-date-filter">
                        <span>TO</span>
                        <input
                            type="date"
                            value={historyDateTo}
                            onChange={(e) => setHistoryDateTo(e.target.value)}
                        />
                    </label>
                </div>

                {historyLoading ? (
                    <div className="dash-skel" style={{ height: '140px' }} />
                ) : filteredHistory.length === 0 ? (
                    <div className="dash-empty-box compact">
                        No scanned receipts match your current filters.
                    </div>
                ) : (
                    <>
                        <div className="dash-table-wrap sc-desktop-table">
                            <table className="dash-table">
                                <thead>
                                    <tr>
                                        <th>Receipt</th>
                                        <th>Merchant</th>
                                        <th>Amount</th>
                                        <th>Receipt Date</th>
                                        <th>Scan Date</th>
                                        <th>Status</th>
                                        <th>Associated Expense</th>
                                        <th className="align-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredHistory.map((item) => (
                                        <tr key={item.id}>
                                            <td>
                                                <div className="sc-thumb-cell">
                                                    {item.thumbnailUrl ? (
                                                        <img
                                                            src={item.thumbnailUrl}
                                                            alt={item.fileName}
                                                            className="sc-thumb-img"
                                                        />
                                                    ) : (
                                                        <span className="sc-thumb-placeholder">
                                                            <FileText size={15} />
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td>
                                                <div className="sc-hist-merchant">
                                                    <strong>{item.merchantName}</strong>
                                                    <small>
                                                        {item.receiptNumber
                                                            ? `#${item.receiptNumber}`
                                                            : item.fileName}
                                                    </small>
                                                </div>
                                            </td>
                                            <td>
                                                {item.amount !== null
                                                    ? formatCurrency(item.amount)
                                                    : '—'}
                                            </td>
                                            <td>
                                                {item.receiptDate
                                                    ? formatShortDate(item.receiptDate)
                                                    : '—'}
                                            </td>
                                            <td>{formatShortDate(item.scanDate)}</td>
                                            <td>
                                                <span className={`sc-status-pill ${item.scanStatus}`}>
                                                    {item.scanStatus === 'saved'
                                                        ? 'Saved'
                                                        : item.scanStatus === 'extracted'
                                                          ? 'Extracted'
                                                          : item.scanStatus === 'failed'
                                                            ? 'Failed / Manual'
                                                            : item.scanStatus}
                                                </span>
                                            </td>
                                            <td>
                                                {item.expense ? (
                                                    <button
                                                        type="button"
                                                        className="dash-link-btn"
                                                        onClick={() =>
                                                            onOpenAllExpenses(item.expense?.title)
                                                        }
                                                    >
                                                        {item.expense.category} •{' '}
                                                        {getPaymentMethodLabel(
                                                            item.expense.payment_method
                                                        )}
                                                    </button>
                                                ) : (
                                                    <span className="dash-muted">Not saved</span>
                                                )}
                                            </td>
                                            <td className="align-right">
                                                <div className="cal-row-actions">
                                                    {item.receiptPath && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                void handleOpenSignedReceipt(
                                                                    item.receiptPath
                                                                )
                                                            }
                                                            title="Open receipt file"
                                                        >
                                                            <ExternalLink size={13} />
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => setDetailModalItem(item)}
                                                        title="View extracted details"
                                                    >
                                                        <Eye size={13} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="sc-mobile-history">
                            {filteredHistory.map((item) => (
                                <div key={item.id} className="sc-mobile-card">
                                    <div className="sc-mobile-top">
                                        <div className="sc-mobile-title-row">
                                            {item.thumbnailUrl ? (
                                                <img
                                                    src={item.thumbnailUrl}
                                                    alt={item.fileName}
                                                    className="sc-thumb-img"
                                                />
                                            ) : (
                                                <span className="sc-thumb-placeholder">
                                                    <FileText size={15} />
                                                </span>
                                            )}
                                            <div>
                                                <strong>{item.merchantName}</strong>
                                                <small>{formatShortDate(item.scanDate)}</small>
                                            </div>
                                        </div>
                                        <span className={`sc-status-pill ${item.scanStatus}`}>
                                            {item.scanStatus}
                                        </span>
                                    </div>

                                    <div className="sc-mobile-meta">
                                        <span>
                                            Amount:{' '}
                                            <b>
                                                {item.amount !== null
                                                    ? formatCurrency(item.amount)
                                                    : '—'}
                                            </b>
                                        </span>
                                        <span>
                                            Receipt Date:{' '}
                                            <b>
                                                {item.receiptDate
                                                    ? formatShortDate(item.receiptDate)
                                                    : '—'}
                                            </b>
                                        </span>
                                    </div>

                                    <div className="sc-mobile-actions">
                                        {item.receiptPath && (
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-xs-btn"
                                                onClick={() =>
                                                    void handleOpenSignedReceipt(item.receiptPath)
                                                }
                                            >
                                                <ExternalLink size={12} /> Open Receipt
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className="dash-btn-outline sp-xs-btn"
                                            onClick={() => setDetailModalItem(item)}
                                        >
                                            <Eye size={12} /> Details
                                        </button>
                                        {item.expense && (
                                            <button
                                                type="button"
                                                className="dash-btn-outline sp-xs-btn"
                                                onClick={() =>
                                                    onOpenAllExpenses(item.expense?.title)
                                                }
                                            >
                                                View Expense
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </section>

            {/* Camera Capture Modal */}
            {cameraModalOpen && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal sc-camera-modal">
                        <div className="dash-card-head">
                            <h3>Capture Physical Receipt</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => {
                                    stopCameraStream();
                                    setCameraModalOpen(false);
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {cameraError ? (
                            <div className="sc-alert warning">
                                <AlertTriangle size={16} />
                                <div>
                                    <strong>Camera Access Issue</strong>
                                    <p>{cameraError}</p>
                                </div>
                            </div>
                        ) : (
                            <div className="sc-video-wrap">
                                <video ref={videoRef} playsInline muted className="sc-video" />
                            </div>
                        )}

                        <div className="cal-modal-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => {
                                    stopCameraStream();
                                    setCameraModalOpen(false);
                                    nativeCameraRef.current?.click();
                                }}
                            >
                                Use Native Device Camera
                            </button>
                            {cameraReady && (
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={handleSnapPhoto}
                                >
                                    <Camera size={15} /> Capture Photo
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Scan Detail Modal */}
            {detailModalItem && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Scan Details — {detailModalItem.merchantName}</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDetailModalItem(null)}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="dash-stat-list">
                            <div>
                                <span>File Name</span>
                                <strong>{detailModalItem.fileName}</strong>
                            </div>
                            <div>
                                <span>Scan Status</span>
                                <strong>{detailModalItem.scanStatus}</strong>
                            </div>
                            <div>
                                <span>OCR Provider</span>
                                <strong>{detailModalItem.ocrProvider || '—'}</strong>
                            </div>
                            <div>
                                <span>Receipt / Invoice No.</span>
                                <strong>{detailModalItem.receiptNumber || '—'}</strong>
                            </div>
                            <div>
                                <span>Subtotal</span>
                                <strong>
                                    {detailModalItem.subtotal !== null
                                        ? formatCurrency(detailModalItem.subtotal)
                                        : '—'}
                                </strong>
                            </div>
                            <div>
                                <span>GST / Tax</span>
                                <strong>
                                    {detailModalItem.taxAmount !== null
                                        ? formatCurrency(detailModalItem.taxAmount)
                                        : '—'}
                                </strong>
                            </div>
                            <div>
                                <span>Total Amount</span>
                                <strong>
                                    {detailModalItem.amount !== null
                                        ? formatCurrency(detailModalItem.amount)
                                        : '—'}
                                </strong>
                            </div>
                            {detailModalItem.errorMessage && (
                                <div>
                                    <span>Scan Note</span>
                                    <strong>{detailModalItem.errorMessage}</strong>
                                </div>
                            )}
                        </div>

                        {detailModalItem.items.length > 0 && (
                            <div className="sc-detail-items">
                                <strong>Extracted Items</strong>
                                <ul>
                                    {detailModalItem.items.map((it, idx) => (
                                        <li key={idx}>
                                            <span>
                                                {it.name}
                                                {it.quantity ? ` × ${it.quantity}` : ''}
                                            </span>
                                            <b>
                                                {it.totalPrice !== null
                                                    ? formatCurrency(it.totalPrice)
                                                    : '—'}
                                            </b>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        <div className="cal-modal-actions">
                            {detailModalItem.receiptPath && (
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() =>
                                        void handleOpenSignedReceipt(detailModalItem.receiptPath)
                                    }
                                >
                                    <ExternalLink size={14} /> Open Private Receipt
                                </button>
                            )}
                            {detailModalItem.expense && (
                                <button
                                    type="button"
                                    className="dash-btn-primary"
                                    onClick={() => {
                                        const t = detailModalItem.expense?.title;
                                        setDetailModalItem(null);
                                        onOpenAllExpenses(t);
                                    }}
                                >
                                    Open Linked Expense
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
