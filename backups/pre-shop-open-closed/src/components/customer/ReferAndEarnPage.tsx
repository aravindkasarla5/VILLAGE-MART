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
  Gift,
  Copy,
  Check,
  Share2,
  Users,
  Clock,
  CheckCircle2,
  Wallet,
  Sparkles,
  Store,
  Search,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Link2,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { ensureCustomerReferralCode, roundRupees } from "../../lib/referralWalletService";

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

export default function ReferAndEarnPage() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [referralCode, setReferralCode] = useState<string>(profile?.referralCode || "");
  const [loadingCode, setLoadingCode] = useState(true);
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);

  const [programs, setPrograms] = useState<any[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>("all");
  const [referralsSent, setReferralsSent] = useState<any[]>([]);
  const [myReceivedReferral, setMyReceivedReferral] = useState<any | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "rewarded" | "other">("all");

  // Ensure customer has a unique immutable referral code
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    setLoadingCode(true);
    ensureCustomerReferralCode(user, profile)
      .then((code) => {
        if (mounted) setReferralCode(code);
      })
      .catch(() => {
        if (mounted && profile?.referralCode) setReferralCode(profile.referralCode);
      })
      .finally(() => {
        if (mounted) setLoadingCode(false);
      });
    return () => {
      mounted = false;
    };
  }, [user?.uid, profile?.referralCode]);

  // Subscribe to participating shop referral programs
  useEffect(() => {
    const q = query(collection(db, "referralPrograms"), limit(80));
    return onSnapshot(
      q,
      (snap) => {
        const active = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((p: any) => p.enabled === true && (Number(p.referrerReward || 0) > 0 || Number(p.newCustomerReward || 0) > 0));
        setPrograms(active);
      },
      () => setPrograms([])
    );
  }, []);

  // Subscribe to referrals where current customer is the referrer
  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "referrals"),
      where("referrerId", "==", user.uid),
      limit(150)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a: any, b: any) => {
          const ta = a.createdAt?.toMillis?.() || 0;
          const tb = b.createdAt?.toMillis?.() || 0;
          return tb - ta;
        });
        setReferralsSent(list);
      },
      () => setReferralsSent([])
    );
  }, [user?.uid]);

  // Subscribe to current customer's own received referral (if they signed up via a friend's link)
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, "referrals", user.uid),
      (snap) => {
        setMyReceivedReferral(snap.exists() ? { id: snap.id, ...snap.data() } : null);
      },
      () => setMyReceivedReferral(null)
    );
  }, [user?.uid]);

  const activeProgram = useMemo(() => {
    if (selectedShopId !== "all") {
      return programs.find((p) => p.shopId === selectedShopId) || null;
    }
    return programs[0] || null;
  }, [programs, selectedShopId]);

  const personalReferralLink = useMemo(() => {
    if (!referralCode) return "";
    const base = typeof window !== "undefined" ? window.location.origin : "";
    const shopParam = selectedShopId !== "all" ? `&shop=${encodeURIComponent(selectedShopId)}` : "";
    return `${base}/signup?ref=${encodeURIComponent(referralCode)}${shopParam}`;
  }, [referralCode, selectedShopId]);

  const whatsappShareHref = useMemo(() => {
    if (!personalReferralLink) return "#";
    const rewardLine = activeProgram
      ? `Order from ${activeProgram.shopName} and earn ₹${activeProgram.newCustomerReward} in your VillageMart Smart Wallet after your first delivered order!`
      : `Join VillageMart for fresh local groceries and unlock wallet rewards after your first delivered order!`;
    const text = `Hi! Join VillageMart using my referral code ${referralCode}. ${rewardLine}\n\nSign up here: ${personalReferralLink}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [personalReferralLink, referralCode, activeProgram]);

  const stats = useMemo(() => {
    const total = referralsSent.length;
    const pending = referralsSent.filter((r) => r.status === "pending" || r.status === "qualified").length;
    const rewarded = referralsSent.filter((r) => r.status === "rewarded").length;
    const totalEarnings = referralsSent.reduce((sum, r) => {
      if (r.status === "rewarded") {
        return roundRupees(sum + Number(r.referrerRewardSnapshot || 0));
      }
      return sum;
    }, 0);
    return { total, pending, rewarded, totalEarnings };
  }, [referralsSent]);

  const filteredReferrals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return referralsSent.filter((r) => {
      if (statusFilter === "pending" && r.status !== "pending" && r.status !== "qualified") return false;
      if (statusFilter === "rewarded" && r.status !== "rewarded") return false;
      if (statusFilter === "other" && r.status !== "reversed" && r.status !== "flagged") return false;
      if (!q) return true;
      return (
        String(r.referredUserName || "").toLowerCase().includes(q) ||
        String(r.shopName || "").toLowerCase().includes(q) ||
        String(r.qualifyingOrderId || "").toLowerCase().includes(q) ||
        String(r.status || "").toLowerCase().includes(q)
      );
    });
  }, [referralsSent, searchQuery, statusFilter]);

  const handleCopy = async (value: string, type: "code" | "link") => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      showToast(type === "code" ? "Referral code copied!" : "Personal referral link copied!", "success");
      setTimeout(() => setCopiedType(null), 2200);
    } catch {
      showToast("Could not copy automatically. Please select and copy manually.", "error");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-20">
      {/* Premium Obsidian Hero Canopy */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(21,20,18,0.6)]">
        <div
          className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-amber-400/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 w-72 h-72 rounded-full bg-orange-600/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">
              <Gift size={15} />
              <span>Two-Sided Referral &amp; Earn</span>
            </div>

            <h1
              className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.12]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Invite Friends &amp; Earn Wallet Rewards Together
            </h1>

            <p className="text-sm sm:text-base text-stone-300 max-w-xl leading-relaxed">
              Share your personal referral link with friends and family. When they register as a new
              customer and their first qualifying order is delivered, both of your Smart Wallets are
              credited automatically.
            </p>

            {/* Active Offer Highlight */}
            {activeProgram ? (
              <div className="inline-flex flex-wrap items-center gap-3 rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-amber-300 shrink-0" />
                  <span className="text-sm font-semibold text-white">
                    You Earn{" "}
                    <span className="text-amber-300 tabular-nums">
                      ₹{activeProgram.referrerReward}
                    </span>
                  </span>
                </div>
                <span className="text-stone-500">·</span>
                <span className="text-sm font-semibold text-white">
                  Your Friend Earns{" "}
                  <span className="text-emerald-300 tabular-nums">
                    ₹{activeProgram.newCustomerReward}
                  </span>
                </span>
                {activeProgram.minOrderAmount > 0 && (
                  <>
                    <span className="text-stone-500">·</span>
                    <span className="text-xs text-stone-300">
                      Min order ₹{activeProgram.minOrderAmount}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-2xl bg-white/8 border border-white/12 px-4 py-2.5 text-xs text-stone-300">
                <Store size={14} className="text-amber-300 shrink-0" />
                <span>
                  Rewards unlock automatically at participating village shops with an active referral
                  program.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/customer/wallet"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-sm font-bold transition-colors"
              >
                <Wallet size={16} />
                <span>Open Smart Wallet</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                to="/customer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-white text-sm font-semibold transition-colors"
              >
                <span>Browse Shops</span>
              </Link>
            </div>
          </div>

          {/* Right Share Card */}
          <div className="lg:col-span-5 rounded-2xl bg-white/[0.07] border border-white/15 backdrop-blur-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-300">
                Your Personal Code
              </span>
              <span className="text-[11px] text-stone-300 flex items-center gap-1">
                <ShieldCheck size={13} className="text-emerald-400" />
                Verified &amp; Unique
              </span>
            </div>

            {/* Code Box */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0e0d0c] border border-white/15 px-4 py-3">
              <span className="font-mono text-xl sm:text-2xl font-bold tracking-[0.14em] text-white">
                {loadingCode ? "LOADING..." : referralCode || "—"}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(referralCode, "code")}
                disabled={!referralCode}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/12 hover:bg-white/20 text-white text-xs font-semibold transition-colors shrink-0"
              >
                {copiedType === "code" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copiedType === "code" ? "Copied" : "Copy"}</span>
              </button>
            </div>

            {/* Optional Participating Shop Selector */}
            {programs.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-stone-300">
                  Target a Participating Shop (Optional)
                </label>
                <select
                  value={selectedShopId}
                  onChange={(e) => setSelectedShopId(e.target.value)}
                  className="w-full rounded-xl bg-[#0e0d0c] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-300"
                >
                  <option value="all">Universal Link (Any Participating Shop)</option>
                  {programs.map((p) => (
                    <option key={p.shopId} value={p.shopId}>
                      {p.shopName} — You ₹{p.referrerReward} · Friend ₹{p.newCustomerReward}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Personal Link Display */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-stone-300 flex items-center gap-1.5">
                <Link2 size={12} className="text-amber-300" />
                Personal Referral Link
              </span>
              <div className="rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-xs text-stone-200 font-mono truncate">
                {personalReferralLink || "Generating link..."}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleCopy(personalReferralLink, "link")}
                disabled={!personalReferralLink}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-white text-[#151412] hover:bg-stone-100 text-xs sm:text-sm font-bold transition-colors"
              >
                {copiedType === "link" ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                <span>{copiedType === "link" ? "Link Copied" : "Copy Link"}</span>
              </button>

              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-colors"
              >
                <Share2 size={15} />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Own Received Welcome Referral Status (if customer joined via someone else's code) */}
      {myReceivedReferral && (
        <section className="rounded-2xl bg-gradient-to-r from-emerald-50 via-white to-amber-50/70 border border-emerald-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Gift size={20} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Your Welcome Referral Bonus
              </p>
              <p className="text-sm font-semibold text-stone-900 mt-0.5">
                Referred by <span className="font-bold">{myReceivedReferral.referrerName || "a friend"}</span>{" "}
                (Code: <span className="font-mono">{myReceivedReferral.referralCode}</span>)
              </p>
              <p className="text-xs text-stone-600 mt-1">
                {myReceivedReferral.status === "rewarded"
                  ? `₹${myReceivedReferral.newCustomerRewardSnapshot || 0} has been credited to your Smart Wallet!`
                  : myReceivedReferral.qualifyingOrderId
                  ? `Your first order #${String(myReceivedReferral.qualifyingOrderId).slice(-6).toUpperCase()} is linked. Reward credits automatically once delivered!`
                  : "Place your first order at a participating shop — your welcome wallet bonus credits automatically on delivery!"}
              </p>
            </div>
          </div>
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 self-start sm:self-center ${
              myReceivedReferral.status === "rewarded"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {myReceivedReferral.status === "rewarded" ? "Reward Credited" : "Pending Delivery"}
          </span>
        </section>
      )}

      {/* 4 KPI Stat Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-2xl bg-white border border-stone-200/90 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-500">Total Referrals</span>
            <Users size={17} className="text-stone-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-[#151412] mt-2 tabular-nums">
            {stats.total}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">Friends signed up with your code</p>
        </div>

        <div className="rounded-2xl bg-white border border-stone-200/90 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-500">Pending Delivery</span>
            <Clock size={17} className="text-amber-500" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-amber-700 mt-2 tabular-nums">
            {stats.pending}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">Awaiting first delivered order</p>
        </div>

        <div className="rounded-2xl bg-white border border-stone-200/90 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-500">Successful</span>
            <CheckCircle2 size={17} className="text-emerald-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-emerald-700 mt-2 tabular-nums">
            {stats.rewarded}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">Delivered &amp; wallet rewarded</p>
        </div>

        <div className="rounded-2xl bg-[#151412] text-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-300">Referral Earnings</span>
            <Wallet size={17} className="text-amber-300" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-amber-300 mt-2 tabular-nums">
            ₹{stats.totalEarnings.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-stone-400 mt-1">Credited straight to Smart Wallet</p>
        </div>
      </section>

      {/* Active Shop Referral Offers */}
      {programs.length > 0 && (
        <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2
                className="text-lg font-bold text-[#151412]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Participating Village Shops
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Each shop sets its own two-sided referral reward. Rewards credit once your friend&apos;s first order is delivered.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {programs.map((prog) => {
              const isSelected = selectedShopId === prog.shopId;
              return (
                <div
                  key={prog.shopId}
                  className={`rounded-2xl border p-4 transition-all ${
                    isSelected
                      ? "border-[#151412] bg-[#faf9f6] shadow-sm"
                      : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                        <Store size={17} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#151412] truncate">{prog.shopName}</p>
                        {prog.minOrderAmount > 0 ? (
                          <p className="text-[11px] text-stone-500">Min order ₹{prog.minOrderAmount}</p>
                        ) : (
                          <p className="text-[11px] text-stone-500">No minimum order</p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedShopId(isSelected ? "all" : prog.shopId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 ${
                        isSelected
                          ? "bg-[#151412] text-amber-300"
                          : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                      }`}
                    >
                      {isSelected ? "Selected" : "Share Shop"}
                    </button>
                  </div>

                  <div className="mt-3.5 pt-3 border-t border-stone-100 grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-amber-50/80 px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase text-amber-800">You Earn</p>
                      <p className="text-base font-bold text-[#151412] tabular-nums">
                        ₹{prog.referrerReward}
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-50/80 px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase text-emerald-800">Friend Earns</p>
                      <p className="text-base font-bold text-[#151412] tabular-nums">
                        ₹{prog.newCustomerReward}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* How It Works */}
      <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6">
        <h2
          className="text-lg font-bold text-[#151412] mb-4"
          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
        >
          How VillageMart Refer &amp; Earn Works
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              step: "01",
              title: "Share Your Unique Link",
              desc: "Copy your personal link or send it directly on WhatsApp to friends who are new to VillageMart.",
            },
            {
              step: "02",
              title: "Friend Registers & Orders",
              desc: "Your friend creates a new customer account with your code and places their first order at a participating shop.",
            },
            {
              step: "03",
              title: "Both Wallets Credited on Delivery",
              desc: "As soon as the shop verifies delivery of that order, rewards credit automatically to both Smart Wallets.",
            },
          ].map((item) => (
            <div key={item.step} className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4">
              <span className="inline-block text-xs font-mono font-bold text-orange-600 mb-2">
                STEP {item.step}
              </span>
              <h3 className="font-bold text-sm text-[#151412]">{item.title}</h3>
              <p className="text-xs text-stone-600 mt-1.5 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Referral History */}
      <section className="rounded-2xl bg-white border border-stone-200/90 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2
              className="text-lg font-bold text-[#151412]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Your Referral History
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Live tracking of every friend invited and their delivery reward status.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search friend or order..."
                className="pl-8 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#151412]"
              />
            </div>

            <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
              {(["all", "pending", "rewarded", "other"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg capitalize transition-colors ${
                    statusFilter === tab
                      ? "bg-[#151412] text-white"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  {tab === "other" ? "Flagged" : tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredReferrals.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-[#faf9f6] py-12 px-4 text-center">
            <Gift size={28} className="mx-auto text-stone-400 mb-2.5" />
            <p className="text-sm font-semibold text-stone-700">No referral records yet</p>
            <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
              Share your code <span className="font-mono font-bold text-stone-800">{referralCode}</span> with friends to start earning Smart Wallet rewards.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {filteredReferrals.map((ref) => {
              const isRewarded = ref.status === "rewarded";
              const isFlagged = ref.status === "flagged" || ref.status === "reversed";
              return (
                <div
                  key={ref.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isRewarded
                          ? "bg-emerald-50 text-emerald-700"
                          : isFlagged
                          ? "bg-red-50 text-red-600"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {isRewarded ? (
                        <CheckCircle2 size={18} />
                      ) : isFlagged ? (
                        <AlertTriangle size={18} />
                      ) : (
                        <Clock size={18} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-[#151412] truncate">
                        {ref.referredUserName || "Invited Friend"}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{ref.shopName || "Any Participating Shop"}</span>
                        {ref.qualifyingOrderId && (
                          <>
                            <span>·</span>
                            <span className="font-mono">
                              Order #{String(ref.qualifyingOrderId).slice(-6).toUpperCase()}
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatDate(ref.createdAt)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right">
                      <p className="text-sm font-bold text-[#151412] tabular-nums">
                        {Number(ref.referrerRewardSnapshot || 0) > 0
                          ? `₹${ref.referrerRewardSnapshot}`
                          : "Shop Rate"}
                      </p>
                      <p className="text-[11px] text-stone-500">Your Reward</p>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                        isRewarded
                          ? "bg-emerald-100 text-emerald-800"
                          : isFlagged
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {isRewarded
                        ? "Rewarded"
                        : ref.status === "reversed"
                        ? "Reversed"
                        : ref.status === "flagged"
                        ? "Under Review"
                        : ref.qualifyingOrderId
                        ? "Order Pending Delivery"
                        : "Awaiting First Order"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
