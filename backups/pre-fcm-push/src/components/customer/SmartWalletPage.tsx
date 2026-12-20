import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  Gift,
  ShoppingBag,
  Search,
  ShieldCheck,
  Sparkles,
  Receipt,
  CheckCircle2,
  RotateCcw,
  XCircle,
  ArrowRight,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { ensureCustomerWallet, roundRupees } from "../../lib/referralWalletService";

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

function sourceLabel(source: string): string {
  switch (source) {
    case "referral_referrer":
      return "Referral Reward";
    case "referral_new_customer":
      return "Welcome Bonus";
    case "order_payment":
      return "Order Payment";
    case "order_refund":
      return "Order Refund";
    case "admin_credit":
      return "Admin Credit";
    case "admin_debit":
      return "Admin Adjustment";
    case "reward_bonus":
      return "Reward Bonus";
    case "referral_reversal":
      return "Referral Reversal";
    default:
      return "Wallet Activity";
  }
}

export default function SmartWalletPage() {
  const { user, profile } = useAuth();
  const [wallet, setWallet] = useState<any | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState<"all" | "credit" | "debit">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(15);

  useEffect(() => {
    if (!user) return;
    ensureCustomerWallet(user, profile).catch(() => {});

    const unsubWallet = onSnapshot(
      doc(db, "wallets", user.uid),
      (snap) => {
        setWallet(snap.exists() ? snap.data() : null);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubTx = onSnapshot(
      query(
        collection(db, "walletTransactions"),
        where("customerId", "==", user.uid),
        limit(200)
      ),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a: any, b: any) => {
          const ta = a.createdAt?.toMillis?.() || 0;
          const tb = b.createdAt?.toMillis?.() || 0;
          return tb - ta;
        });
        setTransactions(list);
      },
      () => setTransactions([])
    );

    return () => {
      unsubWallet();
      unsubTx();
    };
  }, [user?.uid]);

  const summary = useMemo(() => {
    const balance = roundRupees(Number(wallet?.balance || 0));
    const totalCredits = roundRupees(Number(wallet?.totalCredits || 0));
    const totalDebits = roundRupees(Number(wallet?.totalDebits || 0));
    const referralEarnings = roundRupees(Number(wallet?.referralEarnings || 0));
    const otherRewards = roundRupees(Number(wallet?.otherRewards || 0));
    return { balance, totalCredits, totalDebits, referralEarnings, otherRewards };
  }, [wallet]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (!q) return true;
      return (
        String(tx.transactionId || "").toLowerCase().includes(q) ||
        String(tx.referenceId || "").toLowerCase().includes(q) ||
        String(tx.orderId || "").toLowerCase().includes(q) ||
        String(tx.description || "").toLowerCase().includes(q) ||
        sourceLabel(String(tx.source || "")).toLowerCase().includes(q)
      );
    });
  }, [transactions, typeFilter, searchQuery]);

  const visibleTransactions = filteredTransactions.slice(0, visibleCount);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-20">
      {/* Premium Obsidian Smart Wallet Card */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(21,20,18,0.6)]">
        <div
          className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 w-72 h-72 rounded-full bg-amber-400/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">
              <Wallet size={15} />
              <span>VillageMart Smart Wallet</span>
            </div>

            <div>
              <p className="text-xs font-medium text-stone-400">Available Wallet Balance</p>
              <h1
                className="text-4xl sm:text-5xl font-bold tracking-tight text-white mt-1 tabular-nums"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {loading ? "₹—" : `₹${summary.balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </h1>
            </div>

            <p className="text-xs sm:text-sm text-stone-300 max-w-lg leading-relaxed">
              Pay for village groceries instantly at checkout using your full or partial Smart Wallet
              balance, combined seamlessly with Shop UPI QR, Online Payment, Cash on Delivery, or
              Pay Later.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/customer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-sm font-bold transition-colors"
              >
                <ShoppingBag size={16} />
                <span>Shop &amp; Use Wallet</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                to="/customer/referrals"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-white text-sm font-semibold transition-colors"
              >
                <Gift size={16} className="text-amber-300" />
                <span>Earn via Referrals</span>
              </Link>
            </div>
          </div>

          {/* Right Breakdown Grid */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4">
              <div className="flex items-center justify-between text-emerald-300">
                <span className="text-[11px] font-semibold uppercase tracking-wide">Total Credits</span>
                <ArrowDownLeft size={15} />
              </div>
              <p className="text-xl font-bold text-white mt-2 tabular-nums">
                ₹{summary.totalCredits.toLocaleString("en-IN")}
              </p>
              <p className="text-[11px] text-stone-400 mt-0.5">All rewards &amp; refunds</p>
            </div>

            <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4">
              <div className="flex items-center justify-between text-orange-300">
                <span className="text-[11px] font-semibold uppercase tracking-wide">Total Spent</span>
                <ArrowUpRight size={15} />
              </div>
              <p className="text-xl font-bold text-white mt-2 tabular-nums">
                ₹{summary.totalDebits.toLocaleString("en-IN")}
              </p>
              <p className="text-[11px] text-stone-400 mt-0.5">Used on VillageMart orders</p>
            </div>

            <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4">
              <div className="flex items-center justify-between text-amber-300">
                <span className="text-[11px] font-semibold uppercase tracking-wide">Referral Earned</span>
                <Gift size={15} />
              </div>
              <p className="text-xl font-bold text-white mt-2 tabular-nums">
                ₹{summary.referralEarnings.toLocaleString("en-IN")}
              </p>
              <p className="text-[11px] text-stone-400 mt-0.5">Two-sided referral credits</p>
            </div>

            <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4">
              <div className="flex items-center justify-between text-sky-300">
                <span className="text-[11px] font-semibold uppercase tracking-wide">Other Credits</span>
                <Sparkles size={15} />
              </div>
              <p className="text-xl font-bold text-white mt-2 tabular-nums">
                ₹{summary.otherRewards.toLocaleString("en-IN")}
              </p>
              <p className="text-[11px] text-stone-400 mt-0.5">Bonuses &amp; admin credits</p>
            </div>
          </div>
        </div>
      </section>

      {/* Financial Protection Assurance Bar */}
      <section className="rounded-2xl bg-white border border-stone-200/90 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck size={18} />
          </div>
          <div>
            <p className="text-sm font-bold text-[#151412]">Protected Immutable Wallet Ledger</p>
            <p className="text-xs text-stone-500">
              Every rupee credited or spent is verified on the server, atomically recorded, and protected against duplicate deductions.
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-stone-600 tabular-nums shrink-0">
          {transactions.length} recorded {transactions.length === 1 ? "entry" : "entries"}
        </span>
      </section>

      {/* Immutable Transaction History */}
      <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2
              className="text-lg font-bold text-[#151412]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Wallet Transaction History
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Complete record of all credits, debits, referral bonuses, order payments, and refunds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, order, or note..."
                className="pl-8 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
            </div>

            <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
              {(["all", "credit", "debit"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTypeFilter(tab)}
                  className={`px-3 py-1 rounded-lg capitalize transition-colors ${
                    typeFilter === tab
                      ? "bg-[#151412] text-white"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  {tab === "all" ? "All" : tab === "credit" ? "Credits" : "Debits"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleTransactions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-[#faf9f6] py-12 px-4 text-center">
            <Receipt size={28} className="mx-auto text-stone-400 mb-2.5" />
            <p className="text-sm font-semibold text-stone-700">No wallet transactions yet</p>
            <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
              Invite friends via Refer &amp; Earn to start building your Smart Wallet balance.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleTransactions.map((tx) => {
              const isCredit = tx.type === "credit";
              return (
                <div
                  key={tx.id}
                  className="rounded-2xl border border-stone-200/80 hover:border-stone-300 bg-[#faf9f6]/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isCredit
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-orange-100 text-orange-700"
                      }`}
                    >
                      {isCredit ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-stone-800">
                          {sourceLabel(String(tx.source || ""))}
                        </span>
                        <span className="font-mono text-[11px] text-stone-500">
                          {tx.transactionId || tx.id}
                        </span>
                        {tx.orderId && (
                          <span className="font-mono text-[11px] bg-white border border-stone-200 px-1.5 py-0.5 rounded-md text-stone-700">
                            Order #{String(tx.orderId).slice(-6).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-stone-700 mt-1 leading-snug">
                        {tx.description}
                      </p>
                      <p className="text-[11px] text-stone-400 mt-1 flex flex-wrap items-center gap-2">
                        <span>{formatDateTime(tx.createdAt)}</span>
                        {tx.referenceId && (
                          <>
                            <span>·</span>
                            <span className="font-mono">Ref: {tx.referenceId}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-stone-200/70">
                    <span
                      className={`text-base sm:text-lg font-bold tabular-nums ${
                        isCredit ? "text-emerald-700" : "text-[#151412]"
                      }`}
                    >
                      {isCredit ? "+" : "-"}₹{Number(tx.amount || 0).toLocaleString("en-IN")}
                    </span>

                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-stone-500 tabular-nums">
                        Bal: ₹{Number(tx.balanceAfter || 0).toLocaleString("en-IN")}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold capitalize ${
                          tx.status === "completed"
                            ? "text-emerald-700"
                            : tx.status === "reversed"
                            ? "text-amber-700"
                            : "text-red-600"
                        }`}
                      >
                        {tx.status === "completed" ? (
                          <CheckCircle2 size={12} />
                        ) : tx.status === "reversed" ? (
                          <RotateCcw size={12} />
                        ) : (
                          <XCircle size={12} />
                        )}
                        {tx.status || "completed"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredTransactions.length > visibleCount && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 15)}
                  className="px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-800 transition-colors"
                >
                  Load More Transactions ({filteredTransactions.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
