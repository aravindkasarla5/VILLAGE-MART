import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Download,
  History,
  QrCode,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Store,
  AlertCircle,
  Clock,
} from "lucide-react";
import {
  MembershipCardDoc,
  downloadDigitalMembershipCardPng,
  formatMembershipDate,
  getDaysRemaining,
  getEffectiveCardStatus,
  getMembershipThemeByIdOrHex,
} from "../../lib/membershipService";

interface DigitalMembershipCardProps {
  card: MembershipCardDoc;
  renewalsEnabled?: boolean;
  onRenewClick?: (card: MembershipCardDoc) => void;
  onViewHistoryClick?: (card: MembershipCardDoc) => void;
  onOpenQrVerifyClick?: (card: MembershipCardDoc, qrDataUrl: string) => void;
  compact?: boolean;
  hideCustomerActions?: boolean;
}

export default function DigitalMembershipCard({
  card,
  renewalsEnabled = false,
  onRenewClick,
  onViewHistoryClick,
  onOpenQrVerifyClick,
  compact = false,
  hideCustomerActions = false,
}: DigitalMembershipCardProps) {
  const [flipped, setFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const theme = getMembershipThemeByIdOrHex(card.cardColorId, card.cardColorHex);
  const effectiveStatus = getEffectiveCardStatus(card);
  const daysLeft = getDaysRemaining(card.expiresAtMs);

  useEffect(() => {
    let active = true;
    const payload = JSON.stringify({
      cardId: card.cardId,
      num: card.membershipNumber,
      shopId: card.shopId,
      sig: card.qrSignature || "",
    });
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#111827", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [card.cardId, card.membershipNumber, card.shopId, card.qrSignature]);

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(card.membershipNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadDigitalMembershipCardPng(card, qrDataUrl);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white border border-zinc-200 shadow-sm overflow-hidden flex flex-col">
      {/* Main Colored Card Face */}
      <div
        className={`relative text-white ${compact ? "p-5" : "p-6"} transition-all`}
        style={{ background: theme.gradientCss }}
      >
        <div className="absolute -right-12 -top-12 w-40 h-40 rounded-full bg-white/10 pointer-events-none" />
        <div className="absolute -left-10 -bottom-14 w-36 h-36 rounded-full bg-white/5 pointer-events-none" />

        {!flipped ? (
          <div className="relative z-10 space-y-4">
            {/* Top Row: Shop Logo + Name + Active Badge */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center overflow-hidden shrink-0">
                  {card.shopLogoUrl ? (
                    <img
                      src={card.shopLogoUrl}
                      alt={card.shopName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Store size={20} className="text-white" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-widest text-white/75 font-semibold">
                    Shop Membership Card
                  </p>
                  <h3 className="text-lg font-extrabold truncate leading-tight">
                    {card.shopName}
                  </h3>
                </div>
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider ${
                    effectiveStatus === "active"
                      ? "bg-emerald-400/25 text-emerald-100 border border-emerald-300/40"
                      : "bg-red-500/30 text-red-100 border border-red-300/40"
                  }`}
                >
                  {effectiveStatus === "active"
                    ? "Active"
                    : effectiveStatus === "suspended"
                    ? "Suspended"
                    : "Expired"}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[11px] font-extrabold tracking-wide">
                  2% OFF
                </span>
              </div>
            </div>

            {/* Middle Row: Cardholder & Membership Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/70 font-semibold">
                  Cardholder
                </p>
                <p className="text-sm font-bold truncate mt-0.5">{card.customerName}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/70 font-semibold">
                  Membership Number
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-sm font-bold tracking-wider">
                    {card.membershipNumber}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyNumber}
                    className="p-1 rounded-md bg-white/15 hover:bg-white/25 transition"
                    title="Copy Membership Number"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Dates & Paid Price Snapshot */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/15 text-xs text-white/90">
              <div className="flex items-center gap-3 flex-wrap">
                <span>Issued: {formatMembershipDate(card.issuedAtMs)}</span>
                <span>•</span>
                <span className="font-semibold">
                  Expires: {formatMembershipDate(card.expiresAtMs)}
                </span>
              </div>
              <span className="font-bold bg-black/20 px-2.5 py-0.5 rounded-md">
                Paid ₹{card.pricePaidSnapshot}
              </span>
            </div>

            {/* Shop-only disclaimer */}
            <div className="flex items-center justify-between gap-2 text-[11px] text-white/80">
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={13} className="shrink-0" />
                Valid ONLY at {card.shopName} on eligible products.
              </span>
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold shrink-0 transition"
              >
                <QrCode size={13} /> QR & Terms
              </button>
            </div>
          </div>
        ) : (
          <div className="relative z-10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode size={16} />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Verified Card QR & Terms
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFlipped(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition"
              >
                <RotateCw size={12} /> Front
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4 bg-black/20 rounded-2xl p-3">
              {qrDataUrl ? (
                <div className="bg-white p-2 rounded-xl shrink-0">
                  <img src={qrDataUrl} alt="Membership QR" className="w-24 h-24" />
                </div>
              ) : null}
              <div className="space-y-1.5 text-xs text-white/90 min-w-0 flex-1">
                <p className="font-bold">
                  {card.shopName} · {card.membershipNumber}
                </p>
                <p className="text-white/80 text-[11px] leading-relaxed line-clamp-3">
                  {card.termsSnapshot ||
                    `Fixed 2% discount applies automatically on eligible products sold by ${card.shopName}. Cannot be applied to other shops.`}
                </p>
                <p className="text-[11px] text-white/75">
                  Source:{" "}
                  <span className="font-semibold capitalize">
                    {String(card.source || "online").replace("_", " ")}
                  </span>
                  {card.receiptReference ? ` · Ref: ${card.receiptReference}` : ""}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Summary & Action Strip */}
      <div className="px-5 py-3.5 bg-zinc-50 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs text-zinc-600 flex-wrap">
          <span className="inline-flex items-center gap-1 font-semibold text-zinc-800">
            <Clock size={13} className="text-zinc-500" />
            {effectiveStatus === "active"
              ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
              : "Membership expired"}
          </span>
          <span>
            Used: <strong className="text-zinc-900">{card.usageCount || 0}</strong> orders
          </span>
          <span>
            Saved:{" "}
            <strong className="text-emerald-700">
              ₹{Number(card.totalDiscountSaved || 0).toFixed(2)}
            </strong>
          </span>
        </div>

        {!hideCustomerActions && (
          <div className="flex items-center gap-2 flex-wrap">
            {onViewHistoryClick && (
              <button
                type="button"
                onClick={() => onViewHistoryClick(card)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 text-xs font-semibold transition"
              >
                <History size={13} /> History
              </button>
            )}
            {onOpenQrVerifyClick && qrDataUrl && (
              <button
                type="button"
                onClick={() => onOpenQrVerifyClick(card, qrDataUrl)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 text-xs font-semibold transition"
              >
                <QrCode size={13} /> Verify QR
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 text-xs font-semibold transition disabled:opacity-60"
            >
              <Download size={13} /> {downloading ? "Saving..." : "Download"}
            </button>
            {onRenewClick &&
              renewalsEnabled &&
              (effectiveStatus === "expired" || daysLeft <= 7) && (
                <button
                  type="button"
                  onClick={() => onRenewClick(card)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                >
                  <RefreshCw size={13} /> Renew
                </button>
              )}
            {effectiveStatus === "expired" && !renewalsEnabled && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                <AlertCircle size={12} /> Renewals paused
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
