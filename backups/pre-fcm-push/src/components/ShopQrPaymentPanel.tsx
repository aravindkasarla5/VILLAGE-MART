import React, { useEffect, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  ImagePlus,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { db } from "../lib/firebase";
import { cn } from "../lib/utils";
import {
  OcrAnalysisResult,
  QrShopProofState,
  SuspiciousAlertType,
  analyzePaymentScreenshotApi,
  generateDynamicUpiQrDataUrl,
  isValidDisplayQrUrl,
  isValidPlausibleUtrClient,
  logSuspiciousPaymentAlert,
  normalizeUtrClient,
  prepareProofImages,
} from "../lib/smartPaymentService";

export interface ShopCheckoutGroup {
  shopId: string;
  shopName: string;
  amount: number;
  items: Array<{
    itemType?: "product" | "combo";
    productId?: string;
    comboId?: string;
    quantity: number;
  }>;
}

interface ShopQrPaymentPanelProps {
  shops: ShopCheckoutGroup[];
  customerId: string;
  customerName: string;
  customerEmail?: string;
  proofs: Record<string, QrShopProofState>;
  onProofChange: (shopId: string, next: QrShopProofState) => void;
  onChangePaymentMethod: () => void;
  orderId?: string;
}

interface ShopQrRecord {
  loading: boolean;
  name: string;
  upiQrUrl: string;
  upiId: string;
  dynamicQrDataUrl: string;
  error?: string;
}

export default function ShopQrPaymentPanel({
  shops,
  customerId,
  customerName,
  customerEmail,
  proofs,
  onProofChange,
  onChangePaymentMethod,
  orderId,
}: ShopQrPaymentPanelProps) {
  const [activeShopId, setActiveShopId] = useState<string>(shops[0]?.shopId || "");
  const [shopRecords, setShopRecords] = useState<Record<string, ShopQrRecord>>({});
  const [qrModeByShop, setQrModeByShop] = useState<Record<string, "uploaded" | "dynamic">>({});
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [popupAlert, setPopupAlert] = useState<{
    title: string;
    message: string;
    tone: "error" | "warning";
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (shops.length > 0 && !shops.some((s) => s.shopId === activeShopId)) {
      setActiveShopId(shops[0].shopId);
    }
  }, [shops, activeShopId]);

  // Fetch exact shop-specific QR configuration for each shop in cart/order
  useEffect(() => {
    let cancelled = false;

    const loadShops = async () => {
      for (const s of shops) {
        setShopRecords((prev) => ({
          ...prev,
          [s.shopId]: prev[s.shopId] || {
            loading: true,
            name: s.shopName,
            upiQrUrl: "",
            upiId: "",
            dynamicQrDataUrl: "",
          },
        }));

        try {
          const snap = await getDoc(doc(db, "shops", s.shopId));
          if (cancelled) return;
          const data = snap.exists() ? (snap.data() as any) : null;
          const uploadedQr = isValidDisplayQrUrl(data?.upiQrUrl)
            ? String(data.upiQrUrl).trim()
            : "";
          const upiId = typeof data?.upiId === "string" ? data.upiId.trim() : "";
          const resolvedName = String(data?.name || s.shopName || "Village Shop");

          let dynamicQrDataUrl = "";
          if (upiId) {
            try {
              dynamicQrDataUrl = await generateDynamicUpiQrDataUrl(
                upiId,
                resolvedName,
                s.amount
              );
            } catch {
              dynamicQrDataUrl = "";
            }
          }

          if (cancelled) return;
          const available = Boolean(uploadedQr || dynamicQrDataUrl);
          setShopRecords((prev) => ({
            ...prev,
            [s.shopId]: {
              loading: false,
              name: resolvedName,
              upiQrUrl: uploadedQr,
              upiId,
              dynamicQrDataUrl,
            },
          }));
          setQrModeByShop((prev) => ({
            ...prev,
            [s.shopId]: prev[s.shopId] || (uploadedQr ? "uploaded" : "dynamic"),
          }));

          const current = proofs[s.shopId];
          onProofChange(s.shopId, {
            shopId: s.shopId,
            shopName: resolvedName,
            expectedAmount: s.amount,
            screenshotPreviewUrl: current?.screenshotPreviewUrl || "",
            storageScreenshotUrl: current?.storageScreenshotUrl || "",
            screenshotHash: current?.screenshotHash || "",
            utrNumber: current?.utrNumber || "",
            ocrResult: current?.ocrResult || null,
            analyzing: current?.analyzing || false,
            uploadedSuccess: current?.uploadedSuccess || false,
            manualUtrMode: current?.manualUtrMode || false,
            shopQrAvailable: available,
          });
        } catch {
          if (cancelled) return;
          setShopRecords((prev) => ({
            ...prev,
            [s.shopId]: {
              loading: false,
              name: s.shopName,
              upiQrUrl: "",
              upiId: "",
              dynamicQrDataUrl: "",
              error: "Could not load shop QR configuration.",
            },
          }));
        }
      }
    };

    loadShops();
    return () => {
      cancelled = true;
    };
  }, [shops.map((s) => `${s.shopId}:${s.amount}`).join("|")]);

  const activeShop = shops.find((s) => s.shopId === activeShopId) || shops[0];
  if (!activeShop) return null;

  const shopInfo = shopRecords[activeShop.shopId];
  const proof: QrShopProofState = proofs[activeShop.shopId] || {
    shopId: activeShop.shopId,
    shopName: shopInfo?.name || activeShop.shopName,
    expectedAmount: activeShop.amount,
    screenshotPreviewUrl: "",
    storageScreenshotUrl: "",
    screenshotHash: "",
    utrNumber: "",
    ocrResult: null,
    analyzing: false,
    uploadedSuccess: false,
    manualUtrMode: false,
    shopQrAvailable: Boolean(shopInfo?.upiQrUrl || shopInfo?.dynamicQrDataUrl),
  };

  const hasUploadedQr = Boolean(shopInfo?.upiQrUrl);
  const hasDynamicQr = Boolean(shopInfo?.dynamicQrDataUrl);
  const qrAvailable = hasUploadedQr || hasDynamicQr;
  const activeQrMode =
    qrModeByShop[activeShop.shopId] === "dynamic" && hasDynamicQr
      ? "dynamic"
      : hasUploadedQr
      ? "uploaded"
      : "dynamic";
  const displayedQrSrc = activeQrMode === "uploaded" ? shopInfo?.upiQrUrl : shopInfo?.dynamicQrDataUrl;

  const triggerSuspiciousLog = async (
    result: OcrAnalysisResult,
    storageScreenshotUrl: string
  ) => {
    let alertType: SuspiciousAlertType = "manual_review";
    let severity: "low" | "medium" | "high" | "critical" = "medium";

    if (result.duplicateUtr) {
      alertType = "duplicate_utr";
      severity = "critical";
    } else if (result.duplicateScreenshot) {
      alertType = "reused_screenshot";
      severity = "critical";
    } else if (result.verdict === "amount_mismatch") {
      alertType = "amount_mismatch";
      severity = "high";
    } else if (result.verdict === "failed_transaction") {
      alertType = "failed_transaction";
      severity = "high";
    } else if (result.verdict === "wrong_screenshot") {
      alertType = "invalid_screenshot";
      severity = "high";
    } else if (result.verdict === "unreadable") {
      alertType = "unreadable_screenshot";
      severity = "medium";
    } else if (result.recentFailedAttempts >= 3) {
      alertType = "repeated_failures";
      severity = "high";
    }

    await logSuspiciousPaymentAlert({
      orderId,
      shopId: activeShop.shopId,
      shopName: shopInfo?.name || activeShop.shopName,
      customerId,
      customerName,
      customerEmail,
      orderAmount: activeShop.amount,
      extractedAmount: result.extractedAmount,
      extractedUtr: result.utrNumber,
      screenshotHash: result.screenshotHash,
      paymentScreenshotUrl: storageScreenshotUrl,
      alertType,
      severity,
      reason: result.suspiciousReasons.join(" · ") || result.userMessage,
      paymentStatus: "flagged",
      notifyShopkeeper: severity === "high" || severity === "critical",
    });
  };

  const runOcrAnalysis = async (
    ocrDataUrl: string,
    storageDataUrl: string,
    baseProof: QrShopProofState
  ) => {
    onProofChange(activeShop.shopId, {
      ...baseProof,
      analyzing: true,
      ocrResult: null,
    });

    try {
      const result = await analyzePaymentScreenshotApi({
        imageDataUrl: ocrDataUrl,
        shopId: activeShop.shopId,
        cartItems: orderId ? undefined : activeShop.items,
        expectedAmount: activeShop.amount,
        orderId,
      });

      const nextProof: QrShopProofState = {
        ...baseProof,
        analyzing: false,
        screenshotHash: result.screenshotHash || "",
        utrNumber: result.utrNumber || "",
        ocrResult: result,
        manualUtrMode: result.verdict === "manual_review" && !result.utrNumber,
        shopQrAvailable: true,
      };
      onProofChange(activeShop.shopId, nextProof);

      if (result.isSuspicious) {
        triggerSuspiciousLog(result, storageDataUrl);
      }

      if (result.verdict === "wrong_screenshot" || result.verdict === "failed_transaction") {
        setPopupAlert({
          title:
            result.verdict === "failed_transaction"
              ? "Failed / Cancelled Payment Screenshot"
              : "Invalid Payment Screenshot",
          message:
            result.verdict === "failed_transaction"
              ? result.userMessage
              : "Uploaded screenshot is wrong. Please check and upload the correct payment screenshot.",
          tone: "error",
        });
      } else if (result.verdict === "duplicate") {
        setPopupAlert({
          title: "Duplicate Payment Detected",
          message:
            "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
          tone: "error",
        });
      } else if (result.verdict === "amount_mismatch") {
        setPopupAlert({
          title: "Payment Amount Mismatch",
          message:
            "Payment amount does not match your order total. Please check your payment screenshot.",
          tone: "warning",
        });
      } else if (result.verdict === "unreadable") {
        setPopupAlert({
          title: "Screenshot Unreadable",
          message: "Unable to read payment details. Please upload a clearer screenshot.",
          tone: "warning",
        });
      }
    } catch (err: any) {
      const fallbackMsg =
        err?.message || "Unable to read payment details. Please upload a clearer screenshot.";
      onProofChange(activeShop.shopId, {
        ...baseProof,
        analyzing: false,
        ocrResult: null,
        manualUtrMode: true,
      });
      setPopupAlert({
        title: "Screenshot Analysis Issue",
        message: fallbackMsg,
        tone: "warning",
      });
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!qrAvailable) {
      setPopupAlert({
        title: "QR Payment Unavailable",
        message:
          "QR payment is currently unavailable for this shop. Please choose another payment method.",
        tone: "error",
      });
      return;
    }

    try {
      const { ocrDataUrl, storageDataUrl } = await prepareProofImages(file);
      const baseProof: QrShopProofState = {
        ...proof,
        shopName: shopInfo?.name || activeShop.shopName,
        expectedAmount: activeShop.amount,
        screenshotPreviewUrl: ocrDataUrl,
        storageScreenshotUrl: storageDataUrl,
        screenshotHash: "",
        utrNumber: "",
        ocrResult: null,
        analyzing: true,
        uploadedSuccess: true,
        manualUtrMode: false,
        shopQrAvailable: true,
      };
      onProofChange(activeShop.shopId, baseProof);
      await runOcrAnalysis(ocrDataUrl, storageDataUrl, baseProof);
    } catch (err: any) {
      setPopupAlert({
        title: "Invalid Image File",
        message: err?.message || "Please upload a valid JPG, JPEG, PNG, or WEBP screenshot.",
        tone: "error",
      });
    }
  };

  const handleRemoveScreenshot = () => {
    onProofChange(activeShop.shopId, {
      ...proof,
      screenshotPreviewUrl: "",
      storageScreenshotUrl: "",
      screenshotHash: "",
      utrNumber: "",
      ocrResult: null,
      analyzing: false,
      uploadedSuccess: false,
      manualUtrMode: false,
    });
  };

  const handleRetryOcr = () => {
    if (!proof.screenshotPreviewUrl || proof.analyzing) return;
    runOcrAnalysis(proof.screenshotPreviewUrl, proof.storageScreenshotUrl, proof);
  };

  const handleCopyUpi = () => {
    if (!shopInfo?.upiId) return;
    navigator.clipboard?.writeText(shopInfo.upiId).catch(() => {});
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 1800);
  };

  const ocr = proof.ocrResult;

  return (
    <div className="pt-4 border-t border-stone-200/80 space-y-4">
      {/* Multi-shop switcher when basket has items from >1 shop */}
      {shops.length > 1 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-stone-700">
            Select Shop QR to Pay ({shops.length} shops in basket)
          </p>
          <div className="flex flex-wrap gap-2">
            {shops.map((s) => {
              const p = proofs[s.shopId];
              const isReady =
                p &&
                !p.analyzing &&
                Boolean(p.screenshotHash) &&
                isValidPlausibleUtrClient(p.utrNumber) &&
                p.ocrResult &&
                (p.ocrResult.verdict === "valid" || p.ocrResult.verdict === "manual_review");
              const isCurrent = s.shopId === activeShop.shopId;
              return (
                <button
                  key={s.shopId}
                  type="button"
                  onClick={() => setActiveShopId(s.shopId)}
                  className={cn(
                    "px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all inline-flex items-center gap-2 whitespace-nowrap",
                    isCurrent
                      ? "bg-[#151412] text-white border-[#151412]"
                      : "bg-[#faf9f6] text-stone-700 border-stone-200 hover:border-stone-400"
                  )}
                >
                  <Store size={13} className={isCurrent ? "text-amber-300" : "text-stone-500"} />
                  <span>{s.shopName}</span>
                  <span className="tabular-nums opacity-80">₹{s.amount.toLocaleString("en-IN")}</span>
                  {isReady && <CheckCircle2 size={13} className="text-emerald-400" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Shop QR Card */}
      {shopInfo?.loading ? (
        <div className="p-6 rounded-2xl bg-[#faf9f6] border border-stone-200 flex items-center justify-center gap-3 text-sm text-stone-600">
          <Loader2 size={18} className="animate-spin text-orange-600" />
          <span>Loading {activeShop.shopName}&apos;s verified QR code...</span>
        </div>
      ) : !qrAvailable ? (
        <div className="p-5 rounded-2xl bg-amber-50/80 border-[1.5px] border-amber-300/90 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-amber-950">
                QR payment is currently unavailable for this shop. Please choose another payment method.
              </p>
              <p className="text-xs text-amber-900/80 leading-relaxed">
                {shopInfo?.name || activeShop.shopName} has not uploaded a verified payment QR code or UPI ID yet.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onChangePaymentMethod}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors"
          >
            Choose Another Payment Method
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border-[1.5px] border-stone-200/95 bg-[#faf9f6] overflow-hidden">
          {/* Shop QR Header Strip */}
          <div className="px-4 sm:px-5 py-3.5 bg-[#151412] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-white/10 text-amber-300 flex items-center justify-center shrink-0">
                <QrCode size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-amber-300 font-semibold leading-none">
                  Verified Shop QR Code
                </p>
                <p
                  className="text-sm sm:text-base font-bold text-white truncate mt-1"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {shopInfo?.name || activeShop.shopName}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="text-[10px] text-stone-400">Exact Order Amount</p>
              <p
                className="text-xl font-bold text-amber-300 tabular-nums leading-tight"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                ₹{activeShop.amount.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* QR Code & Instructions */}
          <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center bg-white border-b border-stone-200/80">
            <div className="sm:col-span-5 flex flex-col items-center gap-2.5">
              <div className="p-3 bg-white rounded-2xl border-[1.5px] border-stone-200 shadow-xs">
                <img
                  src={displayedQrSrc}
                  alt={`${shopInfo?.name || activeShop.shopName} UPI Payment QR Code`}
                  referrerPolicy="no-referrer"
                  className="w-44 h-44 sm:w-48 sm:h-48 object-contain rounded-xl bg-white"
                />
              </div>

              {hasUploadedQr && hasDynamicQr && (
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80">
                  <button
                    type="button"
                    onClick={() =>
                      setQrModeByShop((prev) => ({ ...prev, [activeShop.shopId]: "uploaded" }))
                    }
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap",
                      activeQrMode === "uploaded"
                        ? "bg-[#151412] text-white"
                        : "text-stone-600 hover:text-stone-900"
                    )}
                  >
                    Shop QR
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQrModeByShop((prev) => ({ ...prev, [activeShop.shopId]: "dynamic" }))
                    }
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap",
                      activeQrMode === "dynamic"
                        ? "bg-[#151412] text-white"
                        : "text-stone-600 hover:text-stone-900"
                    )}
                  >
                    Exact ₹{activeShop.amount} QR
                  </button>
                </div>
              )}
            </div>

            <div className="sm:col-span-7 space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-stone-900">Payment Instructions</p>
                <ol className="text-xs text-stone-600 space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>
                    Scan <strong className="text-stone-900">{shopInfo?.name || activeShop.shopName}&apos;s</strong>{" "}
                    QR code using Google Pay, PhonePe, Paytm, or any UPI app.
                  </li>
                  <li>
                    Pay the exact order total of{" "}
                    <strong className="text-stone-900 tabular-nums">
                      ₹{activeShop.amount.toLocaleString("en-IN")}
                    </strong>
                    .
                  </li>
                  <li>
                    Upload your payment confirmation screenshot below — we automatically extract your UTR and match the paid amount.
                  </li>
                </ol>
              </div>

              {shopInfo?.upiId && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200/90">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold text-stone-500">Shop Verified UPI ID</p>
                    <p className="text-xs font-mono font-bold text-stone-900 truncate">
                      {shopInfo.upiId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 hover:border-stone-900 text-xs font-semibold text-stone-800 shrink-0 transition-colors"
                  >
                    {copiedUpi ? (
                      <>
                        <Check size={13} className="text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={13} />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-emerald-800 font-medium">
                <ShieldCheck size={14} className="text-emerald-700 shrink-0" />
                <span>Shop-exclusive QR · Payments remain Pending Verification until shopkeeper confirms receipt</span>
              </div>
            </div>
          </div>

          {/* Screenshot Upload & Automatic OCR Panel */}
          <div className="p-4 sm:p-5 space-y-4 bg-[#faf9f6]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-stone-900">
                  Upload Payment Screenshot <span className="text-orange-600">*</span>
                </p>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  Supports JPG, JPEG, PNG, WEBP · Camera or gallery · Max 6 MB
                </p>
              </div>
              <button
                type="button"
                onClick={onChangePaymentMethod}
                className="text-xs font-semibold text-stone-600 hover:text-orange-600 underline underline-offset-2 transition-colors whitespace-nowrap"
              >
                Change Payment Method
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              onChange={handleFileSelected}
              className="hidden"
            />

            {!proof.screenshotPreviewUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full p-6 rounded-2xl border-2 border-dashed border-stone-300 hover:border-orange-500 bg-white hover:bg-orange-50/30 transition-all flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer"
              >
                <div className="w-11 h-11 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center">
                  <Upload size={19} />
                </div>
                <div>
                  <p className="text-sm font-bold text-stone-900">
                    Tap to Upload Payment Screenshot
                  </p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Automatic UTR extraction & exact amount verification start immediately
                  </p>
                </div>
              </button>
            ) : (
              <div className="space-y-3.5">
                {/* Preview + Upload Status + Replace/Remove */}
                <div className="p-3.5 rounded-2xl bg-white border border-stone-200/95 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                  <img
                    src={proof.screenshotPreviewUrl}
                    alt="Uploaded payment proof preview"
                    className="w-24 h-28 rounded-xl object-cover border border-stone-200 bg-stone-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 size={15} className="shrink-0" />
                      <span>Payment screenshot uploaded successfully.</span>
                    </div>

                    {proof.analyzing && (
                      <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                        <Loader2 size={14} className="animate-spin text-orange-600 shrink-0" />
                        <span>Analyzing payment screenshot...</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={proof.analyzing}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-stone-900 text-xs font-semibold text-stone-800 transition-colors disabled:opacity-50"
                      >
                        <ImagePlus size={13} />
                        <span>Replace Screenshot</span>
                      </button>
                      <button
                        type="button"
                        disabled={proof.analyzing}
                        onClick={handleRetryOcr}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-orange-500 text-xs font-semibold text-stone-800 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw size={13} />
                        <span>Retry OCR</span>
                      </button>
                      <button
                        type="button"
                        disabled={proof.analyzing}
                        onClick={handleRemoveScreenshot}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-700 transition-colors disabled:opacity-50"
                      >
                        <Trash2 size={13} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* OCR Verification Summary Card */}
                {!proof.analyzing && ocr && (
                  <div
                    className={cn(
                      "p-4 rounded-2xl border space-y-3 text-xs",
                      ocr.verdict === "valid"
                        ? "bg-emerald-50/80 border-emerald-200 text-emerald-950"
                        : ocr.verdict === "manual_review"
                        ? "bg-amber-50/85 border-amber-300 text-amber-950"
                        : "bg-red-50/85 border-red-200 text-red-950"
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      {ocr.verdict === "valid" ? (
                        <CheckCircle2 size={16} className="text-emerald-700 shrink-0 mt-0.5" />
                      ) : ocr.verdict === "manual_review" ? (
                        <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle size={16} className="text-red-700 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1 flex-1 min-w-0">
                        <p className="font-bold text-sm leading-snug">{ocr.userMessage}</p>
                        {ocr.verdict === "valid" && (
                          <p className="text-emerald-800 font-medium">
                            Payment amount matched successfully.
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] opacity-85 pt-0.5">
                          <span>App: {ocr.paymentApp}</span>
                          <span aria-hidden="true">·</span>
                          <span>Status: {ocr.transactionStatus.toUpperCase()}</span>
                          {ocr.transactionDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Date: {ocr.transactionDate}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Side-by-side Amount Comparison */}
                    <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-black/10">
                      <div className="bg-white/80 rounded-xl px-3 py-2 border border-black/5">
                        <p className="text-[10px] text-stone-500 font-medium">Order Amount</p>
                        <p className="text-sm font-bold text-stone-950 tabular-nums mt-0.5">
                          ₹{ocr.expectedAmount.toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="bg-white/80 rounded-xl px-3 py-2 border border-black/5">
                        <p className="text-[10px] text-stone-500 font-medium">
                          Screenshot Payment Amount
                        </p>
                        <p
                          className={cn(
                            "text-sm font-bold tabular-nums mt-0.5",
                            ocr.amountMatchStatus === "matched"
                              ? "text-emerald-700"
                              : ocr.amountMatchStatus === "mismatch"
                              ? "text-red-700"
                              : "text-amber-700"
                          )}
                        >
                          {ocr.extractedAmount !== null
                            ? `₹${ocr.extractedAmount.toLocaleString("en-IN")}`
                            : "Unreadable (Manual Check)"}
                        </p>
                      </div>
                    </div>

                    {/* Multiple Candidate UTR selector if >1 detected */}
                    {ocr.needsCandidateSelection && ocr.candidateReferences.length > 1 && (
                      <div className="pt-2 border-t border-black/10 space-y-1.5">
                        <p className="font-semibold">
                          Multiple reference numbers found — please confirm your exact UTR:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {ocr.candidateReferences.map((cand) => (
                            <button
                              key={cand}
                              type="button"
                              onClick={() =>
                                onProofChange(activeShop.shopId, {
                                  ...proof,
                                  utrNumber: cand,
                                })
                              }
                              className={cn(
                                "px-3 py-1.5 rounded-lg font-mono text-xs font-bold border transition-colors",
                                normalizeUtrClient(proof.utrNumber) === cand
                                  ? "bg-[#151412] text-amber-300 border-[#151412]"
                                  : "bg-white text-stone-800 border-stone-300 hover:border-stone-900"
                              )}
                            >
                              {cand}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Auto-filled or Manual Payment UTR Number Field */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`utr-input-${activeShop.shopId}`}
                      className="block text-xs font-semibold text-stone-800"
                    >
                      Payment UTR Number
                    </label>
                    {ocr?.utrNumber && ocr.verdict === "valid" && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Auto-extracted via OCR
                      </span>
                    )}
                  </div>
                  <input
                    id={`utr-input-${activeShop.shopId}`}
                    type="text"
                    readOnly={
                      proof.analyzing ||
                      Boolean(
                        ocr?.verdict === "valid" &&
                          ocr.utrNumber &&
                          !proof.manualUtrMode &&
                          !ocr.needsCandidateSelection
                      )
                    }
                    value={proof.utrNumber}
                    onChange={(e) =>
                      onProofChange(activeShop.shopId, {
                        ...proof,
                        utrNumber: e.target.value,
                      })
                    }
                    placeholder={
                      proof.analyzing
                        ? "Extracting UTR from screenshot..."
                        : "Enter 12-digit UPI UTR / Transaction Reference"
                    }
                    className={cn(
                      "w-full min-h-[46px] px-4 py-2.5 rounded-xl border-[1.5px] font-mono font-bold text-sm tracking-wide outline-none transition-all",
                      ocr?.verdict === "valid" && proof.utrNumber
                        ? "bg-emerald-50/50 border-emerald-300 text-emerald-950"
                        : "bg-white border-stone-300 text-stone-900 focus:border-stone-900"
                    )}
                  />
                  {ocr?.verdict === "valid" && !proof.manualUtrMode && (
                    <button
                      type="button"
                      onClick={() =>
                        onProofChange(activeShop.shopId, {
                          ...proof,
                          manualUtrMode: true,
                        })
                      }
                      className="text-[11px] font-semibold text-stone-500 hover:text-orange-600 underline underline-offset-2"
                    >
                      Need to edit UTR?
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Wrong Screenshot / Validation Popup Modal */}
      <AnimatePresence>
        {popupAlert && (
          <div
            className="fixed inset-0 bg-[#151412]/60 backdrop-blur-xs z-[150] flex items-center justify-center p-4"
            onClick={() => setPopupAlert(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-[26px] border-[1.5px] border-stone-200 shadow-2xl max-w-sm w-full overflow-hidden"
            >
              <div className="p-6 text-center space-y-4">
                <div
                  className={cn(
                    "w-12 h-12 rounded-2xl mx-auto flex items-center justify-center",
                    popupAlert.tone === "error"
                      ? "bg-red-50 text-red-600 border border-red-200"
                      : "bg-amber-50 text-amber-700 border border-amber-200"
                  )}
                >
                  <ShieldAlert size={24} />
                </div>
                <div className="space-y-1.5">
                  <h3
                    className="text-lg font-bold text-stone-950"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    {popupAlert.title}
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed">{popupAlert.message}</p>
                </div>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setPopupAlert(null)}
                    className="min-h-[44px] flex-1 px-5 py-2.5 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-sm font-semibold transition-colors"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPopupAlert(null);
                      fileInputRef.current?.click();
                    }}
                    className="min-h-[44px] px-4 py-2.5 bg-[#faf9f6] border border-stone-300 hover:border-stone-900 text-stone-900 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    Upload Another
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
