import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  Wallet,
  Gift,
  ShieldCheck,
  Search,
  PlusCircle,
  MinusCircle,
  History,
  X,
  Loader2,
  AlertTriangle,
  Store,
  CheckCircle2,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { adminAdjustCustomerWallet, roundRupees } from "../../lib/referralWalletService";

function formatDateTime(ts: any): string {
  if (!ts) return "Just now";
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminReferralWalletPanel() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<"wallets" | "referrals" | "audit">("wallets");
  const [users, setUsers] = useState<any[]>([]);
  const [wallets, setWallets] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [refStatusFilter, setRefStatusFilter] = useState<"all" | "pending" | "rewarded" | "flagged">("all");

  // Manual adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<any | null>(null);
  const [adjustType, setAdjustType] = useState<"credit" | "debit">("credit");
  const [adjustAmount, setAdjustAmount] = useState<string>("100");
  const [adjustReason, setAdjustReason] = useState<string>("");
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  // Customer ledger modal state
  const [ledgerTarget, setLedgerTarget] = useState<any | null>(null);
  const [ledgerTxs, setLedgerTxs] = useState<any[]>([]);

  useEffect(() => {
    const unsubs = [
      onSnapshot(
        query(collection(db, "users"), limit(200)),
        (snap) => setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setUsers([])
      ),
      onSnapshot(
        query(collection(db, "wallets"), limit(200)),
        (snap) => setWallets(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setWallets([])
      ),
      onSnapshot(
        query(collection(db, "referrals"), limit(200)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
          setReferrals(list);
        },
        () => setReferrals([])
      ),
      onSnapshot(
        query(collection(db, "referralPrograms"), limit(100)),
        (snap) => setPrograms(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setPrograms([])
      ),
      onSnapshot(
        query(collection(db, "auditLogs"), limit(150)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
          setAuditLogs(list);
        },
        () => setAuditLogs([])
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => {
    if (!ledgerTarget) {
      setLedgerTxs([]);
      return;
    }
    return onSnapshot(
      query(
        collection(db, "walletTransactions"),
        where("customerId", "==", ledgerTarget.uid),
        limit(100)
      ),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setLedgerTxs(list);
      },
      () => setLedgerTxs([])
    );
  }, [ledgerTarget?.uid]);

  const customerWalletRows = useMemo(() => {
    const walletMap = new Map<string, any>(wallets.map((w) => [w.userId || w.id, w]));
    return users
      .filter((u) => u.role === "customer")
      .map((u) => {
        const w = walletMap.get(u.uid || u.id);
        return {
          uid: u.uid || u.id,
          name: u.name || u.email?.split("@")[0] || "Customer",
          email: u.email || "",
          phone: u.phone || "",
          referralCode: u.referralCode || "—",
          balance: roundRupees(Number(w?.balance || 0)),
          totalCredits: roundRupees(Number(w?.totalCredits || 0)),
          totalDebits: roundRupees(Number(w?.totalDebits || 0)),
          referralEarnings: roundRupees(Number(w?.referralEarnings || 0)),
        };
      })
      .sort((a, b) => b.balance - a.balance);
  }, [users, wallets]);

  const filteredWallets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customerWalletRows;
    return customerWalletRows.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.uid.toLowerCase().includes(q) ||
        c.referralCode.toLowerCase().includes(q)
    );
  }, [customerWalletRows, searchQuery]);

  const filteredReferrals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return referrals.filter((r) => {
      if (refStatusFilter === "pending" && r.status !== "pending" && r.status !== "qualified") return false;
      if (refStatusFilter === "rewarded" && r.status !== "rewarded") return false;
      if (refStatusFilter === "flagged" && !r.suspiciousFlag && r.status !== "flagged" && r.status !== "reversed") return false;
      if (!q) return true;
      return (
        String(r.referrerName || "").toLowerCase().includes(q) ||
        String(r.referredUserName || "").toLowerCase().includes(q) ||
        String(r.shopName || "").toLowerCase().includes(q) ||
        String(r.referralCode || "").toLowerCase().includes(q) ||
        String(r.qualifyingOrderId || "").toLowerCase().includes(q)
      );
    });
  }, [referrals, searchQuery, refStatusFilter]);

  const platformSummary = useMemo(() => {
    const totalWalletLiability = customerWalletRows.reduce((s, w) => roundRupees(s + w.balance), 0);
    const totalReferralSpend = referrals.reduce((s, r) => {
      if (r.status === "rewarded") {
        return roundRupees(
          s + Number(r.referrerRewardSnapshot || 0) + Number(r.newCustomerRewardSnapshot || 0)
        );
      }
      return s;
    }, 0);
    const activePrograms = programs.filter((p) => p.enabled).length;
    const rewardedCount = referrals.filter((r) => r.status === "rewarded").length;
    return { totalWalletLiability, totalReferralSpend, activePrograms, rewardedCount };
  }, [customerWalletRows, referrals, programs]);

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !adjustTarget) return;
    const amt = Number(adjustAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 50000) {
      showToast("Amount must be between ₹1 and ₹50,000.", "error");
      return;
    }
    if (adjustReason.trim().length < 4) {
      showToast("Please provide a clear reason (at least 4 characters).", "error");
      return;
    }

    setSubmittingAdjust(true);
    try {
      const res = await adminAdjustCustomerWallet({
        actorUser: user,
        targetCustomerId: adjustTarget.uid,
        type: adjustType,
        amount: amt,
        reason: adjustReason.trim(),
      });
      showToast(
        `${adjustType === "credit" ? "Added" : "Deducted"} ₹${amt} (${res.targetCustomerName}). New balance: ₹${res.nextBalance}.`,
        "success"
      );
      setAdjustTarget(null);
      setAdjustReason("");
      setAdjustAmount("100");
    } catch (err: any) {
      showToast(err?.message || "Wallet adjustment failed.", "error");
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const toggleSuspiciousFlag = async (ref: any) => {
    try {
      const nextFlag = !ref.suspiciousFlag;
      await updateDoc(doc(db, "referrals", ref.id), {
        suspiciousFlag: nextFlag,
        status: nextFlag && ref.status === "pending" ? "flagged" : ref.status === "flagged" ? "pending" : ref.status,
        suspiciousReason: nextFlag ? "Flagged by Platform Admin for manual review." : "",
        updatedAt: serverTimestamp(),
      });
      showToast(nextFlag ? "Referral flagged for review." : "Suspicious flag cleared.", "success");
    } catch {
      showToast("Could not update referral flag.", "error");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-[26px] bg-[#151412] text-white p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300 flex items-center gap-1.5">
            <ShieldCheck size={14} />
            <span>Platform Financial &amp; Referral Control</span>
          </p>
          <h1
            className="text-2xl sm:text-3xl font-bold text-white"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Customer Wallets, Referrals &amp; Audit Log
          </h1>
          <p className="text-xs sm:text-sm text-stone-300 max-w-2xl">
            Monitor all customer Smart Wallets, manually credit or adjust balances with mandatory
            audit reasons, inspect every shop&apos;s referral program, and review suspicious activity.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 shrink-0">
          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-stone-300 font-semibold">
              Total Wallet Balance
            </p>
            <p className="text-xl font-bold text-amber-300 tabular-nums mt-0.5">
              ₹{platformSummary.totalWalletLiability.toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-stone-300 font-semibold">
              Referral Payouts
            </p>
            <p className="text-xl font-bold text-emerald-300 tabular-nums mt-0.5">
              ₹{platformSummary.totalReferralSpend.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      </section>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl bg-white border border-stone-200 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab("wallets")}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors ${
              activeTab === "wallets" ? "bg-[#151412] text-white" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Wallet size={14} />
            <span>Customer Wallets ({customerWalletRows.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("referrals")}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors ${
              activeTab === "referrals" ? "bg-[#151412] text-white" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Gift size={14} />
            <span>Referrals ({referrals.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors ${
              activeTab === "audit" ? "bg-[#151412] text-white" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <FileText size={14} />
            <span>Audit Log ({auditLogs.length})</span>
          </button>
        </div>

        <div className="relative">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search customer, code, order..."
            className="w-full sm:w-64 pl-9 pr-3 py-2 rounded-xl bg-white border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#151412]"
          />
        </div>
      </div>

      {/* TAB 1: Customer Wallets & Manual Credit/Debit */}
      {activeTab === "wallets" && (
        <section className="rounded-2xl bg-white border border-stone-200/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-base text-[#151412]">Customer Smart Wallets</h2>
              <p className="text-xs text-stone-500">
                Add money or adjust any customer&apos;s wallet balance with full server validation and audit logging.
              </p>
            </div>
          </div>

          {filteredWallets.length === 0 ? (
            <div className="py-12 text-center text-sm text-stone-500">No customers found.</div>
          ) : (
            <div className="divide-y divide-stone-100">
              {filteredWallets.map((c) => (
                <div
                  key={c.uid}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#faf9f6]/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-sm text-[#151412]">{c.name}</p>
                      <span className="font-mono text-[11px] bg-stone-100 text-stone-600 px-2 py-0.5 rounded-md">
                        {c.referralCode}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 truncate mt-0.5">
                      {c.email} {c.phone ? `· ${c.phone}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4">
                    <div className="grid grid-cols-3 gap-4 text-right text-xs tabular-nums">
                      <div>
                        <p className="text-[10px] text-stone-400 uppercase font-semibold">Balance</p>
                        <p className="font-bold text-emerald-700 text-sm">
                          ₹{c.balance.toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-stone-400 uppercase font-semibold">Credits</p>
                        <p className="font-semibold text-stone-800">
                          ₹{c.totalCredits.toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-stone-400 uppercase font-semibold">Spent</p>
                        <p className="font-semibold text-stone-600">
                          ₹{c.totalDebits.toLocaleString("en-IN")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustTarget(c);
                          setAdjustType("credit");
                          setAdjustAmount("100");
                          setAdjustReason("");
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                      >
                        <PlusCircle size={14} />
                        <span>Add Money</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAdjustTarget(c);
                          setAdjustType("debit");
                          setAdjustAmount(String(Math.min(50, c.balance || 0)));
                          setAdjustReason("");
                        }}
                        disabled={c.balance <= 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold transition-colors disabled:opacity-45"
                      >
                        <MinusCircle size={14} />
                        <span>Debit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setLedgerTarget(c)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 hover:border-stone-400 bg-white text-stone-700 text-xs font-semibold transition-colors"
                      >
                        <History size={14} />
                        <span>Ledger</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: All Referrals & Shop Programs */}
      {activeTab === "referrals" && (
        <div className="space-y-5">
          {/* Participating Shop Programs */}
          <section className="rounded-2xl bg-white border border-stone-200/90 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-[#151412] flex items-center gap-2">
                <Store size={16} className="text-orange-600" />
                <span>Shop Referral Programs ({platformSummary.activePrograms} Active)</span>
              </h2>
            </div>

            {programs.length === 0 ? (
              <p className="text-xs text-stone-500 py-4">No shops have configured referral programs yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {programs.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-stone-200 p-3.5 bg-[#faf9f6] flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm text-[#151412] truncate">{p.shopName || p.shopId}</p>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          p.enabled ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"
                        }`}
                      >
                        {p.enabled ? "Active" : "Paused"}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 tabular-nums">
                      Referrer: <span className="font-bold text-[#151412]">₹{p.referrerReward}</span> · New
                      Customer: <span className="font-bold text-[#151412]">₹{p.newCustomerReward}</span>
                      {p.minOrderAmount > 0 ? ` · Min ₹${p.minOrderAmount}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* All Referrals List */}
          <section className="rounded-2xl bg-white border border-stone-200/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold text-base text-[#151412]">All Platform Referrals</h2>
              <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
                {(["all", "pending", "rewarded", "flagged"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setRefStatusFilter(tab)}
                    className={`px-2.5 py-1 rounded-lg capitalize ${
                      refStatusFilter === tab ? "bg-[#151412] text-white" : "text-stone-600"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {filteredReferrals.length === 0 ? (
              <p className="text-xs text-stone-500 py-8 text-center">No referral records match your filter.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {filteredReferrals.map((ref) => (
                  <div
                    key={ref.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#151412]">
                          {ref.referrerName || "Referrer"} → {ref.referredUserName || "New Customer"}
                        </span>
                        <span className="font-mono text-[11px] bg-stone-100 px-2 py-0.5 rounded-md">
                          {ref.referralCode}
                        </span>
                        <span className="text-xs text-stone-500">{ref.shopName || "Any Shop"}</span>
                      </div>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {ref.qualifyingOrderId
                          ? `Order #${String(ref.qualifyingOrderId).slice(-6).toUpperCase()} (${ref.orderDeliveryStatus || "pending"})`
                          : "Awaiting first order"}{" "}
                        · {formatDateTime(ref.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-xs font-bold tabular-nums text-stone-800">
                        ₹{ref.referrerRewardSnapshot || 0} / ₹{ref.newCustomerRewardSnapshot || 0}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                          ref.status === "rewarded"
                            ? "bg-emerald-100 text-emerald-800"
                            : ref.status === "flagged" || ref.status === "reversed"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {ref.status}
                      </span>
                      {ref.status !== "rewarded" && (
                        <button
                          type="button"
                          onClick={() => toggleSuspiciousFlag(ref)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                            ref.suspiciousFlag
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-red-200 bg-red-50 text-red-700"
                          }`}
                        >
                          {ref.suspiciousFlag ? "Clear Flag" : "Flag"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: Immutable Audit Log */}
      {activeTab === "audit" && (
        <section className="rounded-2xl bg-white border border-stone-200/90 p-5 space-y-3">
          <div>
            <h2 className="font-bold text-base text-[#151412]">Immutable Financial &amp; Security Audit Log</h2>
            <p className="text-xs text-stone-500">
              Every manual wallet credit/debit, referral program edit, and verified delivery payout is permanently recorded.
            </p>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-xs text-stone-500 py-8 text-center">No audit entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#151412]">{log.action}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 capitalize">
                        {log.actorRole}
                      </span>
                      <span className="text-xs text-stone-500">{log.actorEmail || log.actorId}</span>
                    </div>
                    <p className="text-xs text-stone-700 mt-0.5">{log.reason}</p>
                  </div>
                  <div className="text-right shrink-0">
                    {typeof log.amount === "number" && log.amount > 0 && (
                      <p className="text-xs font-bold text-[#151412] tabular-nums">
                        ₹{Number(log.amount).toLocaleString("en-IN")}
                      </p>
                    )}
                    <p className="text-[11px] text-stone-400">{formatDateTime(log.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Manual Wallet Credit / Debit Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 bg-[#151412]/60 backdrop-blur-xs z-[140] flex items-center justify-center p-4"
          onClick={() => !submittingAdjust && setAdjustTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[26px] border border-stone-200 max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="bg-[#151412] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                  Authorized Admin Wallet Adjustment
                </p>
                <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                  {adjustType === "credit" ? "Add Money to Wallet" : "Debit Customer Wallet"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleAdjustSubmit} className="p-6 space-y-4">
              <div className="rounded-xl bg-[#faf9f6] border border-stone-200 p-3.5 flex items-center justify-between">
                <div className="min-w-0">
                  <p className="font-bold text-sm text-[#151412] truncate">{adjustTarget.name}</p>
                  <p className="text-xs text-stone-500 truncate">{adjustTarget.email}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] uppercase text-stone-400 font-semibold">Current Balance</p>
                  <p className="font-bold text-emerald-700 tabular-nums">
                    ₹{adjustTarget.balance.toLocaleString("en-IN")}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustType("credit")}
                  className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                    adjustType === "credit"
                      ? "bg-emerald-600 border-emerald-600 text-white"
                      : "bg-white border-stone-200 text-stone-700"
                  }`}
                >
                  + Credit (Add Money)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustType("debit")}
                  className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                    adjustType === "debit"
                      ? "bg-orange-600 border-orange-600 text-white"
                      : "bg-white border-stone-200 text-stone-700"
                  }`}
                >
                  - Debit (Deduct)
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Amount (₹)</label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  step="1"
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#151412]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Mandatory Audit Reason <span className="text-red-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={4}
                  maxLength={300}
                  placeholder="e.g. Festival loyalty bonus, refund compensation for Order #..."
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#151412] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={submittingAdjust}
                className="w-full py-3 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {submittingAdjust ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                <span>
                  {submittingAdjust
                    ? "Verifying & Updating Wallet..."
                    : adjustType === "credit"
                    ? `Credit ₹${adjustAmount || 0} to Wallet`
                    : `Debit ₹${adjustAmount || 0} from Wallet`}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Customer Immutable Wallet Ledger Modal */}
      {ledgerTarget && (
        <div
          className="fixed inset-0 bg-[#151412]/60 backdrop-blur-xs z-[140] flex items-center justify-center p-4"
          onClick={() => setLedgerTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[26px] border border-stone-200 max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="bg-[#151412] text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                  Immutable Wallet Ledger
                </p>
                <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                  {ledgerTarget.name} · Bal ₹{ledgerTarget.balance.toLocaleString("en-IN")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLedgerTarget(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {ledgerTxs.length === 0 ? (
                <p className="text-sm text-stone-500 text-center py-10">
                  No wallet transactions recorded for this customer yet.
                </p>
              ) : (
                ledgerTxs.map((tx) => {
                  const isCredit = tx.type === "credit";
                  return (
                    <div
                      key={tx.id}
                      className="rounded-xl border border-stone-200 p-3.5 flex items-center justify-between gap-3 bg-[#faf9f6]"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isCredit ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"
                          }`}
                        >
                          {isCredit ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#151412]">{tx.description}</p>
                          <p className="text-[11px] text-stone-500 mt-0.5 font-mono">
                            {tx.transactionId} · {formatDateTime(tx.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className={`text-sm font-bold ${isCredit ? "text-emerald-700" : "text-[#151412]"}`}>
                          {isCredit ? "+" : "-"}₹{Number(tx.amount || 0).toLocaleString("en-IN")}
                        </p>
                        <p className="text-[11px] text-stone-500">Bal ₹{Number(tx.balanceAfter || 0)}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
