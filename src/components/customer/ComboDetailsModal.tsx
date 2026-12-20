import React from "react";
import {
  X,
  Store,
  Tag,
  Layers,
  Calendar,
  ShoppingCart,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Minus,
} from "lucide-react";
import { cn } from "../../lib/utils";
import ProductImage from "../ProductImage";
import {
  EvaluatedCombo,
  formatComboDateShort,
  formatRupeeAmount,
} from "../../lib/comboService";
import { formatShopTimestamp } from "../../lib/shopAvailabilityService";

interface ComboDetailsModalProps {
  evaluated: EvaluatedCombo;
  qtyInCart?: number;
  onClose: () => void;
  onAddToCart: (evaluated: EvaluatedCombo) => void;
  onUpdateCartQty?: (comboId: string, delta: number) => void;
}

export default function ComboDetailsModal({
  evaluated,
  qtyInCart = 0,
  onClose,
  onAddToCart,
  onUpdateCartQty,
}: ComboDetailsModalProps) {
  const {
    combo,
    effectiveStatus,
    purchasable,
    shopClosed,
    shopClosedReason,
    shopClosedMessage,
    shopExpectedReopenAt,
    maxPurchasableSets,
    pricing,
    resolvedItems,
    unavailableReason,
  } = evaluated;
  const expectedReopenLabel = shopExpectedReopenAt ? formatShopTimestamp(shopExpectedReopenAt) : "";

  const coverUrl = combo.coverImageUrl || resolvedItems[0]?.liveImageUrl || "";
  const hasValidity = Boolean(combo.startDate || combo.endDate);
  const validityLabel = combo.startDate && combo.endDate
    ? `${formatComboDateShort(combo.startDate)} – ${formatComboDateShort(combo.endDate)}`
    : combo.endDate
    ? `Valid till ${formatComboDateShort(combo.endDate)}`
    : combo.startDate
    ? `Starts ${formatComboDateShort(combo.startDate)}`
    : "";

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl border-2 border-orange-500/80 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden my-auto"
      >
        {/* Top Cover + Header */}
        <div className="relative h-52 sm:h-60 bg-stone-100 shrink-0 overflow-hidden">
          <ProductImage
            src={coverUrl}
            alt={combo.title}
            category="Combo Offer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close combo details"
            className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
          >
            <X size={18} />
          </button>

          <div className="absolute top-3.5 left-4 flex flex-wrap items-center gap-2">
            {shopClosed && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold shadow-md uppercase">
                SHOP CLOSED
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-orange-600 text-white text-xs font-extrabold shadow-md tabular-nums">
              <Tag size={12} />
              {pricing.discountPercentage}% OFF COMBO
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/70 text-amber-300 text-xs font-semibold">
              <Layers size={12} />
              {resolvedItems.length} Products Included
            </span>
          </div>

          <div className="absolute bottom-4 left-4 right-4 text-white">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200">
              <Store size={13} />
              <span>
                {combo.shopName || "Village Shop"} – {shopClosed ? "CLOSED" : "OPEN"}
              </span>
            </p>
            <h2
              className="text-xl sm:text-2xl font-bold leading-tight mt-0.5"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {combo.title}
            </h2>
          </div>
        </div>

        {/* Scrollable Details Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {shopClosed && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-4 space-y-1">
              <p className="text-xs font-extrabold uppercase tracking-wide text-red-700">
                THIS SHOP IS CURRENTLY CLOSED
              </p>
              <p className="text-xs text-red-800 leading-relaxed">
                {shopClosedMessage ||
                  "This shop is not accepting new orders right now. Please visit again later."}
              </p>
              {(shopClosedReason || expectedReopenLabel) && (
                <p className="text-[11px] font-semibold text-red-700/90 pt-0.5">
                  {shopClosedReason ? `Reason: ${shopClosedReason}` : ""}
                  {shopClosedReason && expectedReopenLabel ? " · " : ""}
                  {expectedReopenLabel ? `Expected reopening: ${expectedReopenLabel}` : ""}
                </p>
              )}
            </div>
          )}

          {combo.description && (
            <p className="text-sm text-stone-600 leading-relaxed">{combo.description}</p>
          )}

          {/* Availability & Validity Strip */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border",
                purchasable
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-red-50 text-red-700 border-red-200"
              )}
            >
              {purchasable ? (
                <>
                  <CheckCircle2 size={14} />
                  <span>
                    Available ({maxPurchasableSets} combo set{maxPurchasableSets === 1 ? "" : "s"} in stock)
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle size={14} />
                  <span>
                    {shopClosed
                      ? "Shop Closed — not accepting new orders"
                      : unavailableReason || `Currently ${effectiveStatus}`}
                  </span>
                </>
              )}
            </span>

            {hasValidity && validityLabel && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 text-stone-700 font-medium">
                <Calendar size={13} className="text-orange-600" />
                <span>{validityLabel}</span>
              </span>
            )}
          </div>

          {/* Complete Included Products Breakdown */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
              What's Inside This Combo ({resolvedItems.length} items)
            </h3>
            <div className="divide-y divide-stone-100 rounded-2xl border border-stone-200 overflow-hidden bg-white">
              {resolvedItems.map((it) => (
                <div
                  key={it.productId}
                  className="p-3 sm:p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-stone-100 border border-stone-200/80 shrink-0">
                      <ProductImage
                        src={it.liveImageUrl}
                        alt={it.liveName}
                        compact
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-zinc-950 capitalize truncate">
                        {it.liveName}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                        Qty: <span className="font-semibold text-zinc-900">{it.quantity}</span> × ₹
                        {formatRupeeAmount(it.livePrice)} / {it.liveUnit}
                      </p>
                      {it.insufficientStock && (
                        <p className="text-[11px] font-semibold text-red-600 mt-0.5">
                          {it.productMissing ? "Item unavailable" : `Only ${it.liveStock} left in stock`}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-sm font-bold text-zinc-900 tabular-nums shrink-0">
                    ₹{formatRupeeAmount(it.livePrice * it.quantity)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Price Breakdown Card */}
          <div className="rounded-2xl bg-orange-50/60 border border-orange-200/80 p-4 space-y-2 text-sm">
            <div className="flex items-center justify-between text-stone-600">
              <span>Original Total Price</span>
              <span className="font-semibold line-through tabular-nums">
                ₹{formatRupeeAmount(pricing.originalPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between text-emerald-700 font-semibold">
              <span>Combo Discount ({pricing.discountPercentage}% OFF)</span>
              <span className="tabular-nums">−₹{formatRupeeAmount(pricing.discountAmount)}</span>
            </div>
            <div className="flex items-center justify-between pt-2.5 border-t border-orange-200/80">
              <div>
                <span className="text-base font-bold text-zinc-950">Final Payable Amount</span>
                <p className="text-xs font-semibold text-emerald-700 tabular-nums">
                  Total Savings: ₹{formatRupeeAmount(pricing.savings)}
                </p>
              </div>
              <span
                className="text-2xl font-bold text-zinc-950 tabular-nums"
                style={{ fontFamily: "var(--font-display)" }}
              >
                ₹{formatRupeeAmount(pricing.finalPrice)}
              </span>
            </div>
          </div>
        </div>

        {/* Modal Footer Action */}
        <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-t border-stone-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-[11px] text-stone-500">Combo Price</p>
            <p className="text-xl font-bold text-zinc-950 tabular-nums leading-none">
              ₹{formatRupeeAmount(pricing.finalPrice)}
            </p>
          </div>

          {!purchasable ? (
            <button
              type="button"
              disabled
              className={cn(
                "px-5 py-3 rounded-2xl text-sm font-semibold cursor-not-allowed",
                shopClosed
                  ? "bg-red-50 text-red-700 border border-red-200"
                  : "bg-stone-200 text-stone-500"
              )}
            >
              {shopClosed ? "Shop Closed" : "Currently Unavailable"}
            </button>
          ) : qtyInCart > 0 && onUpdateCartQty ? (
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center gap-2 bg-[#151412] text-white rounded-2xl px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateCartQty(combo.id, -1)}
                  className="w-8 h-8 rounded-xl hover:bg-white/15 flex items-center justify-center"
                  aria-label="Decrease combo quantity"
                >
                  <Minus size={15} />
                </button>
                <span className="text-sm font-bold tabular-nums min-w-[24px] text-center">
                  {qtyInCart}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateCartQty(combo.id, 1)}
                  className="w-8 h-8 rounded-xl hover:bg-white/15 flex items-center justify-center"
                  aria-label="Increase combo quantity"
                >
                  <Plus size={15} />
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-800 hover:bg-white"
              >
                Done
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAddToCart(evaluated)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#151412] hover:bg-orange-600 text-white text-sm font-semibold transition-colors shadow-sm"
            >
              <ShoppingCart size={16} />
              <span>Add Combo to Cart</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
