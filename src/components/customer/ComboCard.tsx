import React from "react";
import {
  Store,
  Layers,
  Eye,
  ShoppingCart,
  Calendar,
  Tag,
  Check,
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

interface ComboCardProps {
  key?: any;
  evaluated: EvaluatedCombo;
  qtyInCart?: number;
  previewMode?: boolean;
  onViewDetails?: (evaluated: EvaluatedCombo) => void;
  onAddToCart?: (evaluated: EvaluatedCombo, e?: React.MouseEvent) => void;
  onUpdateCartQty?: (comboId: string, delta: number, e?: React.MouseEvent) => void;
}

/**
 * Reuses VillageMart's exact existing product card layout (`rounded-[26px]`, gallery-mat
 * 4:3 photo stage, editorial body & tactile footer) while adding a clean, clearly visible
 * combo border and prominently highlighting Discount %, Final Combo Price, and Total Savings.
 */
export default function ComboCard({
  evaluated,
  qtyInCart = 0,
  previewMode = false,
  onViewDetails,
  onAddToCart,
  onUpdateCartQty,
}: ComboCardProps) {
  const {
    combo,
    effectiveStatus,
    purchasable,
    shopClosed,
    maxPurchasableSets,
    pricing,
    resolvedItems,
    unavailableReason,
  } = evaluated;

  const coverUrl = combo.coverImageUrl || resolvedItems[0]?.liveImageUrl || "";
  const isLowStock = purchasable && maxPurchasableSets > 0 && maxPurchasableSets <= 5;
  const hasValidity = Boolean(combo.startDate || combo.endDate);

  const validityLabel = combo.startDate && combo.endDate
    ? `${formatComboDateShort(combo.startDate)} – ${formatComboDateShort(combo.endDate)}`
    : combo.endDate
    ? `Valid till ${formatComboDateShort(combo.endDate)}`
    : combo.startDate
    ? `From ${formatComboDateShort(combo.startDate)}`
    : "";

  const statusText = shopClosed
    ? "SHOP CLOSED"
    : effectiveStatus === "active"
    ? isLowStock
      ? `Only ${maxPurchasableSets} combo${maxPurchasableSets === 1 ? "" : "s"} left`
      : "In stock"
    : effectiveStatus === "paused"
    ? "Paused"
    : effectiveStatus === "scheduled"
    ? "Upcoming"
    : effectiveStatus === "expired"
    ? "Expired"
    : "Out of stock";

  return (
    <article
      onClick={() => {
        if (!previewMode && onViewDetails) onViewDetails(evaluated);
      }}
      className={cn(
        "group bg-white rounded-[26px] border-2 border-orange-500/80 ring-1 ring-orange-200/70 shadow-[0_6px_22px_-8px_rgba(234,88,12,0.18)] hover:shadow-[0_22px_44px_-16px_rgba(234,88,12,0.24)] hover:border-orange-600 hover:-translate-y-1 transition-all duration-300 flex flex-col overflow-hidden",
        !previewMode && onViewDetails && "cursor-pointer",
        !purchasable && !previewMode && "opacity-85 border-stone-300 ring-stone-200"
      )}
    >
      {/* Gallery-Mat Framed Photo Stage (matches VillageMart product cards) */}
      <div className="p-2.5 pb-0">
        <div className="relative aspect-[4/3] bg-stone-100 rounded-[16px] overflow-hidden">
          <ProductImage
            src={coverUrl}
            alt={combo.title}
            category="Combo Offer"
            className={cn(
              "w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-500 ease-out",
              !purchasable && !previewMode && "opacity-70 grayscale-[35%]"
            )}
          />

          {/* Editorial bottom contrast scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent pointer-events-none" />

          {/* Prominent Discount Percentage & Shop Closed Badge (Top-Left) */}
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 max-w-[70%]">
            {shopClosed && !previewMode && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white text-[11px] font-extrabold tracking-wide shadow-md uppercase">
                CLOSED
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-600 text-white text-xs font-extrabold tracking-tight shadow-md tabular-nums">
              <Tag size={11} />
              {pricing.discountPercentage}% OFF
            </span>
            {qtyInCart > 0 && !shopClosed && (
              <span className="bg-zinc-950/90 backdrop-blur-md text-white text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums shadow-sm">
                {qtyInCart} in basket
              </span>
            )}
          </div>

          {/* Combo Pack Indicator (Top-Right) */}
          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#151412]/85 backdrop-blur-md text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 shadow-sm">
            <Layers size={11} />
            <span>{resolvedItems.length} Items</span>
          </div>

          {/* Shop Origin Caption on Scrim */}
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-white pointer-events-none">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/95 truncate">
              <Store size={11} className="text-amber-300 shrink-0" />
              <span className="truncate">
                {combo.shopName || "Village Shop"} – {shopClosed ? "CLOSED" : "OPEN"}
              </span>
            </span>
            <span className="text-[11px] font-bold text-emerald-300 tabular-nums shrink-0">
              Save ₹{formatRupeeAmount(pricing.savings)}
            </span>
          </div>
        </div>
      </div>

      {/* Editorial Card Body & Highlighted Pricing Footer */}
      <div className="px-4 pt-3.5 pb-4 flex flex-col flex-1 justify-between gap-3 bg-gradient-to-b from-white via-white to-orange-50/30">
        <div className="space-y-2">
          {/* Status & Validity Meta */}
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-stone-500">
            <span className="font-semibold text-orange-700 truncate">Combo Offer</span>
            <span
              className={cn(
                "font-semibold shrink-0",
                shopClosed
                  ? "text-red-600 font-bold"
                  : effectiveStatus === "active"
                  ? isLowStock
                    ? "text-amber-700"
                    : "text-emerald-700"
                  : "text-red-600"
              )}
            >
              {statusText}
            </span>
          </div>

          {/* Combo Title */}
          <h3
            className="font-bold text-[1.12rem] text-zinc-950 leading-snug line-clamp-1 group-hover:text-orange-700 transition-colors"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {combo.title || "Untitled Combo"}
          </h3>

          {/* Included Products & Quantities List */}
          <div className="rounded-xl bg-stone-50/90 border border-stone-200/75 px-2.5 py-2 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
              Includes ({resolvedItems.length} products)
            </p>
            <ul className="space-y-1">
              {resolvedItems.slice(0, 4).map((it) => (
                <li
                  key={it.productId}
                  className="flex items-center justify-between gap-2 text-xs text-stone-700"
                >
                  <span className="truncate capitalize">
                    <span className="font-semibold text-zinc-900 tabular-nums">
                      {it.quantity}×
                    </span>{" "}
                    {it.liveName}
                  </span>
                  <span className="text-[11px] text-stone-400 tabular-nums shrink-0">
                    ₹{formatRupeeAmount(it.livePrice * it.quantity)}
                  </span>
                </li>
              ))}
              {resolvedItems.length > 4 && (
                <li className="text-[11px] font-semibold text-orange-700">
                  +{resolvedItems.length - 4} more item{resolvedItems.length - 4 === 1 ? "" : "s"}
                </li>
              )}
            </ul>
          </div>

          {/* Optional Offer Validity */}
          {hasValidity && validityLabel && (
            <p className="inline-flex items-center gap-1.5 text-[11px] text-stone-500">
              <Calendar size={11} className="text-orange-600 shrink-0" />
              <span className="truncate">{validityLabel}</span>
            </p>
          )}
        </div>

        {/* Highlighted Price & Savings Block + Action Buttons */}
        <div className="pt-3 border-t border-stone-200/80 space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span
                  className="text-[1.45rem] font-bold tracking-tight text-zinc-950 tabular-nums leading-none"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  ₹{formatRupeeAmount(pricing.finalPrice)}
                </span>
                <span className="text-xs font-medium text-stone-400 line-through tabular-nums">
                  ₹{formatRupeeAmount(pricing.originalPrice)}
                </span>
              </div>
              <p className="text-[11px] font-bold text-emerald-700 mt-1 tabular-nums">
                You save ₹{formatRupeeAmount(pricing.savings)} ({pricing.discountPercentage}% off)
              </p>
            </div>
          </div>

          {/* Actions: View Details + Add Combo to Cart */}
          {!previewMode && (
            <div className="grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => onViewDetails?.(evaluated)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white hover:border-zinc-900 text-zinc-800 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Eye size={13} />
                <span>View Details</span>
              </button>

              {!purchasable ? (
                <button
                  type="button"
                  disabled
                  title={unavailableReason || "Unavailable"}
                  className={cn(
                    "inline-flex items-center justify-center px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-not-allowed",
                    shopClosed
                      ? "bg-red-50 text-red-700 border border-red-200"
                      : "bg-stone-100 text-stone-400"
                  )}
                >
                  {shopClosed
                    ? "Shop Closed"
                    : effectiveStatus === "expired"
                    ? "Expired"
                    : effectiveStatus === "paused"
                    ? "Paused"
                    : effectiveStatus === "scheduled"
                    ? "Soon"
                    : "Sold Out"}
                </button>
              ) : qtyInCart > 0 && onUpdateCartQty ? (
                <div className="inline-flex items-center justify-between bg-[#151412] text-white rounded-xl px-1.5 py-1">
                  <button
                    type="button"
                    onClick={(e) => onUpdateCartQty(combo.id, -1, e)}
                    aria-label="Decrease combo quantity"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center transition-colors"
                  >
                    <Minus size={13} />
                  </button>
                  <span className="text-xs font-bold tabular-nums px-1">{qtyInCart}</span>
                  <button
                    type="button"
                    onClick={(e) => onUpdateCartQty(combo.id, 1, e)}
                    aria-label="Increase combo quantity"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center transition-colors"
                  >
                    <Plus size={13} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => onAddToCart?.(evaluated, e)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <ShoppingCart size={13} />
                  <span>Add Combo</span>
                </button>
              )}
            </div>
          )}

          {previewMode && (
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 rounded-xl px-3 py-2">
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} />
                Live Customer Preview
              </span>
              <span>Publishes Immediately</span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
