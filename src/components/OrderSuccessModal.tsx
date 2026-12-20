import React, { useEffect } from "react";
import { motion } from "motion/react";
import { ArrowRight, CheckCircle2, Clock, ShieldCheck, ShoppingBag } from "lucide-react";
import { formatPaymentMethodLabel } from "../lib/paymentUtils";

export interface OrderConfirmationSummary {
  orderId: string;
  orderCount: number;
  amount: number;
  paymentMethod: "online" | "qr" | "cod" | "later" | "wallet";
  paymentChannel?: string;
  paymentStatus: "pending" | "paid" | "verified";
  transactionId?: string;
  shopName?: string;
}

interface OrderSuccessModalProps {
  summary: OrderConfirmationSummary;
  onViewOrder: () => void;
  onContinueShopping: () => void;
}

const CELEBRATION_SPARKS = [
  { angle: 0, distance: 42, color: "bg-emerald-300", size: "w-2 h-2" },
  { angle: 45, distance: 46, color: "bg-amber-300", size: "w-1.5 h-1.5" },
  { angle: 90, distance: 40, color: "bg-emerald-400", size: "w-2 h-2" },
  { angle: 135, distance: 46, color: "bg-amber-200", size: "w-1.5 h-1.5" },
  { angle: 180, distance: 42, color: "bg-emerald-300", size: "w-2 h-2" },
  { angle: 225, distance: 46, color: "bg-amber-300", size: "w-1.5 h-1.5" },
  { angle: 270, distance: 40, color: "bg-emerald-400", size: "w-2 h-2" },
  { angle: 315, distance: 46, color: "bg-amber-200", size: "w-1.5 h-1.5" },
];

export default function OrderSuccessModal({
  summary,
  onViewOrder,
  onContinueShopping,
}: OrderSuccessModalProps) {
  const shortOrderId = `#${String(summary.orderId || "").slice(-6).toUpperCase()}`;
  const methodLabel = formatPaymentMethodLabel(summary.paymentMethod, summary.paymentChannel);

  const isQr = summary.paymentMethod === "qr";
  const isOnline = summary.paymentMethod === "online";
  const isWallet = summary.paymentMethod === "wallet";
  const isCod = summary.paymentMethod === "cod";

  const paymentHeadline = isQr
    ? "Payment Proof Submitted!"
    : isWallet
    ? "Paid via Smart Wallet!"
    : isOnline
    ? "Payment Successful"
    : isCod
    ? "Cash on Delivery – Confirmed"
    : "Pay Later (Khata) – Confirmed";

  const paymentStatusBadge = isQr
    ? "Pending Verification"
    : isWallet
    ? "Smart Wallet Paid"
    : isOnline
    ? "Payment Successful"
    : isCod
    ? "Order Confirmed (COD)"
    : "Recorded on Khata";

  const paymentSubcopy = isQr
    ? "Your payment is awaiting verification by the shop owner."
    : isWallet
    ? "Deducted atomically from your VillageMart Smart Wallet with a permanent ledger receipt."
    : isOnline
    ? "Your online payment was verified and your receipt is saved."
    : isCod
    ? "Pay in cash when your order is delivered."
    : "Your order has been added to your village khata ledger.";

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 bg-[#151412]/75 backdrop-blur-sm z-[160] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-success-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[380px] sm:max-w-md max-h-[calc(100dvh-24px)] flex flex-col bg-white rounded-[26px] sm:rounded-[30px] border border-stone-200/90 shadow-[0_28px_75px_-18px_rgba(0,0,0,0.65)] overflow-hidden"
      >
        {/* Obsidian Celebration Header — compact & unclipped on all mobile screens */}
        <div className="relative shrink-0 px-5 pt-5 pb-4 sm:px-6 sm:pt-7 sm:pb-6 bg-[#151412] text-white text-center overflow-hidden">
          <div
            className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-56 rounded-full bg-emerald-500/25 blur-3xl"
            aria-hidden="true"
          />

          {/* Animated Checkmark Emblem + Radial Celebration Sparks */}
          <div className="relative mx-auto w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
            {/* Expanding emerald pulse rings */}
            <motion.span
              initial={{ scale: 0.65, opacity: 0.7 }}
              animate={{ scale: 1.45, opacity: 0 }}
              transition={{ duration: 1.15, repeat: Infinity, repeatDelay: 0.9, ease: "easeOut" }}
              className="absolute w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-emerald-400/80"
            />
            <motion.span
              initial={{ scale: 0.7, opacity: 0.5 }}
              animate={{ scale: 1.28, opacity: 0 }}
              transition={{ duration: 0.9, delay: 0.15, ease: "easeOut" }}
              className="absolute w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-400/25"
            />

            {/* Radial confetti sparks */}
            {CELEBRATION_SPARKS.map((spark, i) => {
              const rad = (spark.angle * Math.PI) / 180;
              const x = Math.round(Math.cos(rad) * spark.distance);
              const y = Math.round(Math.sin(rad) * spark.distance);
              return (
                <motion.span
                  key={i}
                  initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
                  animate={{
                    x: [0, x * 0.85, x],
                    y: [0, y * 0.85, y],
                    scale: [0, 1.15, 0],
                    opacity: [0, 1, 0],
                  }}
                  transition={{ duration: 0.85, delay: 0.12 + i * 0.02, ease: "easeOut" }}
                  className={`pointer-events-none absolute rounded-full ${spark.color} ${spark.size}`}
                />
              );
            })}

            {/* Core Animated Check Circle */}
            <motion.div
              initial={{ scale: 0, rotate: -25 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 280, damping: 18, delay: 0.04 }}
              className="relative z-10 w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_10px_28px_-4px_rgba(16,185,129,0.85)] ring-4 ring-emerald-400/30"
            >
              <svg
                className="w-7 h-7 sm:w-8 sm:h-8"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <motion.path
                  d="M5 13l4 4L19 7"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.42, delay: 0.16, ease: "easeOut" }}
                />
              </svg>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.16, duration: 0.24 }}
            className="relative z-10 mt-2.5 sm:mt-3 space-y-1"
          >
            <h2
              id="order-success-title"
              className="text-xl sm:text-[26px] font-bold text-white leading-tight"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Order Placed Successfully!
            </h2>
            <p className="text-[11px] sm:text-xs text-stone-300">
              Thank you for shopping with Village Mart.
            </p>
            <p className="text-xs sm:text-sm font-mono font-bold text-amber-300 pt-0.5">
              Order ID: {shortOrderId}
              {summary.orderCount > 1 ? ` (+${summary.orderCount - 1} more)` : ""}
            </p>
          </motion.div>
        </div>

        {/* Scrollable Confirmation Details (fits on 1 screen on mobile without scroll, safe fallback on ultra-short screens) */}
        <div className="p-4 sm:p-6 space-y-3 sm:space-y-4 bg-white overflow-y-auto overscroll-contain">
          <div
            className={`p-3 sm:p-3.5 rounded-2xl border flex items-start gap-2.5 ${
              isQr
                ? "bg-amber-50/90 border-amber-200 text-amber-950"
                : "bg-emerald-50/90 border-emerald-200 text-emerald-950"
            }`}
          >
            {isQr ? (
              <Clock size={16} className="text-amber-700 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 size={16} className="text-emerald-700 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-bold leading-snug">{paymentHeadline}</p>
              <p className="text-[11px] sm:text-xs opacity-85 leading-snug">{paymentSubcopy}</p>
            </div>
          </div>

          {/* Compact Receipt Summary Table */}
          <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/90 divide-y divide-stone-200/75 text-xs">
            <div className="px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-3">
              <span className="text-stone-500">Order Amount</span>
              <span
                className="text-sm sm:text-base font-bold text-stone-950 tabular-nums"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                ₹{summary.amount.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-3">
              <span className="text-stone-500">Payment Method</span>
              <span className="font-semibold text-stone-900 text-right">{methodLabel}</span>
            </div>
            <div className="px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-3">
              <span className="text-stone-500">Payment Status</span>
              <span
                className={`font-bold text-right ${
                  isQr ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                {paymentStatusBadge}
              </span>
            </div>
            {summary.transactionId && (
              <div className="px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-3">
                <span className="text-stone-500 shrink-0">Reference / UTR</span>
                <span className="font-mono font-bold text-stone-900 truncate">
                  {summary.transactionId}
                </span>
              </div>
            )}
          </div>

          {/* Primary & Secondary Actions */}
          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              onClick={onViewOrder}
              className="w-full min-h-[44px] py-2.5 sm:py-3 px-4 bg-[#151412] hover:bg-orange-600 text-white rounded-2xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 shadow-md cursor-pointer"
            >
              <ShoppingBag size={15} />
              <span>View My Order</span>
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={onContinueShopping}
              className="w-full min-h-[40px] py-2 sm:py-2.5 px-4 bg-[#faf9f6] border border-stone-200 hover:border-stone-400 text-stone-800 rounded-2xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Continue Shopping
            </button>
          </div>

          <p className="text-center text-[10px] sm:text-[11px] text-stone-500 flex items-center justify-center gap-1.5">
            <ShieldCheck size={12} className="text-emerald-700 shrink-0" />
            <span>Confirmed by VillageMart Order System</span>
          </p>
        </div>
      </motion.div>
    </div>
  );
}
