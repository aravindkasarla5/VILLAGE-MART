import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import {
  ArrowLeft,
  Banknote,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  History,
  MapPin,
  Package,
  Printer,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  X,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { cn } from "../../lib/utils";
import { roundRupees } from "../../lib/referralWalletService";
import {
  KathaAdjustmentDoc,
  KathaAuditLogDoc,
  KathaPaymentDoc,
  KathaPurchaseDoc,
  KathaReceiptDoc,
  KathaRecordDoc,
  downloadKathaReceiptHtml,
  formatIstTimestamp,
  isRecordEffectivelyOverdue,
} from "../../lib/kathaService";

type DetailSection = "all" | "purchases" | "payments" | "adjustments" | "timeline";

function maskIndianPhone(phone?: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "••••••";
  return `+91 ••••••${digits.slice(-4)}`;
}

function mergeByKey<T>(primary: T[], fallback: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  fallback.forEach((item) => {
    const k = getKey(item);
    if (k) map.set(k, item);
  });
  primary.forEach((item) => {
    const k = getKey(item);
    if (k) map.set(k, item);
  });
  return Array.from(map.values()).sort(
    (a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
  );
}

export default function CustomerKathaDetailPage() {
  const { recordId = "" } = useParams();
  const { user } = useAuth();

  const [record, setRecord] = useState<KathaRecordDoc | null>(null);
  const [shop, setShop] = useState<any>(null);
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [fallbackPurchases, setFallbackPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [payments, setPayments] = useState<KathaPaymentDoc[]>([]);
  const [fallbackPayments, setFallbackPayments] = useState<KathaPaymentDoc[]>([]);
  const [receipts, setReceipts] = useState<KathaReceiptDoc[]>([]);
  const [fallbackReceipts, setFallbackReceipts] = useState<KathaReceiptDoc[]>([]);
  const [adjustments, setAdjustments] = useState<KathaAdjustmentDoc[]>([]);
  const [fallbackAdjustments, setFallbackAdjustments] = useState<KathaAdjustmentDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<KathaAuditLogDoc[]>([]);
  const [fallbackAuditLogs, setFallbackAuditLogs] = useState<KathaAuditLogDoc[]>([]);

  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeSection, setActiveSection] = useState<DetailSection>("all");
  const [previewReceipt, setPreviewReceipt] = useState<KathaReceiptDoc | null>(null);

  useEffect(() => {
    if (!user?.uid || !recordId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setAccessDenied(false);

    const unsubRec = onSnapshot(
      doc(db, "kathaRecords", recordId),
      (snap) => {
        if (!snap.exists()) {
          setRecord(null);
          setLoading(false);
          return;
        }
        const data = { id: snap.id, ...snap.data() } as KathaRecordDoc;
        if (data.registeredCustomerId !== user.uid || data.linkStatus === "walkin") {
          setAccessDenied(true);
          setRecord(null);
        } else {
          setAccessDenied(false);
          setRecord(data);
        }
        setLoading(false);
      },
      (err) => {
        console.error("Katha record detail error:", err);
        setAccessDenied(true);
        setLoading(false);
      }
    );

    // Single-field where("registeredCustomerId", "==", user.uid) avoids composite-index errors
    const unsubPur = onSnapshot(
      query(
        collection(db, "kathaPurchases"),
        where("registeredCustomerId", "==", user.uid),
        limit(250)
      ),
      (snap) =>
        setPurchases(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaPurchaseDoc))
            .filter((p) => p.recordId === recordId)
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaPurchases listener error:", err)
    );

    const unsubPay = onSnapshot(
      query(
        collection(db, "kathaPayments"),
        where("registeredCustomerId", "==", user.uid),
        limit(250)
      ),
      (snap) =>
        setPayments(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaPaymentDoc))
            .filter((p) => p.recordId === recordId)
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaPayments listener error:", err)
    );

    const unsubRcpt = onSnapshot(
      query(
        collection(db, "kathaReceipts"),
        where("registeredCustomerId", "==", user.uid),
        limit(250)
      ),
      (snap) =>
        setReceipts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaReceiptDoc))
            .filter((r) => r.recordId === recordId)
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaReceipts listener error:", err)
    );

    const unsubAdj = onSnapshot(
      query(
        collection(db, "kathaAdjustments"),
        where("registeredCustomerId", "==", user.uid),
        limit(150)
      ),
      (snap) =>
        setAdjustments(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaAdjustmentDoc))
            .filter((a) => a.recordId === recordId)
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaAdjustments listener error:", err)
    );

    const unsubLog = onSnapshot(
      query(
        collection(db, "kathaAuditLogs"),
        where("registeredCustomerId", "==", user.uid),
        limit(250)
      ),
      (snap) =>
        setAuditLogs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaAuditLogDoc))
            .filter((l) => l.recordId === recordId)
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaAuditLogs listener error:", err)
    );

    return () => {
      unsubRec();
      unsubPur();
      unsubPay();
      unsubRcpt();
      unsubAdj();
      unsubLog();
    };
  }, [user?.uid, recordId]);

  // Legacy fallback: if record exists & is linked to customer, fetch any older child docs by recordId
  useEffect(() => {
    if (!user?.uid || !record || record.registeredCustomerId !== user.uid || record.linkStatus === "walkin") {
      return;
    }

    let cancelled = false;
    const loadByRecordId = async () => {
      const safeFetch = async <T,>(colName: string, setter: (rows: T[]) => void) => {
        try {
          const snap = await getDocs(
            query(collection(db, colName), where("recordId", "==", record.recordId), limit(80))
          );
          if (!cancelled) {
            setter(snap.docs.map((d) => ({ id: d.id, ...d.data() } as T)));
          }
        } catch {
          // Primary registeredCustomerId listener already covers indexed docs
        }
      };

      await Promise.all([
        Number(record.purchasesCount || 0) > 0 && purchases.length === 0
          ? safeFetch<KathaPurchaseDoc>("kathaPurchases", setFallbackPurchases)
          : Promise.resolve(),
        Number(record.paymentsCount || 0) > 0 && payments.length === 0
          ? safeFetch<KathaPaymentDoc>("kathaPayments", setFallbackPayments)
          : Promise.resolve(),
        Number(record.paymentsCount || 0) > 0 && receipts.length === 0
          ? safeFetch<KathaReceiptDoc>("kathaReceipts", setFallbackReceipts)
          : Promise.resolve(),
        Number(record.adjustmentsCount || 0) > 0 && adjustments.length === 0
          ? safeFetch<KathaAdjustmentDoc>("kathaAdjustments", setFallbackAdjustments)
          : Promise.resolve(),
        auditLogs.length === 0
          ? safeFetch<KathaAuditLogDoc>("kathaAuditLogs", setFallbackAuditLogs)
          : Promise.resolve(),
      ]);
    };

    void loadByRecordId();
    return () => {
      cancelled = true;
    };
  }, [
    user?.uid,
    record?.recordId,
    record?.registeredCustomerId,
    record?.linkStatus,
    record?.purchasesCount,
    record?.paymentsCount,
    record?.adjustmentsCount,
    purchases.length,
    payments.length,
    receipts.length,
    adjustments.length,
    auditLogs.length,
  ]);

  useEffect(() => {
    if (!record?.shopId) return;
    const uShop = onSnapshot(
      doc(db, "shops", record.shopId),
      (snap) => setShop(snap.exists() ? { id: snap.id, ...snap.data() } : null),
      () => {}
    );
    const uProd = onSnapshot(
      query(collection(db, "products"), where("shopId", "==", record.shopId), limit(150)),
      (snap) => setShopProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {}
    );
    return () => {
      uShop();
      uProd();
    };
  }, [record?.shopId]);

  const mergedPurchases = useMemo(
    () => mergeByKey<KathaPurchaseDoc>(purchases, fallbackPurchases, (p) => p.purchaseId || p.id),
    [purchases, fallbackPurchases]
  );
  const mergedPayments = useMemo(
    () => mergeByKey<KathaPaymentDoc>(payments, fallbackPayments, (p) => p.paymentId || p.id),
    [payments, fallbackPayments]
  );
  const mergedReceipts = useMemo(
    () => mergeByKey<KathaReceiptDoc>(receipts, fallbackReceipts, (r) => r.receiptId || r.id),
    [receipts, fallbackReceipts]
  );
  const mergedAdjustments = useMemo(
    () =>
      mergeByKey<KathaAdjustmentDoc>(adjustments, fallbackAdjustments, (a) => a.adjustmentId || a.id),
    [adjustments, fallbackAdjustments]
  );
  const mergedAuditLogs = useMemo(
    () => mergeByKey<KathaAuditLogDoc>(auditLogs, fallbackAuditLogs, (l) => l.logId || l.id),
    [auditLogs, fallbackAuditLogs]
  );

  const productImageMap = useMemo(() => {
    const map: Record<string, string> = {};
    shopProducts.forEach((p) => {
      if (p.id && p.imageUrl) {
        map[p.id] = p.imageUrl;
      }
    });
    return map;
  }, [shopProducts]);

  const receiptByPaymentId = useMemo(() => {
    const map: Record<string, KathaReceiptDoc> = {};
    mergedReceipts.forEach((r) => {
      if (r.paymentId) map[r.paymentId] = r;
    });
    return map;
  }, [mergedReceipts]);

  const closureReceipt = useMemo(
    () => mergedReceipts.find((r) => r.receiptType === "katha_closure") || null,
    [mergedReceipts]
  );

  const totalLineItemsCount = useMemo(
    () => mergedPurchases.reduce((sum, p) => sum + (Array.isArray(p.items) ? p.items.length : 0), 0),
    [mergedPurchases]
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-44 rounded-[28px] bg-white border border-stone-200 animate-pulse" />
        <div className="h-64 rounded-[26px] bg-white border border-stone-200 animate-pulse" />
      </div>
    );
  }

  if (accessDenied || !record) {
    return (
      <div className="bg-white rounded-[28px] border border-stone-200 p-10 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center">
          <BookOpenCheck size={22} />
        </div>
        <h2
          className="text-xl font-bold text-stone-900"
          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
        >
          {accessDenied ? "Katha Record Not Accessible" : "Katha Record Not Found"}
        </h2>
        <p className="text-xs sm:text-sm text-stone-500 max-w-md mx-auto">
          {accessDenied
            ? "You can only view Digital Katha records linked directly to your VillageMart account."
            : "This Katha record does not exist or is no longer available."}
        </p>
        <Link
          to="/customer/katha"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] text-white text-xs font-semibold"
        >
          <ArrowLeft size={14} /> Back to My Digital Katha
        </Link>
      </div>
    );
  }

  const shopName = record.shopName || shop?.name || "VillageMart Shop";
  const shopLocation = record.shopLocation || shop?.address || "";
  const shopLogoUrl = record.shopLogoUrl || shop?.imageUrl || "";
  const effOverdue = isRecordEffectivelyOverdue(record);
  const totalCredit = roundRupees(record.totalCreditAmount || 0);
  const totalPaid = roundRupees(record.totalPaidAmount || 0);
  const remaining = roundRupees(record.remainingBalance || 0);
  const progressPct =
    totalCredit > 0 ? Math.min(100, Math.round((totalPaid / totalCredit) * 100)) : 0;

  const statusLabel =
    record.status === "closed"
      ? "CLOSED"
      : effOverdue
      ? "OVERDUE"
      : record.status === "settled"
      ? "SETTLED"
      : record.status === "partial"
      ? "PARTIAL"
      : "OPEN";

  const showPurchases = activeSection === "all" || activeSection === "purchases";
  const showPayments = activeSection === "all" || activeSection === "payments";
  const showAdjustments = activeSection === "all" || activeSection === "adjustments";
  const showTimeline = activeSection === "all" || activeSection === "timeline";

  return (
    <div className="space-y-5 pb-8">
      {/* Top Breadcrumb + Print Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/customer/katha"
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-stone-200 hover:border-stone-900 text-xs sm:text-sm font-semibold text-stone-800 transition-colors"
        >
          <ArrowLeft size={15} />
          <span>Back to My Digital Katha</span>
        </Link>

        {closureReceipt && (
          <button
            type="button"
            onClick={() => downloadKathaReceiptHtml(closureReceipt)}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
          >
            <Download size={14} />
            <span>Settlement Certificate</span>
          </button>
        )}
      </div>

      {/* Physical Shop Cash Policy Notice */}
      <div className="rounded-2xl bg-[#fffaf4] border border-amber-200/90 px-4 sm:px-5 py-3 flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
          <Banknote size={17} />
        </div>
        <div className="text-xs sm:text-sm text-stone-700">
          <span className="font-bold text-stone-900">Physical Shop Cash Payment Only: </span>
          <span>
            Please pay remaining Katha dues physically in cash at {shopName}. Online payment links and
            wallet transfers are not supported for Katha settlement.
          </span>
        </div>
      </div>

      {/* Section 1: Katha Overview Header Card */}
      <section className="rounded-[28px] bg-[#151412] text-white p-5 sm:p-7 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {shopLogoUrl ? (
              <img
                src={shopLogoUrl}
                alt={shopName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-300 text-[#151412] flex items-center justify-center font-bold text-xl shrink-0">
                {shopName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-bold text-amber-300">{record.kathaNumber}</span>
                <span className="text-stone-500">·</span>
                <span className="px-2 py-0.5 rounded-md bg-white/10 text-white font-bold uppercase tracking-wider text-[11px]">
                  {statusLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                  <ShieldCheck size={13} />
                  {record.linkStatus === "claimed_verified" ? "OTP Verified Link" : "Linked Account"}
                </span>
              </div>
              <h1
                className="text-2xl sm:text-3xl font-bold text-white leading-tight"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {shopName}
              </h1>
              {shopLocation && (
                <p className="text-xs text-stone-300 flex items-center gap-1.5">
                  <MapPin size={13} className="shrink-0 text-stone-400" />
                  <span>{shopLocation}</span>
                </p>
              )}
            </div>
          </div>

          <div className="lg:text-right shrink-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-stone-400">
              Remaining Balance Due
            </p>
            <p
              className={cn(
                "text-3xl sm:text-4xl font-bold tabular-nums leading-none mt-1",
                remaining > 0 ? "text-amber-300" : "text-emerald-300"
              )}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              ₹{remaining.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-stone-300 mt-1 tabular-nums">
              {progressPct}% settled ({mergedPurchases.length || record.purchasesCount || 0} bills ·{" "}
              {mergedPayments.length || record.paymentsCount || 0} cash payments)
            </p>
          </div>
        </div>

        {/* Repayment Progress Bar */}
        <div className="space-y-1.5">
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                remaining <= 0 ? "bg-emerald-400" : "bg-amber-300"
              )}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-stone-400 tabular-nums">
            <span>Paid in Cash: ₹{totalPaid.toLocaleString("en-IN")}</span>
            <span>Total Credit: ₹{totalCredit.toLocaleString("en-IN")}</span>
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3.5 border-t border-white/10 text-xs">
          <div>
            <p className="text-stone-400">Account Holder</p>
            <p className="font-semibold text-white mt-0.5 truncate">
              {record.customerName || "Customer"}
            </p>
            <p className="text-[11px] text-stone-400 font-mono">{maskIndianPhone(record.normalizedPhone)}</p>
          </div>
          <div>
            <p className="text-stone-400">First / Last Purchase</p>
            <p className="font-semibold text-white mt-0.5 tabular-nums">
              {record.firstPurchaseDateIst || record.lastPurchaseDateIst || "—"}
            </p>
            <p className="text-[11px] text-stone-400 tabular-nums">
              Latest: {record.lastPurchaseDateIst || "—"}
            </p>
          </div>
          <div>
            <p className="text-stone-400">Due Date &amp; Limit</p>
            <p className={cn("font-semibold mt-0.5 tabular-nums", effOverdue ? "text-red-300" : "text-white")}>
              {record.dueDate || "No fixed due date"}
            </p>
            <p className="text-[11px] text-stone-400 tabular-nums">
              Limit: {record.creditLimit ? `₹${record.creditLimit.toLocaleString("en-IN")}` : "Shop managed"}
            </p>
          </div>
          <div>
            <p className="text-stone-400">Last Cash Payment</p>
            <p className="font-semibold text-white mt-0.5 tabular-nums">
              {record.lastPaymentDateIst || "None yet"}
            </p>
            <p className="text-[11px] text-stone-400">Physical counter only</p>
          </div>
        </div>
      </section>

      {/* Section Navigation */}
      <div className="bg-white rounded-2xl border border-stone-200/90 p-2 flex flex-wrap gap-1.5">
        {(
          [
            { id: "all", label: "Full Passbook View" },
            { id: "purchases", label: `Products & Bills (${mergedPurchases.length})` },
            { id: "payments", label: `Cash Payments & Receipts (${mergedPayments.length})` },
            { id: "adjustments", label: `Returns & Adjustments (${mergedAdjustments.length})` },
            { id: "timeline", label: `Activity Timeline (${mergedAuditLogs.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSection(tab.id)}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer",
              activeSection === tab.id
                ? "bg-[#151412] text-white"
                : "text-stone-600 hover:bg-stone-100"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Section 2: Chronological Credit Purchase History (Itemized Product Details) */}
      {showPurchases && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <ShoppingBag size={18} />
              </div>
              <div>
                <h2
                  className="text-lg sm:text-xl font-bold text-stone-950"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Purchased Products &amp; Bills
                </h2>
                <p className="text-[11px] text-stone-500">
                  Itemized breakdown of products added to your shop Katha
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-stone-600 tabular-nums">
              {totalLineItemsCount > 0 ? `${totalLineItemsCount} item(s) · ` : ""}
              {mergedPurchases.length || record.purchasesCount || 0} bill(s) · ₹{totalCredit.toLocaleString("en-IN")}
            </span>
          </div>

          {mergedPurchases.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[#faf9f6] border border-stone-200/80 text-xs sm:text-sm text-stone-600 space-y-1.5">
              {Number(record.purchasesCount || 0) > 0 && record.lastPurchaseSummary ? (
                <>
                  <p className="font-bold text-stone-900">
                    Recorded Bill ({record.lastPurchaseDateIst || "Recent IST"}):{" "}
                    <span className="text-orange-600">₹{totalCredit.toLocaleString("en-IN")}</span>
                  </p>
                  <p className="font-medium text-stone-800">{record.lastPurchaseSummary}</p>
                </>
              ) : (
                <p className="text-center py-4 text-stone-500">No credit purchases recorded yet.</p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {mergedPurchases.map((pur) => (
                <div
                  key={pur.purchaseId}
                  className="rounded-2xl border border-stone-200/90 bg-[#fcfbf8] overflow-hidden"
                >
                  <div className="px-4 py-3 bg-stone-50 border-b border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-stone-900 tabular-nums">{pur.dateIst} IST</span>
                      {pur.billReference && (
                        <span className="font-mono px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-700">
                          Bill #{pur.billReference}
                        </span>
                      )}
                      <span className="text-stone-500">{formatIstTimestamp(pur.createdAt)}</span>
                      <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 font-semibold tabular-nums">
                        {pur.items?.length || 0} item{(pur.items?.length || 0) === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="text-base font-bold text-stone-950">
                        +₹{roundRupees(pur.subtotalAmount).toLocaleString("en-IN")}
                      </span>
                      {typeof pur.newBalance === "number" && (
                        <span className="block text-[11px] text-stone-500">
                          Bal ₹{roundRupees(pur.previousBalance || 0).toLocaleString("en-IN")} → ₹
                          {roundRupees(pur.newBalance).toLocaleString("en-IN")}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-stone-100 px-4">
                    {(pur.items || []).map((item, idx) => {
                      const imgUrl =
                        item.productImageUrl ||
                        (item.productId ? productImageMap[item.productId] : "") ||
                        "";
                      return (
                        <div key={idx} className="py-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
                          <div className="flex items-center gap-3 min-w-0">
                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={item.productName}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-xl object-cover border border-stone-200 shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-stone-100 text-stone-500 flex items-center justify-center shrink-0">
                                <Package size={17} />
                              </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <p className="font-semibold text-stone-950 truncate">{item.productName}</p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 tabular-nums">
                                <span className="font-medium text-stone-700">
                                  Qty: {item.quantity} {item.unit || "pcs"} × ₹
                                  {roundRupees(item.unitPrice).toLocaleString("en-IN")}
                                </span>
                                <span className="text-stone-300">·</span>
                                <span>
                                  {item.itemType === "product" ? "Catalog Product" : "Store Item"}
                                </span>
                              </div>
                            </div>
                          </div>
                          <span className="font-bold text-stone-950 tabular-nums shrink-0 text-sm sm:text-base">
                            ₹{roundRupees(item.lineTotal).toLocaleString("en-IN")}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {pur.billNote && (
                    <div className="px-4 py-2.5 border-t border-stone-100 bg-white text-xs text-stone-600">
                      Note: {pur.billNote}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section 3: Complete Cash Payment History & Official Receipts */}
      {showPayments && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <Receipt size={18} className="text-emerald-700" />
              <h2
                className="text-lg sm:text-xl font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Cash Payment History &amp; Receipts
              </h2>
            </div>
            <span className="text-xs font-semibold text-stone-500 tabular-nums">
              {mergedPayments.length} payment(s) · ₹{totalPaid.toLocaleString("en-IN")}
            </span>
          </div>

          {mergedPayments.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#faf9f6] border border-stone-200/80 text-center text-xs sm:text-sm text-stone-500">
              No payments recorded yet. Visit {shopName} to make a physical cash payment toward your balance.
            </div>
          ) : (
            <div className="space-y-3">
              {mergedPayments.map((pay) => {
                const rcpt = receiptByPaymentId[pay.paymentId];
                const isCash = pay.mode === "cash";
                return (
                  <div
                    key={pay.paymentId}
                    className="p-4 rounded-2xl border border-stone-200/90 bg-[#fcfbf8] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                          <CheckCircle2 size={14} />
                          {isCash ? "Physical Cash at Shop Counter" : `Historical (${pay.mode.replace("_", " ")})`}
                        </span>
                        {pay.receiptNumber && (
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-700">
                            {pay.receiptNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-600 tabular-nums">
                        {formatIstTimestamp(pay.createdAt)} · Balance ₹
                        {roundRupees(pay.balanceBefore || 0).toLocaleString("en-IN")} → ₹
                        {roundRupees(pay.balanceAfter || 0).toLocaleString("en-IN")}
                      </p>
                      {pay.notes && <p className="text-xs text-stone-500">Note: {pay.notes}</p>}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span
                        className="text-xl font-bold text-emerald-700 tabular-nums"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        -₹{roundRupees(pay.amount).toLocaleString("en-IN")}
                      </span>
                      {rcpt && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewReceipt(rcpt)}
                            className="px-3 py-2 rounded-xl border border-stone-200 hover:border-stone-900 bg-white text-xs font-semibold text-stone-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye size={13} /> View
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadKathaReceiptHtml(rcpt)}
                            className="px-3 py-2 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download size={13} /> Receipt
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 4: Returns & Adjustments */}
      {showAdjustments && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <RotateCcw size={18} className="text-amber-700" />
              <h2
                className="text-lg sm:text-xl font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Returns &amp; Ledger Adjustments
              </h2>
            </div>
            <span className="text-xs font-semibold text-stone-500 tabular-nums">
              {mergedAdjustments.length} entry(s)
            </span>
          </div>

          {mergedAdjustments.length === 0 ? (
            <p className="text-xs sm:text-sm text-stone-500 py-3">
              No item returns or balance adjustments recorded on this Katha.
            </p>
          ) : (
            <div className="space-y-2.5">
              {mergedAdjustments.map((adj) => {
                const isDebit = adj.adjustmentType === "correction_debit";
                return (
                  <div
                    key={adj.adjustmentId}
                    className="p-3.5 rounded-2xl border border-stone-200 bg-[#fcfbf8] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-stone-900 uppercase">
                        {adj.adjustmentType.replace(/_/g, " ")} · {adj.dateIst} IST
                      </p>
                      <p className="text-stone-700">{adj.reason}</p>
                      <p className="text-stone-500 tabular-nums">
                        Balance ₹{roundRupees(adj.previousBalance || 0).toLocaleString("en-IN")} → ₹
                        {roundRupees(adj.newBalance || 0).toLocaleString("en-IN")}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "text-base font-bold tabular-nums",
                        isDebit ? "text-orange-600" : "text-emerald-700"
                      )}
                    >
                      {isDebit ? "+" : "-"}₹{roundRupees(adj.amount).toLocaleString("en-IN")}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 5: Complete Activity Timeline */}
      {showTimeline && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <History size={18} className="text-stone-700" />
              <h2
                className="text-lg sm:text-xl font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Activity Timeline
              </h2>
            </div>
            <span className="text-xs text-stone-500">{mergedAuditLogs.length} events (IST)</span>
          </div>

          {mergedAuditLogs.length === 0 ? (
            <p className="text-xs sm:text-sm text-stone-500 py-3">
              Activity logs will populate automatically with each purchase and cash payment.
            </p>
          ) : (
            <div className="divide-y divide-stone-100">
              {mergedAuditLogs.map((log) => (
                <div key={log.logId} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                  <div className="space-y-0.5">
                    <span className="inline-block font-bold uppercase tracking-wider text-[10px] text-amber-800">
                      {log.action.replace(/_/g, " ")}
                    </span>
                    <p className="text-stone-800">{log.summary}</p>
                  </div>
                  <span className="text-stone-400 whitespace-nowrap flex items-center gap-1">
                    <Clock size={12} />
                    {formatIstTimestamp(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Receipt Preview & Print Modal */}
      {previewReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-stone-100 pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  {previewReceipt.receiptType === "katha_closure"
                    ? "Katha Settlement Certificate"
                    : "Official Shop Cash Receipt"}
                </p>
                <h3
                  className="text-xl font-bold text-stone-950 mt-0.5"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {previewReceipt.shopName || shopName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-2xl bg-[#faf9f6] border border-stone-200 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">Receipt #</span>
                <span className="font-mono font-bold text-stone-900">{previewReceipt.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Katha Ref</span>
                <span className="font-mono font-semibold text-stone-800">{previewReceipt.kathaNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Issued At</span>
                <span className="text-stone-800">
                  {previewReceipt.issuedAtIst || formatIstTimestamp(previewReceipt.createdAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Balance Before</span>
                <span className="font-semibold tabular-nums">
                  ₹{roundRupees(previewReceipt.balanceBefore || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Balance After</span>
                <span className="font-bold text-emerald-700 tabular-nums">
                  ₹{roundRupees(previewReceipt.balanceAfter || 0).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="pt-2.5 border-t border-stone-200 flex justify-between items-center">
                <span className="font-bold text-stone-900">Amount Received (Cash)</span>
                <span
                  className="text-2xl font-bold text-stone-950 tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  ₹{roundRupees(previewReceipt.amount).toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2.5 rounded-xl border border-stone-200 hover:border-stone-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} /> Print
              </button>
              <button
                type="button"
                onClick={() => downloadKathaReceiptHtml(previewReceipt)}
                className="px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={14} /> Download HTML Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
