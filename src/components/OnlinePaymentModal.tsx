import React, { useEffect, useState } from "react";
import {
  X,
  Lock,
  Smartphone,
  CreditCard,
  Landmark,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../lib/utils";
import {
  CompletedPaymentDetails,
  OnlineChannel,
  detectCardBrand,
  formatCardNumber,
  formatExpiry,
  generatePaymentReference,
  validateCardExpiry,
  validateUpiId,
} from "../lib/paymentUtils";
import { verifyOnlinePaymentApi } from "../lib/smartPaymentService";
import { useI18n } from "../i18n/I18nContext";

interface OnlinePaymentModalProps {
  amount: number;
  merchantLabel: string;
  orderSummary?: string;
  customerName?: string;
  customerEmail?: string;
  shopItemsByShop?: Record<
    string,
    Array<{
      itemType?: "product" | "combo";
      productId?: string;
      comboId?: string;
      quantity: number;
    }>
  >;
  orderId?: string;
  onClose: () => void;
  onSuccess: (payment: CompletedPaymentDetails) => Promise<void> | void;
}

const POPULAR_UPI_HANDLES = ["@okaxis", "@ybl", "@okhdfcbank", "@paytm", "@ibl"];

const POPULAR_BANKS = [
  { id: "SBI", name: "State Bank of India", short: "SBI" },
  { id: "HDFC", name: "HDFC Bank", short: "HDFC" },
  { id: "ICICI", name: "ICICI Bank", short: "ICICI" },
  { id: "AXIS", name: "Axis Bank", short: "Axis" },
  { id: "KOTAK", name: "Kotak Mahindra", short: "Kotak" },
  { id: "PNB", name: "Punjab National Bank", short: "PNB" },
];

export default function OnlinePaymentModal({
  amount,
  merchantLabel,
  orderSummary,
  customerName,
  customerEmail,
  shopItemsByShop,
  orderId,
  onClose,
  onSuccess,
}: OnlinePaymentModalProps) {
  const { t } = useI18n();
  const [channel, setChannel] = useState<OnlineChannel>("upi");
  const [upiId, setUpiId] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [cardName, setCardName] = useState(customerName || "");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvv, setCardCvv] = useState("");
  const [selectedBank, setSelectedBank] = useState(POPULAR_BANKS[0].name);
  const [error, setError] = useState("");
  const [stage, setStage] = useState<"input" | "processing" | "success">("input");
  const [completedRef, setCompletedRef] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stage === "input") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, stage]);

  const rawCardDigits = cardNumber.replace(/\D/g, "");
  const cardBrand = detectCardBrand(rawCardDigits);

  const applyUpiHandle = (handle: string) => {
    const base = upiId.split("@")[0].trim() || (customerEmail?.split("@")[0] || "customer");
    setUpiId(`${base}${handle}`);
    setError("");
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    let instrumentLabel = "";

    if (channel === "upi") {
      if (!validateUpiId(upiId)) {
        setError("Enter a valid UPI ID (for example, name@okaxis or mobile@ybl).");
        return;
      }
      instrumentLabel = `UPI · ${upiId.trim().toLowerCase()}`;
    } else if (channel === "card") {
      if (rawCardDigits.length < 13 || rawCardDigits.length > 16) {
        setError("Enter a valid 13 to 16-digit card number.");
        return;
      }
      if (!cardName.trim() || cardName.trim().length < 2) {
        setError("Enter the cardholder name as shown on your card.");
        return;
      }
      if (!validateCardExpiry(cardExpiry)) {
        setError("Enter a valid future expiry date in MM/YY format.");
        return;
      }
      if (!/^\d{3,4}$/.test(cardCvv.trim())) {
        setError("Enter a valid 3 or 4-digit CVV security code.");
        return;
      }
      const last4 = rawCardDigits.slice(-4);
      instrumentLabel = `${cardBrand} •••• ${last4}`;
    } else {
      if (!selectedBank) {
        setError("Choose your bank to continue.");
        return;
      }
      instrumentLabel = `${selectedBank} Net Banking`;
    }

    setStage("processing");

    // Clear sensitive card inputs from memory immediately once validated
    setCardNumber("");
    setCardCvv("");
    setCardExpiry("");

    try {
      let txRef = generatePaymentReference(channel);
      if (shopItemsByShop || orderId) {
        const verified = await verifyOnlinePaymentApi({
          channel,
          instrumentLabel,
          shopItemsByShop,
          orderId,
        });
        if (!verified.ok || !verified.verified) {
          throw new Error("Server payment verification did not succeed.");
        }
        txRef = verified.transactionId;
      } else {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }

      setCompletedRef(txRef);
      setStage("success");

      await new Promise((resolve) => setTimeout(resolve, 500));
      await onSuccess({
        method: "online",
        channel,
        instrumentLabel,
        transactionId: txRef,
        status: "paid",
      });
    } catch (err: any) {
      setStage("input");
      setError(err?.message || "Payment verification failed. Please try again.");
    }
  };

  return (
    <div
      className="fixed inset-0 bg-zinc-950/60 backdrop-blur-xs z-[130] flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => {
        if (stage === "input") onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl border border-zinc-200 max-w-xl w-full overflow-hidden shadow-2xl"
      >
        {/* Top Dark Checkout Header */}
        <div className="bg-zinc-900 text-white px-6 py-5 sm:px-7 sm:py-6 flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Lock size={13} className="text-amber-400 shrink-0" />
              <span>VillageMart Pay</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{merchantLabel}</span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <p
                className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums"
                style={{ fontFamily: "var(--font-display)" }}
              >
                ₹{amount.toLocaleString("en-IN")}
              </p>
              <span className="text-xs text-zinc-400">INR</span>
            </div>
            {orderSummary && (
              <p className="text-xs text-zinc-400 truncate max-w-md">{orderSummary}</p>
            )}
          </div>

          {stage === "input" && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
              aria-label={t("common.close")}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Body */}
        {stage === "processing" ? (
          <div className="p-10 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto">
              <Loader2 size={28} className="animate-spin" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-zinc-900">{t("pay.authorizing")}</h3>
              <p className="text-sm text-zinc-500 max-w-xs mx-auto">
                {t("pay.authorizingDesc")}
              </p>
            </div>
          </div>
        ) : stage === "success" ? (
          <div className="p-10 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 size={30} />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-zinc-900">{t("cust.paymentSuccess")}</h3>
              <p className="text-sm text-zinc-500">
                ₹{amount.toLocaleString("en-IN")} · {t("pay.referenceUtr")}{" "}
                <span className="font-mono font-semibold text-zinc-800">{completedRef}</span>
              </p>
              <p className="text-xs text-zinc-400 pt-1">{t("pay.finalizing")}</p>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePaySubmit} className="p-6 sm:p-7 space-y-6">
            {/* Payment Channel Tabs */}
            <div className="grid grid-cols-3 gap-2 p-1 bg-zinc-100 rounded-xl">
              {([
                { id: "upi", label: t("footer.upiInstant"), icon: Smartphone },
                { id: "card", label: t("pay.card"), icon: CreditCard },
                { id: "netbanking", label: t("footer.netBanking"), icon: Landmark },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                const active = channel === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setChannel(tab.id);
                      setError("");
                    }}
                    className={cn(
                      "flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap",
                      active
                        ? "bg-white text-zinc-900 shadow-xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    <Icon size={15} className={active ? "text-orange-600" : "text-zinc-400"} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200/80 text-xs font-medium text-red-700">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* UPI Form */}
            {channel === "upi" && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                    {t("pay.upiIdLabel")}
                  </label>
                  <input
                    type="text"
                    placeholder="yourname@okaxis"
                    value={upiId}
                    onChange={(e) => {
                      setUpiId(e.target.value);
                      setError("");
                    }}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-orange-500 rounded-xl text-sm font-mono outline-none transition-colors"
                    autoFocus
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-xs text-zinc-500">{t("pay.quickUpiHandles")}</p>
                  <div className="flex flex-wrap gap-2">
                    {POPULAR_UPI_HANDLES.map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        onClick={() => applyUpiHandle(handle)}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono font-medium text-zinc-700 hover:border-zinc-900 hover:bg-zinc-50 transition-colors"
                      >
                        {handle}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-zinc-500 pt-1">
                  <span>Google Pay</span>
                  <span aria-hidden="true">·</span>
                  <span>PhonePe</span>
                  <span aria-hidden="true">·</span>
                  <span>Paytm</span>
                  <span aria-hidden="true">·</span>
                  <span>BHIM UPI</span>
                </div>
              </div>
            )}

            {/* Card Form */}
            {channel === "card" && (
              <div className="space-y-4">
                {/* Subtle Visual Card Strip */}
                <div className="rounded-2xl bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-900 text-white p-5 space-y-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>{t("pay.debitCreditCard")}</span>
                    <span className="font-semibold text-amber-300">{cardBrand}</span>
                  </div>
                  <p className="font-mono text-lg tracking-widest tabular-nums">
                    {cardNumber || "•••• •••• •••• ••••"}
                  </p>
                  <div className="flex items-center justify-between text-xs text-zinc-300">
                    <span className="truncate max-w-[65%] uppercase tracking-wide">
                      {cardName || t("pay.cardholderName")}
                    </span>
                    <span className="font-mono tabular-nums">{cardExpiry || "MM/YY"}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                    {t("pay.cardNumber")}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="4532 1234 5678 9010"
                    value={cardNumber}
                    onChange={(e) => {
                      setCardNumber(formatCardNumber(e.target.value));
                      setError("");
                    }}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-orange-500 rounded-xl text-sm font-mono tabular-nums outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                    {t("pay.cardholderName")}
                  </label>
                  <input
                    type="text"
                    placeholder={t("pay.cardholderName")}
                    value={cardName}
                    onChange={(e) => {
                      setCardName(e.target.value);
                      setError("");
                    }}
                    className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-orange-500 rounded-xl text-sm outline-none transition-colors"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                      {t("pay.expiry")}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="08/29"
                      value={cardExpiry}
                      onChange={(e) => {
                        setCardExpiry(formatExpiry(e.target.value));
                        setError("");
                      }}
                      className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-orange-500 rounded-xl text-sm font-mono tabular-nums outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                      {t("pay.cvv")}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="•••"
                      value={cardCvv}
                      onChange={(e) => {
                        setCardCvv(e.target.value.replace(/\D/g, "").slice(0, 4));
                        setError("");
                      }}
                      className="w-full px-4 py-3 bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-orange-500 rounded-xl text-sm font-mono tabular-nums outline-none transition-colors"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Net Banking Form */}
            {channel === "netbanking" && (
              <div className="space-y-4">
                <p className="text-xs font-semibold text-zinc-700">{t("pay.selectBank")}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {POPULAR_BANKS.map((bank) => {
                    const active = selectedBank === bank.name;
                    return (
                      <button
                        key={bank.id}
                        type="button"
                        onClick={() => {
                          setSelectedBank(bank.name);
                          setError("");
                        }}
                        className={cn(
                          "p-3.5 rounded-xl border text-left transition-colors",
                          active
                            ? "border-orange-600 bg-orange-50/70 text-zinc-900"
                            : "border-zinc-200 hover:border-zinc-400 text-zinc-700"
                        )}
                      >
                        <p className="text-xs font-bold font-mono text-zinc-900">{bank.short}</p>
                        <p className="text-[11px] text-zinc-500 truncate mt-0.5">{bank.name}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer & Primary Action */}
            <div className="pt-2 space-y-3 border-t border-zinc-100">
              <button
                type="submit"
                className="w-full py-3.5 px-5 bg-zinc-900 text-white rounded-xl font-semibold text-sm hover:bg-orange-600 transition-colors flex items-center justify-center gap-2 tabular-nums"
              >
                <span>{t("pay.paySecurely", { amount: amount.toLocaleString("en-IN") })}</span>
                <ArrowRight size={16} />
              </button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                <ShieldCheck size={14} className="text-emerald-700 shrink-0" />
                {t("pay.cardPrivacyNote")}
              </p>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
