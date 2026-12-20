import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import {
  Gift,
  CheckCircle2,
  Clock,
  IndianRupee,
  Users,
  Save,
  Loader2,
  Search,
  ShieldCheck,
  AlertTriangle,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { roundRupees, saveShopReferralProgram } from "../../lib/referralWalletService";

function formatDate(ts: any): string {
  if (!ts) return "Just now";
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function ShopkeeperReferrals() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [shopName, setShopName] = useState("My Village Shop");
  const [enabled, setEnabled] = useState(false);
  const [referrerReward, setReferrerReward] = useState<string>("50");
  const [newCustomerReward, setNewCustomerReward] = useState<string>("50");
  const [minOrderAmount, setMinOrderAmount] = useState<string>("200");
  const [saving, setSaving] = useState(false);
  const [loadedConfig, setLoadedConfig] = useState(false);

  const [referrals, setReferrals] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "rewarded" | "other">("all");

  useEffect(() => {
    if (!user) return;
    const unsubShop = onSnapshot(doc(db, "shops", user.uid), (snap) => {
      if (snap.exists() && snap.data()?.name) {
        setShopName(String(snap.data().name));
      }
    });

    const unsubProg = onSnapshot(doc(db, "referralPrograms", user.uid), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setEnabled(Boolean(d.enabled));
        setReferrerReward(String(d.referrerReward ?? 50));
        setNewCustomerReward(String(d.newCustomerReward ?? 50));
        setMinOrderAmount(String(d.minOrderAmount ?? 0));
      }
      setLoadedConfig(true);
    });

    const unsubRefs = onSnapshot(
      query(collection(db, "referrals"), where("shopId", "==", user.uid), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setReferrals(list);
      },
      () => setReferrals([])
    );

    return () => {
      unsubShop();
      unsubProg();
      unsubRefs();
    };
  }, [user?.uid]);

  const stats = useMemo(() => {
    const total = referrals.length;
    const pending = referrals.filter((r) => r.status === "pending" || r.status === "qualified").length;
    const rewarded = referrals.filter((r) => r.status === "rewarded").length;
    const totalExpenses = referrals.reduce((sum, r) => {
      if (r.status === "rewarded") {
        return roundRupees(
          sum + Number(r.referrerRewardSnapshot || 0) + Number(r.newCustomerRewardSnapshot || 0)
        );
      }
      return sum;
    }, 0);
    return { total, pending, rewarded, totalExpenses };
  }, [referrals]);

  const filteredReferrals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return referrals.filter((r) => {
      if (statusFilter === "pending" && r.status !== "pending" && r.status !== "qualified") return false;
      if (statusFilter === "rewarded" && r.status !== "rewarded") return false;
      if (statusFilter === "other" && r.status !== "reversed" && r.status !== "flagged") return false;
      if (!q) return true;
      return (
        String(r.referrerName || "").toLowerCase().includes(q) ||
        String(r.referredUserName || "").toLowerCase().includes(q) ||
        String(r.referralCode || "").toLowerCase().includes(q) ||
        String(r.qualifyingOrderId || "").toLowerCase().includes(q)
      );
    });
  }, [referrals, searchQuery, statusFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const refVal = Number(referrerReward);
    const newVal = Number(newCustomerReward);
    const minVal = Number(minOrderAmount || 0);

    if (!Number.isFinite(refVal) || refVal < 0 || refVal > 5000) {
      showToast("Referrer reward must be between ₹0 and ₹5,000.", "error");
      return;
    }
    if (!Number.isFinite(newVal) || newVal < 0 || newVal > 5000) {
      showToast("New customer reward must be between ₹0 and ₹5,000.", "error");
      return;
    }
    if (!Number.isFinite(minVal) || minVal < 0 || minVal > 50000) {
      showToast("Minimum order amount must be between ₹0 and ₹50,000.", "error");
      return;
    }

    setSaving(true);
    try {
      await saveShopReferralProgram({
        actorUser: user,
        actorRole: "shopkeeper",
        shopId: user.uid,
        shopName,
        enabled,
        referrerReward: refVal,
        newCustomerReward: newVal,
        minOrderAmount: minVal,
      });
      showToast("Shop referral program saved and logged!", "success");
    } catch (err: any) {
      showToast(err?.message || "Failed to save referral settings.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Canopy */}
      <section className="rounded-[26px] bg-[#151412] text-white p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300 flex items-center gap-1.5">
            <Gift size={14} />
            <span>Shop Referral &amp; Earn Program</span>
          </p>
          <h1
            className="text-2xl sm:text-3xl font-bold text-white"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            {shopName} · Referral Controls
          </h1>
          <p className="text-xs sm:text-sm text-stone-300 max-w-xl">
            Configure your store&apos;s two-sided referral rewards. Rewards are credited automatically
            to both customers&apos; Smart Wallets only after you mark the referred customer&apos;s first
            qualifying order as delivered.
          </p>
        </div>

        <div className="shrink-0">
          <span
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold ${
              enabled
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                : "bg-white/10 text-stone-300 border border-white/15"
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${enabled ? "bg-emerald-400" : "bg-stone-400"}`} />
            {enabled ? "Program Active" : "Program Paused"}
          </span>
        </div>
      </section>

      {/* KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white border border-stone-200/90 p-4">
          <div className="flex items-center justify-between text-stone-500 text-xs font-semibold">
            <span>Total Referrals</span>
            <Users size={16} />
          </div>
          <p className="text-2xl font-bold text-[#151412] mt-2 tabular-nums">{stats.total}</p>
        </div>

        <div className="rounded-2xl bg-white border border-stone-200/90 p-4">
          <div className="flex items-center justify-between text-stone-500 text-xs font-semibold">
            <span>Pending Delivery</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <p className="text-2xl font-bold text-amber-700 mt-2 tabular-nums">{stats.pending}</p>
        </div>

        <div className="rounded-2xl bg-white border border-stone-200/90 p-4">
          <div className="flex items-center justify-between text-stone-500 text-xs font-semibold">
            <span>Successful</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-2 tabular-nums">{stats.rewarded}</p>
        </div>

        <div className="rounded-2xl bg-white border border-stone-200/90 p-4">
          <div className="flex items-center justify-between text-stone-500 text-xs font-semibold">
            <span>Referral Expenses</span>
            <IndianRupee size={16} className="text-orange-600" />
          </div>
          <p className="text-2xl font-bold text-[#151412] mt-2 tabular-nums">
            ₹{stats.totalExpenses.toLocaleString("en-IN")}
          </p>
        </div>
      </section>

      {/* Program Settings Form */}
      <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6">
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
            <div>
              <h2
                className="text-lg font-bold text-[#151412]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Reward Configuration
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Changes apply immediately to new referrals and are recorded in the security audit log.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                enabled
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              {enabled ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
              <span>{enabled ? "Referral Program Enabled" : "Enable Referral Program"}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Existing Customer (Referrer) Reward (₹)
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                step="1"
                value={referrerReward}
                onChange={(e) => setReferrerReward(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#faf9f6] text-sm font-bold text-stone-900 tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
              <p className="text-[11px] text-stone-500 mt-1">Credited to the inviting customer.</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                New Customer Reward (₹)
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                step="1"
                value={newCustomerReward}
                onChange={(e) => setNewCustomerReward(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#faf9f6] text-sm font-bold text-stone-900 tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
              <p className="text-[11px] text-stone-500 mt-1">Credited to the newly referred customer.</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                Minimum Qualifying Order (₹)
              </label>
              <input
                type="number"
                min={0}
                max={50000}
                step="1"
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#faf9f6] text-sm font-bold text-stone-900 tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
              <p className="text-[11px] text-stone-500 mt-1">Set 0 for no minimum order threshold.</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <p className="text-xs text-stone-500 flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
              <span>
                Strict delivery protection: rewards never trigger on signup or cancelled orders.
              </span>
            </p>
            <button
              type="submit"
              disabled={saving || !loadedConfig}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-sm font-bold transition-colors disabled:opacity-60"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              <span>{saving ? "Saving..." : "Save Referral Settings"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Shop Referral Records */}
      <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2
              className="text-lg font-bold text-[#151412]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Store Referral Records
            </h2>
            <p className="text-xs text-stone-500">
              Strictly scoped to orders and referrals for {shopName}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer or order..."
                className="pl-8 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
            </div>

            <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
              {(["all", "pending", "rewarded", "other"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg capitalize ${
                    statusFilter === tab ? "bg-[#151412] text-white" : "text-stone-600"
                  }`}
                >
                  {tab === "other" ? "Flagged" : tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredReferrals.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-[#faf9f6] py-10 text-center">
            <Gift size={24} className="mx-auto text-stone-400 mb-2" />
            <p className="text-sm font-semibold text-stone-700">No store referrals recorded yet</p>
            <p className="text-xs text-stone-500 mt-1">
              Enable your referral program above so customers can invite friends to your shop.
            </p>
          </div>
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
                    <span className="font-mono text-[11px] bg-stone-100 px-2 py-0.5 rounded-md text-stone-700">
                      {ref.referralCode}
                    </span>
                    {ref.suspiciousFlag && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-md">
                        <AlertTriangle size={11} />
                        Flagged
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-stone-500 mt-1">
                    {ref.qualifyingOrderId
                      ? `Order #${String(ref.qualifyingOrderId).slice(-6).toUpperCase()} (${ref.orderDeliveryStatus || "pending"})`
                      : "Awaiting first order"}{" "}
                    · {formatDate(ref.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right text-xs tabular-nums">
                    <p className="font-bold text-[#151412]">
                      Referrer ₹{ref.referrerRewardSnapshot || 0} · New ₹{ref.newCustomerRewardSnapshot || 0}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Total ₹{roundRupees(Number(ref.referrerRewardSnapshot || 0) + Number(ref.newCustomerRewardSnapshot || 0))}
                    </p>
                  </div>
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
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
