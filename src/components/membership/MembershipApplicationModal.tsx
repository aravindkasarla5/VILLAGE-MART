import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Store,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import {
  FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
  MembershipPaymentMethod,
  ShopMembershipSettingDoc,
  getMembershipThemeByIdOrHex,
  submitCustomerMembershipApplicationApi,
} from "../../lib/membershipService";
import {
  OcrAnalysisResult,
  analyzePaymentScreenshotApi,
  generateDynamicUpiQrDataUrl,
  isValidDisplayQrUrl,
  isValidPlausibleUtrClient,
  normalizeUtrClient,
  prepareProofImages,
} from "../../lib/smartPaymentService";

interface MembershipApplicationModalProps {
  settings: ShopMembershipSettingDoc;
  shopDoc?: any;
  applicationType?: "new" | "renewal";
  onClose: () => void;
  onSubmitted?: (result: {
    applicationId: string;
    applicationReference: string;
    paymentId: string;
  }) => void;
}

export default function MembershipApplicationModal({
  settings,
  shopDoc,
  applicationType = "new",
  onClose,
  onSubmitted,
}: MembershipApplicationModalProps) {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const availableMethods: MembershipPaymentMethod[] = settings.supportedPaymentMethods?.length
    ? settings.supportedPaymentMethods
    : ["shop_qr"];

  const [selectedMethod, setSelectedMethod] = useState<"shop_qr" | "online" | "offline_cash">(
    (availableMethods.includes("shop_qr")
      ? "shop_qr"
      : availableMethods[0]) as "shop_qr" | "online" | "offline_cash"
  );
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState<{
    applicationReference: string;
    paymentMethod: string;
  } | null>(null);

  // Shop-specific UPI QR isolation (strictly ONLY this shop's UPI)
  const resolvedShopUpiId = String(settings.upiId || shopDoc?.upiId || "").trim();
  const resolvedShopUploadedQr = isValidDisplayQrUrl(settings.upiQrUrl)
    ? String(settings.upiQrUrl || "").trim()
    : isValidDisplayQrUrl(shopDoc?.upiQrUrl)
    ? String(shopDoc?.upiQrUrl || "").trim()
    : "";
  const [dynamicQrUrl, setDynamicQrUrl] = useState("");
  const [qrMode, setQrMode] = useState<"uploaded" | "dynamic">(
    resolvedShopUploadedQr ? "uploaded" : "dynamic"
  );
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Screenshot OCR proof state
  const [analyzingProof, setAnalyzingProof] = useState(false);
  const [screenshotPreview, setScreenshotPreview] = useState("");
  const [storageScreenshotUrl, setStorageScreenshotUrl] = useState("");
  const [screenshotHash, setScreenshotHash] = useState("");
  const [utrNumber, setUtrNumber] = useState("");
  const [ocrResult, setOcrResult] = useState<OcrAnalysisResult | null>(null);
  const [proofError, setProofError] = useState("");

  // Online method form state
  const [onlineChannel, setOnlineChannel] = useState<"upi" | "card" | "netbanking">("upi");
  const [onlineInstrument, setOnlineInstrument] = useState("UPI Instant");

  const theme = getMembershipThemeByIdOrHex(settings.cardColorId, settings.cardColorHex);
  const hasShopQr = Boolean(resolvedShopUploadedQr || resolvedShopUpiId);

  useEffect(() => {
    let active = true;
    if (!resolvedShopUpiId) {
      setDynamicQrUrl("");
      return;
    }
    generateDynamicUpiQrDataUrl(resolvedShopUpiId, settings.shopName, settings.price)
      .then((url) => {
        if (active) setDynamicQrUrl(url);
      })
      .catch(() => {
        if (active) setDynamicQrUrl("");
      });
    return () => {
      active = false;
    };
  }, [resolvedShopUpiId, settings.shopName, settings.price]);

  const handleCopyUpi = async () => {
    if (!resolvedShopUpiId) return;
    try {
      await navigator.clipboard.writeText(resolvedShopUpiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofError("");
    setAnalyzingProof(true);
    setOcrResult(null);
    try {
      const { ocrDataUrl, storageDataUrl } = await prepareProofImages(file);
      setScreenshotPreview(storageDataUrl);
      setStorageScreenshotUrl(storageDataUrl);

      const res = await analyzePaymentScreenshotApi({
        imageDataUrl: ocrDataUrl,
        shopId: settings.shopId,
        expectedAmount: settings.price,
        purpose: "membership",
      });

      setOcrResult(res);
      setScreenshotHash(res.screenshotHash || "");
      if (res.utrNumber) {
        setUtrNumber(res.utrNumber);
      }
      if (res.verdict === "wrong_screenshot" || res.verdict === "failed_transaction") {
        setProofError(res.userMessage || "Uploaded screenshot does not show a successful payment.");
      } else if (res.verdict === "duplicate") {
        setProofError("This payment screenshot or UTR has already been used.");
      } else if (res.verdict === "amount_mismatch") {
        setProofError(
          `Payment amount mismatch. Expected ₹${settings.price} for ${settings.shopName} membership.`
        );
      } else if (res.verdict === "unreadable") {
        setProofError("Could not read payment details clearly. Please enter UTR manually or upload a clearer screenshot.");
      }
    } catch (err: any) {
      setProofError(err?.message || "Could not inspect payment screenshot.");
    } finally {
      setAnalyzingProof(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      showToast("Please sign in to apply for membership.", "error");
      return;
    }
    if (!termsAccepted) {
      showToast("Please accept this shop's membership terms before applying.", "error");
      return;
    }
    if (selectedMethod === "offline_cash") {
      showToast("Please pay cash at the shop counter so the Shop Owner can activate your card.", "info");
      return;
    }

    if (selectedMethod === "shop_qr") {
      if (!hasShopQr) {
        showToast("Shop UPI QR is not configured for this shop yet.", "error");
        return;
      }
      if (!screenshotHash || !storageScreenshotUrl) {
        showToast("Please upload your Shop UPI QR payment screenshot.", "error");
        return;
      }
      if (
        ocrResult &&
        (ocrResult.verdict === "wrong_screenshot" ||
          ocrResult.verdict === "failed_transaction" ||
          ocrResult.verdict === "duplicate" ||
          ocrResult.verdict === "amount_mismatch")
      ) {
        showToast(proofError || "Please upload a valid payment screenshot matching ₹" + settings.price, "error");
        return;
      }
      const cleanUtr = normalizeUtrClient(utrNumber);
      if (!isValidPlausibleUtrClient(cleanUtr)) {
        showToast("Please enter a valid UPI UTR / transaction reference number.", "error");
        return;
      }
    }

    setSubmitting(true);
    try {
      const customerName =
        profile?.name || user.displayName || user.email?.split("@")[0] || "Customer";
      const customerEmail = profile?.email || user.email || "";

      const res = await submitCustomerMembershipApplicationApi({
        user,
        customerName,
        customerEmail,
        settings,
        applicationType,
        paymentMethod: selectedMethod,
        qrProof:
          selectedMethod === "shop_qr"
            ? {
                utrNumber: normalizeUtrClient(utrNumber),
                screenshotHash,
                screenshotPreview: storageScreenshotUrl,
                extractedAmount: ocrResult?.extractedAmount ?? settings.price,
                transactionStatus: ocrResult?.transactionStatus || "success",
                amountMatchStatus: ocrResult?.amountMatchStatus || "matched",
                isPaymentScreenshot: ocrResult ? ocrResult.isPaymentScreenshot : true,
              }
            : undefined,
        onlineChannel:
          selectedMethod === "online"
            ? {
                channel: onlineChannel,
                instrumentLabel: onlineInstrument,
              }
            : undefined,
      });

      setSubmittedInfo({
        applicationReference: res.applicationReference,
        paymentMethod: selectedMethod,
      });
      showToast("Membership application submitted for Shop Owner review!");
      onSubmitted?.(res);
    } catch (err: any) {
      showToast(err?.message || "Failed to submit membership application.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-zinc-950/65 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl border border-zinc-200 max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Shop-colored Banner Top */}
        <div
          className="px-6 py-5 text-white flex items-center justify-between gap-3"
          style={{ background: theme.gradientCss }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center overflow-hidden shrink-0">
              {settings.shopLogoUrl || shopDoc?.logoUrl ? (
                <img
                  src={settings.shopLogoUrl || shopDoc?.logoUrl}
                  alt={settings.shopName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Store size={20} />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-widest text-white/80 font-bold">
                {applicationType === "renewal" ? "Renew Shop Membership" : "Shop Membership Application"}
              </p>
              <h3 className="text-lg font-extrabold truncate">{settings.shopName}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {submittedInfo ? (
          <div className="p-6 sm:p-8 space-y-5 text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 size={28} />
            </div>
            <div className="space-y-1.5">
              <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
                Under Shop Owner Review
              </span>
              <h4 className="text-xl font-bold text-zinc-900">
                Application Submitted ({submittedInfo.applicationReference})
              </h4>
              <p className="text-sm text-zinc-600 max-w-md mx-auto">
                Your payment proof has been verified and sent to <strong>{settings.shopName}</strong>.
                Your digital membership card, QR code, and fixed 2% checkout discount will activate as soon as the Shop Owner approves it.
              </p>
            </div>

            <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 text-left space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-700">
                <Check size={14} /> Application Submitted
              </div>
              <div className="flex items-center gap-2 font-semibold text-emerald-700">
                <Check size={14} /> Payment Submitted & Server Verified
              </div>
              <div className="flex items-center gap-2 font-semibold text-amber-700">
                <Loader2 size={14} className="animate-spin" /> Under Shop Owner Review (No discount until approved)
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl bg-zinc-900 text-white text-sm font-bold hover:bg-orange-600 transition"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {/* Summary Strip */}
            <div className="grid grid-cols-3 gap-3 bg-zinc-50 border border-zinc-200 rounded-2xl p-4">
              <div>
                <p className="text-[11px] font-semibold text-zinc-500 uppercase">Membership Fee</p>
                <p className="text-xl font-extrabold text-zinc-900">₹{settings.price}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-zinc-500 uppercase">Fixed Benefit</p>
                <p className="text-xl font-extrabold text-emerald-700">
                  {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-zinc-500 uppercase">Validity</p>
                <p className="text-xl font-extrabold text-zinc-900">{settings.validityDays} Days</p>
              </div>
            </div>

            {/* Strict Shop-Only Notice */}
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
              <ShieldCheck size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <p>
                <strong>Shop-Specific Membership:</strong> This membership is valid ONLY for eligible
                products purchased from <strong>{settings.shopName}</strong>. It cannot be used at other shops.
              </p>
            </div>

            {/* Payment Method Isolation Selector */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                Select {settings.shopName}'s Configured Payment Method
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {availableMethods.includes("shop_qr") && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod("shop_qr")}
                    className={`p-3 rounded-2xl border text-left transition ${
                      selectedMethod === "shop_qr"
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
                    }`}
                  >
                    <QrCode size={17} className="mb-1.5" />
                    <p className="text-xs font-bold">Shop UPI QR</p>
                    <p className="text-[11px] opacity-80">Direct to {settings.shopName}</p>
                  </button>
                )}

                {availableMethods.includes("online") && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod("online")}
                    className={`p-3 rounded-2xl border text-left transition ${
                      selectedMethod === "online"
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
                    }`}
                  >
                    <CreditCard size={17} className="mb-1.5" />
                    <p className="text-xs font-bold">Online Payment</p>
                    <p className="text-[11px] opacity-80">UPI / Card / NetBanking</p>
                  </button>
                )}

                {availableMethods.includes("offline_cash") && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod("offline_cash")}
                    className={`p-3 rounded-2xl border text-left transition ${
                      selectedMethod === "offline_cash"
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
                    }`}
                  >
                    <Banknote size={17} className="mb-1.5" />
                    <p className="text-xs font-bold">Pay Cash at Shop</p>
                    <p className="text-[11px] opacity-80">In-person activation</p>
                  </button>
                )}
              </div>
            </div>

            {/* Method-Specific Isolated Payment Panel */}
            {selectedMethod === "shop_qr" && (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-4">
                {!hasShopQr ? (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <p>
                      {settings.shopName} has not uploaded their Shop UPI ID or QR yet. Please select another payment method configured by this shop.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      <div className="bg-white p-3 rounded-2xl border border-zinc-200 shrink-0 text-center space-y-2">
                        {resolvedShopUploadedQr && dynamicQrUrl && (
                          <div className="flex items-center justify-center gap-1 text-[10px] font-bold">
                            <button
                              type="button"
                              onClick={() => setQrMode("uploaded")}
                              className={`px-2 py-0.5 rounded-md ${
                                qrMode === "uploaded" ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600"
                              }`}
                            >
                              Shop QR
                            </button>
                            <button
                              type="button"
                              onClick={() => setQrMode("dynamic")}
                              className={`px-2 py-0.5 rounded-md ${
                                qrMode === "dynamic" ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600"
                              }`}
                            >
                              ₹{settings.price} Auto QR
                            </button>
                          </div>
                        )}
                        <img
                          src={
                            qrMode === "uploaded" && resolvedShopUploadedQr
                              ? resolvedShopUploadedQr
                              : dynamicQrUrl || resolvedShopUploadedQr
                          }
                          alt={`${settings.shopName} Membership UPI QR`}
                          className="w-36 h-36 object-contain mx-auto rounded-lg"
                        />
                      </div>

                      <div className="space-y-2 flex-1 min-w-0 text-xs">
                        <p className="font-bold text-zinc-900 text-sm">
                          Scan & Pay ₹{settings.price} to {settings.shopName}
                        </p>
                        <p className="text-zinc-600">
                          Isolated Merchant Payment: Only <strong>{settings.shopName}</strong>'s UPI details are shown.
                        </p>
                        {resolvedShopUpiId && (
                          <div className="inline-flex items-center gap-2 bg-white border border-zinc-200 rounded-xl px-3 py-1.5 font-mono text-zinc-900">
                            <span>{resolvedShopUpiId}</span>
                            <button
                              type="button"
                              onClick={handleCopyUpi}
                              className="text-zinc-500 hover:text-zinc-900"
                              title="Copy Shop UPI ID"
                            >
                              {copiedUpi ? <Check size={13} /> : <Copy size={13} />}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Upload Screenshot Proof */}
                    <div className="space-y-2.5 pt-2 border-t border-zinc-200">
                      <label className="block text-xs font-bold text-zinc-800">
                        Upload Payment Screenshot Proof (₹{settings.price})
                      </label>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white text-xs font-bold hover:bg-orange-600 cursor-pointer transition">
                          <Upload size={14} />
                          {analyzingProof ? "Verifying Screenshot..." : "Upload Payment Screenshot"}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleScreenshotUpload}
                            className="hidden"
                          />
                        </label>
                        {analyzingProof && <Loader2 size={16} className="animate-spin text-orange-600" />}
                        {screenshotPreview && (
                          <img
                            src={screenshotPreview}
                            alt="Uploaded payment proof"
                            className="w-12 h-12 rounded-xl object-cover border border-zinc-200"
                          />
                        )}
                      </div>

                      {proofError && (
                        <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 flex items-center gap-2">
                          <ShieldAlert size={14} className="shrink-0" />
                          <span>{proofError}</span>
                        </div>
                      )}

                      {ocrResult && !proofError && (
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
                          <CheckCircle2 size={14} className="shrink-0" />
                          <span>
                            {ocrResult.paymentApp || "UPI"} screenshot checked · Amount:{" "}
                            {ocrResult.extractedAmount ? `₹${ocrResult.extractedAmount}` : "Verified"}
                          </span>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          UPI UTR / Transaction Reference Number *
                        </label>
                        <input
                          type="text"
                          value={utrNumber}
                          onChange={(e) => setUtrNumber(e.target.value)}
                          placeholder="e.g. 429812345678"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-zinc-900"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {selectedMethod === "online" && (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3 text-xs">
                <p className="font-bold text-zinc-900 text-sm">Online Membership Checkout Reference</p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "upi", label: "UPI App", instrument: "UPI App Reference", icon: Smartphone },
                    { id: "card", label: "Debit/Credit Card", instrument: "Card Payment Reference", icon: CreditCard },
                    { id: "netbanking", label: "NetBanking", instrument: "NetBanking Reference", icon: ShieldCheck },
                  ].map((ch) => {
                    const Icon = ch.icon;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setOnlineChannel(ch.id as any);
                          setOnlineInstrument(ch.instrument);
                        }}
                        className={`p-2.5 rounded-xl border font-semibold flex items-center justify-center gap-1.5 ${
                          onlineChannel === ch.id
                            ? "border-zinc-900 bg-white text-zinc-900 shadow-xs"
                            : "border-zinc-200 text-zinc-600"
                        }`}
                      >
                        <Icon size={14} /> {ch.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-zinc-500">
                  Submitting generates an authenticated server payment verification token for ₹{settings.price} tied strictly to <strong>{settings.shopName}</strong>. Your card activates once the Shop Owner reviews and approves it.
                </p>
              </div>
            )}

            {selectedMethod === "offline_cash" && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2 text-xs text-emerald-950">
                <p className="font-bold text-sm flex items-center gap-1.5">
                  <Banknote size={16} className="text-emerald-700" /> Pay Cash Directly at {settings.shopName}
                </p>
                <p>{settings.cashInstructions || `Visit ${settings.shopName} counter and pay ₹${settings.price} in cash.`}</p>
                <p className="text-emerald-800">
                  Once cash is received, the Shop Owner uses <strong>ASSIGN MEMBERSHIP MANUALLY</strong> to issue your digital card directly to your VillageMart account.
                </p>
              </div>
            )}

            {/* Terms Snapshot */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-zinc-700">Shop Membership Terms & Conditions</p>
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-600 max-h-24 overflow-y-auto whitespace-pre-line">
                {settings.termsText}
              </div>
              <label className="flex items-start gap-2.5 text-xs text-zinc-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-300"
                />
                <span>
                  I agree to {settings.shopName}'s membership terms (₹{settings.price} for {settings.validityDays} days, fixed {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF valid ONLY at {settings.shopName}).
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              {selectedMethod !== "offline_cash" && (
                <button
                  type="submit"
                  disabled={submitting || analyzingProof || !termsAccepted}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-900 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50 transition"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {applicationType === "renewal"
                    ? `Pay ₹${settings.price} & Submit Renewal`
                    : `Pay ₹${settings.price} & Apply Now`}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
