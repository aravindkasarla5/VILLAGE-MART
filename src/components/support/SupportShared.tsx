import React from "react";
import {
  Award,
  BookOpenCheck,
  CreditCard,
  Download,
  FileText,
  Gift,
  HelpCircle,
  Package,
  RotateCcw,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  User,
  Wallet,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import {
  SupportAttachment,
  SupportCategoryMeta,
  SupportOrderSnapshot,
  SupportPaymentSnapshot,
  formatBytes,
  formatSupportDateTime,
  safeSupportAttachmentUrl,
} from "../../lib/supportService";

export function SupportCategoryIcon({
  iconKey,
  size = 18,
  className = "",
}: {
  iconKey: SupportCategoryMeta["iconKey"];
  size?: number;
  className?: string;
}) {
  switch (iconKey) {
    case "package":
      return <Package size={size} className={className} />;
    case "creditCard":
      return <CreditCard size={size} className={className} />;
    case "shoppingBag":
      return <ShoppingBag size={size} className={className} />;
    case "truck":
      return <Truck size={size} className={className} />;
    case "xCircle":
      return <XCircle size={size} className={className} />;
    case "rotateCcw":
      return <RotateCcw size={size} className={className} />;
    case "wallet":
      return <Wallet size={size} className={className} />;
    case "bookOpen":
      return <BookOpenCheck size={size} className={className} />;
    case "user":
      return <User size={size} className={className} />;
    case "store":
      return <Store size={size} className={className} />;
    case "tag":
      return <Tag size={size} className={className} />;
    case "gift":
      return <Gift size={size} className={className} />;
    case "award":
      return <Award size={size} className={className} />;
    default:
      return <HelpCircle size={size} className={className} />;
  }
}

export function SupportAttachmentGallery({
  attachments,
  onPreviewImage,
  compact = false,
}: {
  attachments?: SupportAttachment[];
  onPreviewImage: (att: SupportAttachment) => void;
  compact?: boolean;
}) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2.5">
      {attachments.map((att) => {
        const safeUrl = safeSupportAttachmentUrl(att.dataUrl);
        if (!safeUrl) return null;
        const isImage = att.mimeType.startsWith("image/");

        if (isImage) {
          return (
            <button
              key={att.id || att.name}
              type="button"
              onClick={() => onPreviewImage({ ...att, dataUrl: safeUrl })}
              className={`group relative rounded-xl overflow-hidden border border-stone-200 bg-stone-100 hover:border-orange-400 transition-all text-left shrink-0 ${
                compact ? "w-20 h-20" : "w-28 h-24 sm:w-32 sm:h-28"
              }`}
              title={`Preview ${att.name}`}
            >
              <img
                src={safeUrl}
                alt={att.name}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
              <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-colors">
                <ZoomIn
                  size={18}
                  className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow"
                />
              </span>
            </button>
          );
        }

        return (
          <a
            key={att.id || att.name}
            href={safeUrl}
            download={att.name || "attachment.pdf"}
            className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border border-stone-200 bg-[#faf9f6] hover:border-orange-400 hover:bg-orange-50/50 transition-colors max-w-[230px]"
          >
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
              <FileText size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-stone-900 truncate">{att.name}</p>
              <p className="text-[10px] text-stone-500 tabular-nums">{formatBytes(att.sizeBytes)}</p>
            </div>
            <Download size={14} className="text-stone-400 shrink-0" />
          </a>
        );
      })}
    </div>
  );
}

export function SupportImageLightbox({
  attachment,
  onClose,
}: {
  attachment: SupportAttachment | null;
  onClose: () => void;
}) {
  if (!attachment) return null;
  const safeUrl = safeSupportAttachmentUrl(attachment.dataUrl);
  if (!safeUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#151412]/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Attachment preview"
    >
      <div
        className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl border border-stone-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-3 bg-[#faf9f6]">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-stone-900 truncate">{attachment.name}</p>
            <p className="text-[11px] text-stone-500 tabular-nums">
              {formatBytes(attachment.sizeBytes)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={safeUrl}
              download={attachment.name || "support-image.jpg"}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
            >
              <Download size={14} />
              Download
            </a>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 flex items-center justify-center"
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="p-4 bg-stone-950/95 flex items-center justify-center max-h-[75vh] overflow-auto">
          <img
            src={safeUrl}
            alt={attachment.name}
            className="max-w-full max-h-[68vh] object-contain rounded-xl"
          />
        </div>
      </div>
    </div>
  );
}

export function SupportLinkedContextCards({
  orderSnapshot,
  paymentSnapshot,
  viewerRole,
}: {
  orderSnapshot?: SupportOrderSnapshot | null;
  paymentSnapshot?: SupportPaymentSnapshot | null;
  viewerRole: "customer" | "shopkeeper" | "admin";
}) {
  if (!orderSnapshot && !paymentSnapshot) return null;

  const canSeeSensitiveRefs = viewerRole === "customer" || viewerRole === "admin";

  return (
    <div className="space-y-3">
      {paymentSnapshot && (
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/55 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 font-bold text-emerald-950">
              <CreditCard size={14} className="text-emerald-700" />
              <span>Attached Payment Details</span>
            </p>
            <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-bold uppercase text-emerald-800">
              {paymentSnapshot.verificationStage === "verified" ||
              paymentSnapshot.paymentStatus === "verified"
                ? "Verified"
                : paymentSnapshot.verificationStage === "pending_verification"
                ? "Pending Admin Verification"
                : paymentSnapshot.paymentStatus || "pending"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div className="min-w-0">
              <p className="text-emerald-900/65 font-medium">Payment ID</p>
              <p className="font-mono font-semibold text-stone-900 truncate">
                {paymentSnapshot.paymentId}
              </p>
            </div>
            {paymentSnapshot.orderId && (
              <div className="min-w-0">
                <p className="text-emerald-900/65 font-medium">Order ID</p>
                <p className="font-mono font-semibold text-stone-900 truncate">
                  #{paymentSnapshot.orderId.slice(-6).toUpperCase()}
                </p>
              </div>
            )}
            <div>
              <p className="text-emerald-900/65 font-medium">Amount</p>
              <p className="font-bold text-stone-900 tabular-nums">
                ₹{Number(paymentSnapshot.amount || 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div>
              <p className="text-emerald-900/65 font-medium">Method</p>
              <p className="font-semibold text-stone-900 uppercase">
                {paymentSnapshot.paymentMethod}
                {paymentSnapshot.paymentChannel ? ` · ${paymentSnapshot.paymentChannel}` : ""}
              </p>
            </div>
            <div>
              <p className="text-emerald-900/65 font-medium">Payment Status</p>
              <p className="font-semibold text-stone-900 capitalize">
                {paymentSnapshot.paymentStatus || "pending"}
              </p>
            </div>
            {paymentSnapshot.paymentDateIso && (
              <div className="min-w-0">
                <p className="text-emerald-900/65 font-medium">Date & Time</p>
                <p className="font-semibold text-stone-900 truncate">
                  {formatSupportDateTime(paymentSnapshot.paymentDateIso)}
                </p>
              </div>
            )}
            {canSeeSensitiveRefs && paymentSnapshot.transactionRef && (
              <div className="col-span-2 sm:col-span-3 min-w-0">
                <p className="text-emerald-900/65 font-medium">UTR / Transaction Reference</p>
                <p className="font-mono font-semibold text-stone-900 break-all">
                  {paymentSnapshot.transactionRef}
                </p>
              </div>
            )}
            {paymentSnapshot.refundStatus && (
              <div>
                <p className="text-emerald-900/65 font-medium">Refund Status</p>
                <p className="font-semibold text-stone-900 capitalize">
                  {paymentSnapshot.refundStatus}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {orderSnapshot && (
        <div className="rounded-2xl border border-orange-200/80 bg-orange-50/50 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 font-bold text-orange-950">
              <Package size={14} className="text-orange-700" />
              <span>Attached Order Details</span>
            </p>
            <span className="px-2 py-0.5 rounded-md bg-white border border-orange-200 text-[10px] font-bold uppercase text-orange-800">
              {orderSnapshot.orderStatus || "pending"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div className="min-w-0">
              <p className="text-orange-900/65 font-medium">Order ID</p>
              <p className="font-mono font-semibold text-stone-900 truncate">
                #{orderSnapshot.orderId.slice(-6).toUpperCase()}
              </p>
            </div>
            <div>
              <p className="text-orange-900/65 font-medium">Order Total</p>
              <p className="font-bold text-stone-900 tabular-nums">
                ₹{Number(orderSnapshot.totalAmount || 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-orange-900/65 font-medium">Shop</p>
              <p className="font-semibold text-stone-900 truncate">
                {orderSnapshot.shopName || "Village Shop"}
              </p>
            </div>
            {orderSnapshot.orderDateIso && (
              <div className="min-w-0">
                <p className="text-orange-900/65 font-medium">Order Date</p>
                <p className="font-semibold text-stone-900 truncate">
                  {formatSupportDateTime(orderSnapshot.orderDateIso)}
                </p>
              </div>
            )}
            <div>
              <p className="text-orange-900/65 font-medium">Payment</p>
              <p className="font-semibold text-stone-900 uppercase">
                {orderSnapshot.paymentMethod} · {orderSnapshot.paymentStatus}
              </p>
            </div>
            {viewerRole === "admin" && orderSnapshot.shopId && (
              <div className="min-w-0">
                <p className="text-orange-900/65 font-medium">Shop ID</p>
                <p className="font-mono text-stone-700 truncate">{orderSnapshot.shopId}</p>
              </div>
            )}
          </div>

          {Array.isArray(orderSnapshot.items) && orderSnapshot.items.length > 0 && (
            <div className="pt-2 border-t border-orange-200/70 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-orange-900/70">
                Items ({orderSnapshot.items.length})
              </p>
              <div className="space-y-1">
                {orderSnapshot.items.slice(0, 8).map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="flex items-center justify-between gap-2 text-[11px] text-stone-800"
                  >
                    <span className="truncate capitalize">
                      {item.quantity}× {item.name}
                    </span>
                    <span className="font-semibold tabular-nums shrink-0">
                      ₹{Number(item.price * item.quantity).toLocaleString("en-IN")}
                    </span>
                  </div>
                ))}
                {orderSnapshot.items.length > 8 && (
                  <p className="text-[10px] text-stone-500">
                    +{orderSnapshot.items.length - 8} more item(s)
                  </p>
                )}
              </div>
            </div>
          )}

          {orderSnapshot.deliveryAddress && (
            <p className="pt-2 border-t border-orange-200/70 text-[11px] text-stone-700 break-words">
              <span className="font-semibold text-stone-900">Delivery Address: </span>
              {orderSnapshot.deliveryAddress}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
