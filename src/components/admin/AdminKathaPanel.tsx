import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  AlertTriangle,
  Archive,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  Flag,
  IndianRupee,
  KeyRound,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { cn } from "../../lib/utils";
import { roundRupees } from "../../lib/referralWalletService";
import {
  KathaAdjustmentDoc,
  KathaAuditLogDoc,
  KathaClaimRequestDoc,
  KathaCustomerDoc,
  KathaPaymentDoc,
  KathaPurchaseDoc,
  KathaRecordDoc,
  backfillLinkedKathaChildDocs,
  computeKathaSummaryMetrics,
  exportKathaLedgerCsv,
  formatIstTimestamp,
  getClientIstDateString,
  isRecordEffectivelyOverdue,
  reviewKathaClaimTransaction,
} from "../../lib/kathaService";

type AdminKathaTab = "records" | "payments" | "claims" | "closed" | "audit";

function getAdminLinkMeta(rec: KathaRecordDoc): { text: string; linked: boolean } {
  if (rec.linkStatus === "claimed_verified") {
    return { text: "OTP Claimed", linked: true };
  }
  if (rec.linkStatus === "linked_registered" || (rec.registeredCustomerId && rec.linkStatus !== "walkin")) {
    return { text: "Linked Account", linked: true };
  }
  return { text: "Walk-In Only", linked: false };
}

export default function AdminKathaPanel() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<AdminKathaTab>("records");
  const [shops, setShops] = useState<any[]>([]);
  const [customers, setCustomers] = useState<KathaCustomerDoc[]>([]);
  const [records, setRecords] = useState<KathaRecordDoc[]>([]);
  const [purchases, setPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [payments, setPayments] = useState<KathaPaymentDoc[]>([]);
  const [adjustments, setAdjustments] = useState<KathaAdjustmentDoc[]>([]);
  const [claims, setClaims] = useState<KathaClaimRequestDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<KathaAuditLogDoc[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [shopFilter, setShopFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "open" | "partial" | "overdue" | "settled" | "closed" | "suspicious"
  >("all");
  const [paymentModeFilter, setPaymentModeFilter] = useState<
    "all" | "cash" | "online_qr" | "online_link" | "online_manual"
  >("all");

  const [inspectRecord, setInspectRecord] = useState<KathaRecordDoc | null>(null);
  const [inspectPaymentProof, setInspectPaymentProof] = useState<KathaPaymentDoc | null>(null);
  const [flagTarget, setFlagTarget] = useState<{
    type: "record" | "payment";
    doc: KathaRecordDoc | KathaPaymentDoc;
  } | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [flagBusy, setFlagBusy] = useState(false);

  const [reviewClaim, setReviewClaim] = useState<KathaClaimRequestDoc | null>(null);
  const [claimDecisionNote, setClaimDecisionNote] = useState("");
  const [claimReviewBusy, setClaimReviewBusy] = useState(false);

  useEffect(() => {
    const uShops = onSnapshot(query(collection(db, "shops"), limit(200)), (s) =>
      setShops(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const uCust = onSnapshot(query(collection(db, "kathaCustomers"), limit(400)), (s) =>
      setCustomers(s.docs.map((d) => ({ id: d.id, ...d.data() } as KathaCustomerDoc)))
    );
    const uRec = onSnapshot(query(collection(db, "kathaRecords"), limit(400)), (s) =>
      setRecords(
        s.docs
          .map((d) => ({ id: d.id, ...d.data() } as KathaRecordDoc))
          .sort((a: any, b: any) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0))
      )
    );
    const uPur = onSnapshot(query(collection(db, "kathaPurchases"), limit(500)), (s) =>
      setPurchases(
        s.docs
          .map((d) => ({ id: d.id, ...d.data() } as KathaPurchaseDoc))
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      )
    );
    const uPay = onSnapshot(query(collection(db, "kathaPayments"), limit(500)), (s) =>
      setPayments(
        s.docs
          .map((d) => ({ id: d.id, ...d.data() } as KathaPaymentDoc))
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      )
    );
    const uAdj = onSnapshot(
      query(collection(db, "kathaAdjustments"), limit(300)),
      (s) =>
        setAdjustments(
          s.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaAdjustmentDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setAdjustments([])
    );
    const uClaims = onSnapshot(
      query(collection(db, "kathaClaimRequests"), limit(150)),
      (s) =>
        setClaims(
          s.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaClaimRequestDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setClaims([])
    );
    const uLog = onSnapshot(query(collection(db, "kathaAuditLogs"), limit(400)), (s) =>
      setAuditLogs(
        s.docs
          .map((d) => ({ id: d.id, ...d.data() } as KathaAuditLogDoc))
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      )
    );

    return () => {
      uShops();
      uCust();
      uRec();
      uPur();
      uPay();
      uAdj();
      uClaims();
      uLog();
    };
  }, []);

  const backfilledRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const rec of records) {
      if (!rec.registeredCustomerId || rec.linkStatus === "walkin") continue;
      if (backfilledRef.current.has(rec.recordId)) continue;
      const needsBackfill =
        purchases.some((p) => p.recordId === rec.recordId && !p.registeredCustomerId) ||
        payments.some((p) => p.recordId === rec.recordId && !p.registeredCustomerId) ||
        auditLogs.some((l) => l.recordId === rec.recordId && !l.registeredCustomerId);
      if (needsBackfill) {
        backfilledRef.current.add(rec.recordId);
        void backfillLinkedKathaChildDocs({
          record: rec,
          purchases,
          payments,
          receipts: [],
          auditLogs,
        }).catch(() => {});
      }
    }
  }, [records, purchases, payments, auditLogs]);

  const shopNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    shops.forEach((s) => {
      map[s.id] = s.name || "Village Shop";
    });
    return map;
  }, [shops]);

  const metrics = useMemo(
    () =>
      computeKathaSummaryMetrics({
        customers,
        records,
        purchases,
        payments,
      }),
    [customers, records, purchases, payments]
  );

  const linkedRecordsCount = useMemo(
    () => records.filter((r) => r.registeredCustomerId && r.linkStatus !== "walkin").length,
    [records]
  );

  const pendingClaimsCount = useMemo(
    () => claims.filter((c) => c.status === "pending_shop_approval").length,
    [claims]
  );

  const suspiciousCount = useMemo(
    () =>
      records.filter((r) => r.isSuspicious).length +
      payments.filter((p) => p.isSuspicious).length,
    [records, payments]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (activeTab === "closed" && r.status !== "closed") return false;
      if (shopFilter !== "all" && r.shopId !== shopFilter) return false;
      const effOverdue = isRecordEffectivelyOverdue(r);
      if (activeTab === "records") {
        if (statusFilter === "overdue" && !effOverdue) return false;
        if (statusFilter === "suspicious" && !r.isSuspicious) return false;
        if (
          statusFilter !== "all" &&
          statusFilter !== "overdue" &&
          statusFilter !== "suspicious" &&
          r.status !== statusFilter
        ) {
          return false;
        }
      }
      if (!q) return true;
      const shopLabel = (r.shopName || shopNameMap[r.shopId] || "").toLowerCase();
      return (
        r.kathaNumber.toLowerCase().includes(q) ||
        (r.customerName || "").toLowerCase().includes(q) ||
        (r.nickname || "").toLowerCase().includes(q) ||
        r.normalizedPhone.includes(q) ||
        shopLabel.includes(q)
      );
    });
  }, [records, activeTab, shopFilter, statusFilter, searchQuery, shopNameMap]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      if (shopFilter !== "all" && p.shopId !== shopFilter) return false;
      if (paymentModeFilter !== "all" && p.mode !== paymentModeFilter) return false;
      if (!q) return true;
      const shopLabel = (p.shopName || shopNameMap[p.shopId] || "").toLowerCase();
      return (
        (p.kathaNumber || "").toLowerCase().includes(q) ||
        (p.utrNumber || "").toLowerCase().includes(q) ||
        (p.receiptNumber || "").toLowerCase().includes(q) ||
        (p.customerName || "").toLowerCase().includes(q) ||
        shopLabel.includes(q)
      );
    });
  }, [payments, shopFilter, paymentModeFilter, searchQuery, shopNameMap]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((c) => {
      if (shopFilter !== "all" && c.shopId !== shopFilter) return false;
      if (!q) return true;
      return (
        c.kathaNumber.toLowerCase().includes(q) ||
        (c.customerName || "").toLowerCase().includes(q) ||
        c.verifiedPhone.includes(q) ||
        (c.shopName || shopNameMap[c.shopId] || "").toLowerCase().includes(q)
      );
    });
  }, [claims, shopFilter, searchQuery, shopNameMap]);

  const filteredAdjustments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adjustments.filter((a) => {
      if (shopFilter !== "all" && a.shopId !== shopFilter) return false;
      if (!q) return true;
      return (
        (a.kathaNumber || "").toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q) ||
        (shopNameMap[a.shopId] || "").toLowerCase().includes(q)
      );
    });
  }, [adjustments, shopFilter, searchQuery, shopNameMap]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (shopFilter !== "all" && l.shopId !== shopFilter) return false;
      if (!q) return true;
      return (
        (l.kathaNumber || "").toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, shopFilter, searchQuery]);

  const inspectRecordPurchases = useMemo(
    () => (inspectRecord ? purchases.filter((p) => p.recordId === inspectRecord.recordId) : []),
    [purchases, inspectRecord]
  );
  const inspectRecordPayments = useMemo(
    () => (inspectRecord ? payments.filter((p) => p.recordId === inspectRecord.recordId) : []),
    [payments, inspectRecord]
  );
  const inspectRecordAdjustments = useMemo(
    () => (inspectRecord ? adjustments.filter((a) => a.recordId === inspectRecord.recordId) : []),
    [adjustments, inspectRecord]
  );

  const submitSuspiciousToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !flagTarget) return;
    setFlagBusy(true);
    try {
      const currentlyFlagged = Boolean(flagTarget.doc.isSuspicious);
      const nextFlagged = !currentlyFlagged;
      const cleanReason = nextFlagged ? flagReason.trim() || "Flagged by Admin for audit" : "";

      if (flagTarget.type === "record") {
        const rec = flagTarget.doc as KathaRecordDoc;
        await updateDoc(doc(db, "kathaRecords", rec.recordId), {
          isSuspicious: nextFlagged,
          suspiciousReason: cleanReason,
          updatedAt: serverTimestamp(),
        });
        const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        await setDoc(doc(db, "kathaAuditLogs", logId), {
          logId,
          shopId: rec.shopId,
          recordId: rec.recordId,
          kathaNumber: rec.kathaNumber,
          registeredCustomerId: rec.registeredCustomerId || "",
          actorUid: user.uid,
          actorRole: "admin",
          action: nextFlagged ? "admin_flagged_suspicious" : "admin_cleared_suspicious",
          summary: `${nextFlagged ? "Flagged" : "Cleared"} Katha ${rec.kathaNumber}${
            cleanReason ? `: ${cleanReason}` : ""
          }`.slice(0, 400),
          amountDelta: 0,
          dateIst: getClientIstDateString(),
          createdAt: serverTimestamp(),
        });
      } else {
        const pay = flagTarget.doc as KathaPaymentDoc;
        await updateDoc(doc(db, "kathaPayments", pay.paymentId), {
          isSuspicious: nextFlagged,
          suspiciousReason: cleanReason,
          updatedAt: serverTimestamp(),
        });
        const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        await setDoc(doc(db, "kathaAuditLogs", logId), {
          logId,
          shopId: pay.shopId,
          recordId: pay.recordId,
          kathaNumber: pay.kathaNumber || "",
          registeredCustomerId: pay.registeredCustomerId || "",
          actorUid: user.uid,
          actorRole: "admin",
          action: nextFlagged ? "admin_flagged_payment" : "admin_cleared_payment",
          summary: `${nextFlagged ? "Flagged" : "Cleared"} payment ${pay.paymentId} (₹${pay.amount})${
            cleanReason ? `: ${cleanReason}` : ""
          }`.slice(0, 400),
          amountDelta: 0,
          dateIst: getClientIstDateString(),
          createdAt: serverTimestamp(),
        });
      }

      showToast(nextFlagged ? "Marked as suspicious for audit" : "Suspicious flag cleared", "info");
      setFlagTarget(null);
      setFlagReason("");
    } catch (err: any) {
      showToast(err?.message || "Could not update audit flag.", "error");
    } finally {
      setFlagBusy(false);
    }
  };

  const handleAdminClaimReview = async (decision: "approve" | "reject") => {
    if (!user?.uid || !reviewClaim) return;
    if (decision === "reject" && !claimDecisionNote.trim()) {
      showToast("Provide a reason when rejecting a link claim.", "error");
      return;
    }
    setClaimReviewBusy(true);
    try {
      const res = await reviewKathaClaimTransaction({
        shopId: reviewClaim.shopId,
        actorUid: user.uid,
        claim: reviewClaim,
        decision,
        decisionNote: claimDecisionNote.trim(),
      });
      showToast(
        res.status === "approved"
          ? `Approved! Linked ${reviewClaim.kathaNumber} to customer portal.`
          : "Walk-in claim rejected.",
        res.status === "approved" ? "success" : "info"
      );
      setReviewClaim(null);
      setClaimDecisionNote("");
    } catch (err: any) {
      showToast(err?.message || "Failed to review claim request.", "error");
    } finally {
      setClaimReviewBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Canopy Header */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.68)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
          style={{
            background: "radial-gradient(circle, rgba(245,158,11,0.55) 0%, rgba(21,20,18,0) 70%)",
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-400">
              <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                <ShieldCheck size={14} />
                <span>Platform Credit Oversight</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>IST ({getClientIstDateString()})</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300 font-semibold">Cash-Only Policy</span>
              {suspiciousCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-300 font-semibold">{suspiciousCount} Suspicious Flags</span>
                </>
              )}
            </div>
            <h1
              className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Digital Katha Audit &amp; Oversight
            </h1>
            <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed">
              Cross-shop oversight of linked customer credit ledgers, physical cash collections,
              walk-in claim requests, adjustments, suspicious flags, and audit logs.
            </p>
          </div>

          <button
            type="button"
            onClick={() => exportKathaLedgerCsv(filteredRecords, "Admin-Global")}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-40 shrink-0 whitespace-nowrap"
          >
            <Download size={15} />
            <span>Export Filtered CSV</span>
          </button>
        </div>
      </section>

      {/* 10 Global Summary KPI Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <AdminKathaMetric label="Total Katha Customers" value={String(metrics.totalCustomers)} icon={Users} tone="dark" />
        <AdminKathaMetric label="Total Outstanding" value={`₹${metrics.totalOutstandingAmount.toLocaleString("en-IN")}`} icon={Wallet} tone="orange" />
        <AdminKathaMetric label="Total Credit Issued" value={`₹${metrics.totalCreditAmount.toLocaleString("en-IN")}`} icon={ShoppingBag} tone="neutral" />
        <AdminKathaMetric label="Total Collected" value={`₹${metrics.totalAmountCollected.toLocaleString("en-IN")}`} icon={CheckCircle2} tone="emerald" />
        <AdminKathaMetric label="Active Records" value={String(metrics.activeRecords)} icon={BookOpenCheck} tone="dark" />
        <AdminKathaMetric label="Overdue Records" value={String(metrics.overdueRecords)} icon={AlertTriangle} tone={metrics.overdueRecords > 0 ? "danger" : "neutral"} />
        <AdminKathaMetric label="Closed Records" value={String(metrics.closedRecords)} icon={Archive} tone="neutral" />
        <AdminKathaMetric label="Today Credit Purchases" value={`₹${metrics.todaysCreditPurchases.toLocaleString("en-IN")}`} icon={CalendarClock} tone="orange" />
        <AdminKathaMetric label="Today Cash Collections" value={`₹${metrics.todaysCashCollections.toLocaleString("en-IN")}`} icon={IndianRupee} tone="emerald" />
        <AdminKathaMetric label="Linked Accounts" value={String(linkedRecordsCount)} icon={UserCheck} tone="emerald" />
      </section>

      {/* Filter & Navigation Bar */}
      <div className="bg-white rounded-[24px] border border-stone-200/90 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "records", label: `All Kathas (${records.length})` },
              { id: "payments", label: `Payments & Cash (${payments.length})` },
              {
                id: "claims",
                label: `Claims & Adjustments (${claims.length + adjustments.length})`,
                badge: pendingClaimsCount,
              },
              { id: "closed", label: `Closed Archives (${metrics.closedRecords})` },
              { id: "audit", label: `Audit History (${auditLogs.length})` },
            ] as Array<{ id: AdminKathaTab; label: string; badge?: number }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0",
                activeTab === tab.id
                  ? "bg-[#151412] text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              )}
            >
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="px-1.5 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-bold tabular-nums">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Katha #, customer, mobile, UTR, shop..."
              className="w-full pl-9 pr-3 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-xs sm:text-sm outline-none focus:border-stone-900"
            />
          </div>

          <select
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-xs sm:text-sm font-semibold outline-none"
          >
            <option value="all">All Shops ({shops.length})</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name || s.id}
              </option>
            ))}
          </select>

          {activeTab === "records" ? (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-xs sm:text-sm font-semibold outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="partial">Partial</option>
              <option value="overdue">Overdue</option>
              <option value="settled">Settled</option>
              <option value="closed">Closed</option>
              <option value="suspicious">Flagged Suspicious</option>
            </select>
          ) : activeTab === "payments" ? (
            <select
              value={paymentModeFilter}
              onChange={(e) => setPaymentModeFilter(e.target.value as any)}
              className="px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-xs sm:text-sm font-semibold outline-none"
            >
              <option value="all">All Payment Modes</option>
              <option value="cash">Physical Cash Counter</option>
              <option value="online_qr">Historical Shop QR</option>
              <option value="online_link">Historical Link</option>
              <option value="online_manual">Historical Manual UTR</option>
            </select>
          ) : (
            <div className="px-3.5 py-2.5 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-500 flex items-center">
              Oversight &amp; verification feed
            </div>
          )}
        </div>
      </div>

      {/* RECORDS & CLOSED ARCHIVE TABLE */}
      {(activeTab === "records" || activeTab === "closed") && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
          {filteredRecords.length === 0 ? (
            <p className="p-10 text-center text-sm text-stone-500">No Katha records match your filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-stone-50 text-stone-500 border-b border-stone-100">
                  <tr>
                    <th className="py-3.5 px-4">Katha #</th>
                    <th className="py-3.5 px-4">Shop</th>
                    <th className="py-3.5 px-4">Customer &amp; Link</th>
                    <th className="py-3.5 px-4">Credit &amp; Progress</th>
                    <th className="py-3.5 px-4 text-right">Remaining</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Oversight</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredRecords.map((r) => {
                    const effOverdue = isRecordEffectivelyOverdue(r);
                    const linkMeta = getAdminLinkMeta(r);
                    const totalCredit = roundRupees(r.totalCreditAmount || 0);
                    const totalPaid = roundRupees(r.totalPaidAmount || 0);
                    const pct =
                      totalCredit > 0 ? Math.min(100, Math.round((totalPaid / totalCredit) * 100)) : 0;

                    return (
                      <tr key={r.recordId} className={cn("hover:bg-stone-50/70", r.isSuspicious && "bg-red-50/40")}>
                        <td className="py-3.5 px-4 font-mono font-bold text-stone-900 whitespace-nowrap">
                          <div>{r.kathaNumber}</div>
                          {r.isSuspicious && (
                            <span className="inline-flex items-center gap-1 text-red-700 text-[11px] font-semibold mt-0.5">
                              <Flag size={10} /> Flagged
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-stone-800">
                          {r.shopName || shopNameMap[r.shopId] || "Shop"}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-stone-900">{r.customerName || "Customer"}</div>
                          <div className="text-[11px] text-stone-500 flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono tabular-nums">+91 {r.normalizedPhone}</span>
                            <span aria-hidden="true">·</span>
                            <span className={linkMeta.linked ? "text-emerald-700 font-semibold" : "text-stone-400"}>
                              {linkMeta.text}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 min-w-[165px]">
                          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                            <span className="font-semibold text-stone-900">
                              ₹{totalCredit.toLocaleString("en-IN")}
                            </span>
                            <span className="text-[11px] text-emerald-700 font-medium">
                              Paid ₹{totalPaid.toLocaleString("en-IN")} ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-stone-100 mt-1.5 overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                r.remainingBalance <= 0 ? "bg-emerald-600" : "bg-[#151412]"
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td
                          className="py-3.5 px-4 text-right font-bold tabular-nums text-stone-950"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          ₹{roundRupees(r.remainingBalance).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3.5 px-4 uppercase text-[11px] font-bold whitespace-nowrap">
                          <span
                            className={cn(
                              r.status === "closed"
                                ? "text-stone-600"
                                : effOverdue
                                ? "text-red-600"
                                : r.status === "settled"
                                ? "text-emerald-700"
                                : r.status === "partial"
                                ? "text-amber-700"
                                : "text-orange-600"
                            )}
                          >
                            {effOverdue ? "Overdue" : r.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectRecord(r)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye size={12} /> Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFlagReason(r.suspiciousReason || "");
                              setFlagTarget({ type: "record", doc: r });
                            }}
                            className={cn(
                              "px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center gap-1",
                              r.isSuspicious
                                ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                                : "border-red-200 text-red-700 hover:bg-red-50"
                            )}
                          >
                            <Flag size={12} /> {r.isSuspicious ? "Clear" : "Flag"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* PAYMENTS AUDIT TABLE */}
      {activeTab === "payments" && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
          {filteredPayments.length === 0 ? (
            <p className="p-10 text-center text-sm text-stone-500">No payments match your filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-stone-50 text-stone-500 border-b border-stone-100">
                  <tr>
                    <th className="py-3.5 px-4">Katha #</th>
                    <th className="py-3.5 px-4">Shop</th>
                    <th className="py-3.5 px-4">Mode</th>
                    <th className="py-3.5 px-4 text-right">Amount</th>
                    <th className="py-3.5 px-4">Receipt / Ref</th>
                    <th className="py-3.5 px-4">Verification</th>
                    <th className="py-3.5 px-4 text-right">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredPayments.map((p) => (
                    <tr key={p.paymentId} className={cn("hover:bg-stone-50/70", p.isSuspicious && "bg-red-50/40")}>
                      <td className="py-3.5 px-4 font-mono font-bold">{p.kathaNumber || p.recordId}</td>
                      <td className="py-3.5 px-4">{p.shopName || shopNameMap[p.shopId] || "Shop"}</td>
                      <td className="py-3.5 px-4 uppercase text-xs font-semibold">
                        {p.mode === "cash" ? "Physical Cash" : `${p.mode.replace("_", " ")} (Hist.)`}
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold tabular-nums">
                        ₹{roundRupees(p.amount).toLocaleString("en-IN")}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs">
                        {p.utrNumber ? `UTR: ${p.utrNumber}` : p.receiptNumber || "—"}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold uppercase">
                        <span
                          className={cn(
                            p.verificationStatus === "verified"
                              ? "text-emerald-700"
                              : p.verificationStatus === "pending_verification"
                              ? "text-amber-700"
                              : "text-red-700"
                          )}
                        >
                          {p.verificationStatus.replace("_", " ")}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        {p.screenshotPreview && (
                          <button
                            type="button"
                            onClick={() => setInspectPaymentProof(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold cursor-pointer"
                          >
                            Proof
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setFlagReason(p.suspiciousReason || "");
                            setFlagTarget({ type: "payment", doc: p });
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                        >
                          {p.isSuspicious ? "Clear" : "Flag"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* CLAIMS & ADJUSTMENTS TAB */}
      {activeTab === "claims" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
            <div className="px-5 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-2">
              <div>
                <h2
                  className="text-lg font-semibold text-stone-900"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Walk-In OTP Claim Requests ({filteredClaims.length})
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Customer OTP requests awaiting Shopkeeper or Admin link approval.
                </p>
              </div>
              <KeyRound size={18} className="text-stone-400 shrink-0" />
            </div>
            <div className="divide-y divide-stone-100 max-h-[500px] overflow-y-auto">
              {filteredClaims.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-500">No walk-in Katha claims recorded.</p>
              ) : (
                filteredClaims.map((claim) => (
                  <div key={claim.claimId} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-stone-900">{claim.kathaNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-stone-700">
                          {claim.shopName || shopNameMap[claim.shopId] || "Shop"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            "font-semibold uppercase",
                            claim.status === "approved"
                              ? "text-emerald-700"
                              : claim.status === "rejected"
                              ? "text-red-700"
                              : "text-amber-700"
                          )}
                        >
                          {claim.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-stone-700">
                        {claim.customerName || "Customer"} ·{" "}
                        <span className="font-mono">+91 {claim.verifiedPhone}</span>
                      </p>
                      <p className="text-stone-400">{formatIstTimestamp(claim.createdAt)}</p>
                    </div>
                    {claim.status === "pending_shop_approval" && (
                      <button
                        type="button"
                        onClick={() => {
                          setClaimDecisionNote("");
                          setReviewClaim(claim);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#151412] hover:bg-orange-600 text-white font-semibold cursor-pointer shrink-0"
                      >
                        Review
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
            <div className="px-5 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-2">
              <div>
                <h2
                  className="text-lg font-semibold text-stone-900"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Append-Only Adjustments ({filteredAdjustments.length})
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Item returns and billing corrections across shops.
                </p>
              </div>
              <RotateCcw size={18} className="text-stone-400 shrink-0" />
            </div>
            <div className="divide-y divide-stone-100 max-h-[500px] overflow-y-auto">
              {filteredAdjustments.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-500">No Katha adjustments logged yet.</p>
              ) : (
                filteredAdjustments.map((adj) => (
                  <div key={adj.adjustmentId} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-stone-900">{adj.kathaNumber || adj.recordId}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-stone-600">{shopNameMap[adj.shopId] || "Shop"}</span>
                      </div>
                      <p className="font-semibold text-stone-800">{adj.reason}</p>
                      <p className="text-stone-400">
                        {adj.adjustmentType.replace(/_/g, " ")} · {adj.dateIst} IST
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span
                        className={cn(
                          "font-bold text-sm",
                          adj.adjustmentType === "correction_debit" ? "text-orange-600" : "text-emerald-700"
                        )}
                      >
                        {adj.adjustmentType === "correction_debit" ? "+" : "-"}₹
                        {roundRupees(adj.amount).toLocaleString("en-IN")}
                      </span>
                      <p className="text-[11px] text-stone-500">
                        Bal: ₹{roundRupees(adj.newBalance || 0).toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* IMMUTABLE AUDIT LOGS */}
      {activeTab === "audit" && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 divide-y divide-stone-100">
          {filteredLogs.length === 0 ? (
            <p className="p-10 text-center text-sm text-stone-500">No Katha audit logs yet.</p>
          ) : (
            filteredLogs.map((l) => (
              <div key={l.logId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-stone-800">{shopNameMap[l.shopId] || l.shopId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-orange-700 font-semibold uppercase">
                      {l.action.replace(/_/g, " ")}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-stone-400 uppercase">by {l.actorRole}</span>
                  </div>
                  <p className="text-stone-800">{l.summary}</p>
                </div>
                <span className="text-stone-400 whitespace-nowrap">{formatIstTimestamp(l.createdAt)}</span>
              </div>
            ))
          )}
        </section>
      )}

      {/* INSPECT KATHA RECORD MODAL */}
      {inspectRecord && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-[26px] max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-stone-100 pb-4">
              <div>
                <p className="font-mono text-xs text-stone-500">
                  {inspectRecord.kathaNumber} · {getAdminLinkMeta(inspectRecord).text}
                </p>
                <h3 className="text-2xl font-bold text-stone-900 mt-0.5" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                  {inspectRecord.customerName} — {inspectRecord.shopName || shopNameMap[inspectRecord.shopId]}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                  +91 {inspectRecord.normalizedPhone}
                  {inspectRecord.dueDate ? ` · Due ${inspectRecord.dueDate}` : ""}
                  {inspectRecord.creditLimit
                    ? ` · Limit ₹${roundRupees(inspectRecord.creditLimit).toLocaleString("en-IN")}`
                    : ""}
                </p>
              </div>
              <button type="button" onClick={() => setInspectRecord(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-b border-stone-100 text-xs">
              <div>
                <p className="text-stone-400">Total Credit</p>
                <p className="font-bold text-stone-900 tabular-nums text-base">
                  ₹{roundRupees(inspectRecord.totalCreditAmount).toLocaleString("en-IN")}
                </p>
              </div>
              <div>
                <p className="text-stone-400">Total Paid</p>
                <p className="font-bold text-emerald-700 tabular-nums text-base">
                  ₹{roundRupees(inspectRecord.totalPaidAmount).toLocaleString("en-IN")}
                </p>
              </div>
              <div>
                <p className="text-stone-400">Adjustments</p>
                <p className="font-bold text-stone-800 tabular-nums text-base">
                  {inspectRecord.adjustmentsCount || 0}
                </p>
              </div>
              <div>
                <p className="text-stone-400">Remaining Due</p>
                <p className="font-bold text-orange-600 tabular-nums text-base">
                  ₹{roundRupees(inspectRecord.remainingBalance).toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-bold text-stone-900">Credit Purchases ({inspectRecordPurchases.length})</h4>
              {inspectRecordPurchases.length === 0 ? (
                <p className="text-xs text-stone-500">None logged.</p>
              ) : (
                inspectRecordPurchases.map((pur) => (
                  <div key={pur.purchaseId} className="p-3 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs flex justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="font-semibold text-stone-900">
                        {pur.dateIst} IST ({pur.items.length} items)
                        {pur.billReference ? ` · Ref #${pur.billReference}` : ""}
                      </p>
                      <p className="text-stone-600">
                        {pur.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`).join(", ")}
                      </p>
                    </div>
                    <span className="font-bold tabular-nums shrink-0">₹{pur.subtotalAmount}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-bold text-stone-900">Payments ({inspectRecordPayments.length})</h4>
              {inspectRecordPayments.length === 0 ? (
                <p className="text-xs text-stone-500">None logged.</p>
              ) : (
                inspectRecordPayments.map((pay) => (
                  <div key={pay.paymentId} className="p-3 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs flex justify-between gap-2">
                    <div>
                      <p className="font-semibold uppercase">
                        {pay.mode === "cash" ? "Physical Cash" : `${pay.mode} (Historical)`} · {pay.verificationStatus}
                      </p>
                      <p className="text-stone-600">
                        {pay.utrNumber ? `UTR ${pay.utrNumber} · ` : ""}
                        {pay.receiptNumber || ""} · {formatIstTimestamp(pay.createdAt)}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-700 tabular-nums">₹{pay.amount}</span>
                  </div>
                ))
              )}
            </div>

            {inspectRecordAdjustments.length > 0 && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-stone-900">
                  Adjustments &amp; Returns ({inspectRecordAdjustments.length})
                </h4>
                {inspectRecordAdjustments.map((adj) => (
                  <div key={adj.adjustmentId} className="p-3 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs flex justify-between gap-2">
                    <div>
                      <p className="font-semibold uppercase">{adj.adjustmentType.replace(/_/g, " ")}</p>
                      <p className="text-stone-600">{adj.reason}</p>
                    </div>
                    <span className="font-bold tabular-nums">₹{adj.amount}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* REVIEW WALK-IN CLAIM MODAL */}
      {reviewClaim && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Review Walk-In Claim
              </h3>
              <button type="button" onClick={() => setReviewClaim(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-3.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs space-y-1">
              <p>Shop: <strong>{reviewClaim.shopName || shopNameMap[reviewClaim.shopId] || reviewClaim.shopId}</strong></p>
              <p>Katha #: <strong className="font-mono">{reviewClaim.kathaNumber}</strong></p>
              <p>Customer: <strong>{reviewClaim.customerName || "Customer"}</strong></p>
              <p>OTP-Verified Phone: <strong className="font-mono">+91 {reviewClaim.verifiedPhone}</strong></p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Decision Note (required only when rejecting)
              </label>
              <input
                type="text"
                value={claimDecisionNote}
                onChange={(e) => setClaimDecisionNote(e.target.value)}
                placeholder="e.g. Approved after oversight check"
                className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={claimReviewBusy}
                onClick={() => handleAdminClaimReview("reject")}
                className="px-4 py-2.5 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={claimReviewBusy}
                onClick={() => handleAdminClaimReview("approve")}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {claimReviewBusy ? "Saving..." : "Approve & Link"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INSPECT SCREENSHOT MODAL */}
      {inspectPaymentProof && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-lg font-bold text-stone-900">Historical Payment Proof Audit</h3>
              <button type="button" onClick={() => setInspectPaymentProof(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-stone-600 tabular-nums">
              Amount: <strong>₹{inspectPaymentProof.amount}</strong> · UTR:{" "}
              <span className="font-mono font-bold">{inspectPaymentProof.utrNumber}</span>
            </p>
            {inspectPaymentProof.screenshotPreview && (
              <img
                src={inspectPaymentProof.screenshotPreview}
                alt="Historical payment proof"
                referrerPolicy="no-referrer"
                className="w-full max-h-80 object-contain rounded-2xl border border-stone-200"
              />
            )}
          </div>
        </div>
      )}

      {/* FLAG / CLEAR SUSPICIOUS MODAL */}
      {flagTarget && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-lg font-bold text-stone-900">
                {flagTarget.doc.isSuspicious ? "Clear Suspicious Flag" : "Flag Suspicious Activity"}
              </h3>
              <button type="button" onClick={() => setFlagTarget(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={submitSuspiciousToggle} className="space-y-4">
              {!flagTarget.doc.isSuspicious && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Investigation Reason *</label>
                  <input
                    type="text"
                    value={flagReason}
                    onChange={(e) => setFlagReason(e.target.value)}
                    placeholder="e.g. Unmatched entry or repeated cash adjustments"
                    required
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setFlagTarget(null)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={flagBusy}
                  className="px-5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {flagBusy ? "Saving..." : flagTarget.doc.isSuspicious ? "Clear Flag" : "Confirm Flag"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminKathaMetric({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ size?: number }>;
  tone: "emerald" | "orange" | "dark" | "danger" | "neutral";
}) {
  const iconCls =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "orange"
      ? "bg-orange-50 text-orange-600"
      : tone === "danger"
      ? "bg-red-50 text-red-600"
      : tone === "dark"
      ? "bg-[#151412] text-amber-300"
      : "bg-stone-100 text-stone-600";
  return (
    <div className="bg-white p-4 rounded-[22px] border border-stone-200/90 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-stone-500 leading-tight">{label}</span>
        <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center shrink-0", iconCls)}>
          <Icon size={14} />
        </div>
      </div>
      <p
        className="text-xl sm:text-2xl font-bold text-stone-950 tabular-nums leading-none truncate"
        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
      >
        {value}
      </p>
    </div>
  );
}
