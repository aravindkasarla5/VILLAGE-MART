import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import {
  Award,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  IndianRupee,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  X,
  XCircle,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import {
  FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
  MembershipApplicationDoc,
  MembershipCardDoc,
  ShopMembershipSettingDoc,
  formatMembershipDate,
  formatMembershipStatusLabel,
  getEffectiveCardStatus,
  verifyMembershipQrApi,
} from "../../lib/membershipService";
import DigitalMembershipCard from "../membership/DigitalMembershipCard";
import MembershipApplicationModal from "../membership/MembershipApplicationModal";

export default function CustomerMembershipsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [cards, setCards] = useState<MembershipCardDoc[]>([]);
  const [applications, setApplications] = useState<MembershipApplicationDoc[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [shopSettingsMap, setShopSettingsMap] = useState<
    Record<string, ShopMembershipSettingDoc>
  >({});

  const [historyCard, setHistoryCard] = useState<MembershipCardDoc | null>(null);
  const [qrVerifyModal, setQrVerifyModal] = useState<{
    card: MembershipCardDoc;
    qrDataUrl: string;
    verifying: boolean;
    result: { valid: boolean; reason?: string } | null;
  } | null>(null);
  const [renewTarget, setRenewTarget] = useState<{
    card: MembershipCardDoc;
    settings: ShopMembershipSettingDoc;
  } | null>(null);

  useEffect(() => {
    if (!user) return;

    const u1 = onSnapshot(
      query(collection(db, "membershipCards"), where("customerId", "==", user.uid), limit(60)),
      (snap) => {
        setCards(snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipCardDoc)));
      }
    );

    const u2 = onSnapshot(
      query(
        collection(db, "membershipApplications"),
        where("customerId", "==", user.uid),
        limit(80)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MembershipApplicationDoc))
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setApplications(list);
      }
    );

    const u3 = onSnapshot(
      query(
        collection(db, "membershipDiscountSnapshots"),
        where("customerId", "==", user.uid),
        limit(120)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setSnapshots(list);
      },
      () => setSnapshots([])
    );

    const u4 = onSnapshot(query(collection(db, "shopMembershipSettings"), limit(100)), (snap) => {
      const m: Record<string, ShopMembershipSettingDoc> = {};
      snap.docs.forEach((d) => {
        m[d.id] = d.data() as ShopMembershipSettingDoc;
      });
      setShopSettingsMap(m);
    });

    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [user?.uid]);

  const stats = useMemo(() => {
    const activeCount = cards.filter((c) => getEffectiveCardStatus(c) === "active").length;
    const expiredCount = cards.filter((c) => getEffectiveCardStatus(c) !== "active").length;
    const pendingCount = applications.filter((a) =>
      [
        "submitted",
        "payment_pending",
        "payment_submitted",
        "verification_pending",
        "under_review",
        "approved",
      ].includes(a.status)
    ).length;
    const totalSaved = cards.reduce((sum, c) => sum + Number(c.totalDiscountSaved || 0), 0);
    return { activeCount, expiredCount, pendingCount, totalSaved };
  }, [cards, applications]);

  const handleOpenQrVerify = async (card: MembershipCardDoc, qrDataUrl: string) => {
    if (!user) return;
    setQrVerifyModal({ card, qrDataUrl, verifying: true, result: null });
    try {
      const payload = JSON.stringify({
        cardId: card.cardId,
        num: card.membershipNumber,
        shopId: card.shopId,
        sig: card.qrSignature || "",
      });
      const res = await verifyMembershipQrApi(user, payload);
      setQrVerifyModal((prev) =>
        prev
          ? { ...prev, verifying: false, result: { valid: res.valid, reason: res.reason } }
          : null
      );
    } catch (err: any) {
      setQrVerifyModal((prev) =>
        prev
          ? {
              ...prev,
              verifying: false,
              result: { valid: false, reason: err?.message || "Verification failed" },
            }
          : null
      );
    }
  };

  const cardSnapshots = useMemo(() => {
    if (!historyCard) return [];
    return snapshots.filter(
      (s) => s.cardId === historyCard.cardId || s.shopId === historyCard.shopId
    );
  }, [snapshots, historyCard]);

  const getShopInitials = (name?: string) => {
    const clean = String(name || "S").trim();
    if (!clean) return "S";
    const parts = clean.split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  };

  return (
    <div className="space-y-8">
      {/* Obsidian Member Vault Canopy */}
      <div className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white border border-white/10 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)] p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full opacity-25 blur-3xl"
          style={{
            background: "radial-gradient(circle, #f97316 0%, #10b981 50%, transparent 72%)",
          }}
        />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-amber-300">
              <Sparkles size={14} className="text-orange-400 shrink-0" />
              <span>Shop-Specific Rewards · Fixed {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% Member Benefit</span>
            </div>

            <h1 className="font-['Fraunces',Georgia,serif] text-2xl sm:text-[34px] font-semibold tracking-tight text-white leading-[1.15]">
              My Shop Memberships
            </h1>

            <p className="text-sm text-stone-300 leading-relaxed">
              Each paid digital membership card belongs exclusively to one VillageMart shop and automatically unlocks a fixed 2% discount on eligible orders from that shop.
            </p>
          </div>

          <Link
            to="/customer"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white text-xs sm:text-sm font-bold tracking-wide shadow-lg shadow-orange-950/40 transition whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <Store size={16} />
            <span>Browse Shops to Join</span>
          </Link>
        </div>

        {/* Highlighted Member Vault Snapshot */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Active Shop Cards
            </p>
            <p className="mt-1 font-['Fraunces',Georgia,serif] text-xl font-semibold text-white tabular-nums">
              {stats.activeCount} {stats.activeCount === 1 ? "Card" : "Cards"}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Lifetime 2% Saved
            </p>
            <p className="mt-1 font-['Fraunces',Georgia,serif] text-xl font-semibold text-emerald-400 tabular-nums">
              ₹{stats.totalSaved.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Checkout Benefit
            </p>
            <p className="mt-1 text-sm font-bold text-stone-100">
              Fixed <span className="text-emerald-400">{FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF</span> Auto-Applied
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Pending Reviews
            </p>
            <p className="mt-1 text-sm font-bold text-amber-300 tabular-nums">
              {stats.pendingCount} {stats.pendingCount === 1 ? "Request" : "Requests"}
            </p>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Active Cards
            </span>
            <span className="h-7 w-7 rounded-lg bg-stone-100 text-stone-700 inline-flex items-center justify-center shrink-0">
              <CreditCard size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-stone-900 tabular-nums">
            {stats.activeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Ready for 2% checkout discount</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Total 2% Savings
            </span>
            <span className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <IndianRupee size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-emerald-700 tabular-nums">
            ₹{stats.totalSaved.toFixed(2)}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Saved across eligible orders</p>
        </div>

        <div
          className={`rounded-2xl border p-4 sm:p-5 shadow-xs ${
            stats.pendingCount > 0
              ? "bg-amber-50/40 border-amber-200"
              : "bg-white border-stone-200"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-600 whitespace-nowrap">
              Pending Requests
            </span>
            <span className="h-7 w-7 rounded-lg bg-amber-100/80 text-amber-700 inline-flex items-center justify-center shrink-0">
              <Clock size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-amber-700 tabular-nums">
            {stats.pendingCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-500">Awaiting shop verification</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Expired / Inactive
            </span>
            <span className="h-7 w-7 rounded-lg bg-stone-100 text-stone-500 inline-flex items-center justify-center shrink-0">
              <Award size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-stone-600 tabular-nums">
            {stats.expiredCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Available for renewal</p>
        </div>
      </div>

      {/* Digital Membership Cards Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-['Fraunces',Georgia,serif] text-xl sm:text-2xl font-semibold text-stone-900 flex items-center gap-2.5">
              <span className="h-8 w-8 rounded-xl bg-orange-50 text-orange-600 inline-flex items-center justify-center shrink-0">
                <Award size={18} />
              </span>
              <span>My Digital Membership Cards</span>
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              Show your verified QR at the shop counter or shop online to apply your fixed 2% member benefit automatically.
            </p>
          </div>
          {cards.length > 0 && (
            <span className="text-xs font-bold text-stone-500 tabular-nums">
              {cards.length} {cards.length === 1 ? "Card" : "Cards"} Issued
            </span>
          )}
        </div>

        {cards.length === 0 ? (
          <div className="bg-white rounded-3xl border border-dashed border-stone-300 p-10 text-center space-y-3 shadow-xs">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center">
              <Award size={24} />
            </div>
            <p className="text-base font-bold text-stone-900">No digital membership cards yet</p>
            <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
              Open any participating shop in the Village Market to view their membership fee, validity, and apply for your 2% OFF shop-specific card.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {cards.map((card) => {
              const sSettings = shopSettingsMap[card.shopId];
              return (
                <div key={card.id}>
                  <DigitalMembershipCard
                    card={card}
                    renewalsEnabled={Boolean(sSettings?.enabled && sSettings?.renewalsEnabled)}
                    onViewHistoryClick={(c) => setHistoryCard(c)}
                    onOpenQrVerifyClick={handleOpenQrVerify}
                    onRenewClick={(c) => {
                      if (!sSettings || !sSettings.enabled || !sSettings.renewalsEnabled) {
                        showToast("Renewals are currently paused by this shop.", "info");
                        return;
                      }
                      setRenewTarget({ card: c, settings: sSettings });
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Applications Status Timeline - Upgraded Premium Highlighted Cards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-['Fraunces',Georgia,serif] text-xl sm:text-2xl font-semibold text-stone-900 flex items-center gap-2.5">
              <span className="h-8 w-8 rounded-xl bg-stone-100 text-stone-800 inline-flex items-center justify-center shrink-0">
                <Clock size={18} />
              </span>
              <span>Application &amp; Verification Status</span>
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              Track payment verification, shop owner approval, locked price snapshots, and membership validity.
            </p>
          </div>
          {applications.length > 0 && (
            <span className="text-xs font-bold text-stone-500 tabular-nums">
              {applications.length} {applications.length === 1 ? "Application" : "Applications"}
            </span>
          )}
        </div>

        {applications.length === 0 ? (
          <div className="bg-white rounded-3xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500 shadow-xs">
            No membership applications submitted yet. Visit any shop page to apply for its digital membership card.
          </div>
        ) : (
          <div className="space-y-4">
            {applications.map((app) => {
              const isRejected = app.status === "rejected";
              const isActive = app.status === "active" || app.status === "approved";
              const isPending = !isRejected && !isActive;
              const methodLabel =
                app.paymentMethod === "shop_qr"
                  ? "Shop Direct UPI QR"
                  : app.paymentMethod === "offline_cash"
                  ? "Offline Counter Cash"
                  : "Online Checkout";
              const shopAccent = app.cardColorHexSnapshot || "#065F46";

              return (
                <div
                  key={app.id}
                  className={`rounded-3xl border bg-white overflow-hidden transition ${
                    isPending
                      ? "border-amber-300/90 shadow-[0_12px_30px_-18px_rgba(180,83,9,0.25)]"
                      : isActive
                      ? "border-emerald-200 shadow-xs"
                      : "border-stone-200 shadow-xs"
                  }`}
                >
                  {/* Card Top Band: Shop Identity, Reference ID & Verification Status */}
                  <div className="px-5 py-4 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {app.shopLogoUrl ? (
                        <img
                          src={app.shopLogoUrl}
                          alt={app.shopName}
                          className="h-11 w-11 rounded-xl object-cover border border-stone-200 shrink-0 bg-stone-50"
                        />
                      ) : (
                        <div
                          className="h-11 w-11 rounded-xl flex items-center justify-center text-xs font-extrabold text-white shrink-0 shadow-xs"
                          style={{ backgroundColor: shopAccent }}
                        >
                          {getShopInitials(app.shopName)}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <h3 className="text-base font-bold text-stone-900 truncate">
                            {app.shopName}
                          </h3>
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                            {app.applicationType === "renewal" ? "Card Renewal" : "New Application"}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          Submitted {formatMembershipDate(app.createdAt)} · Shop-Isolated Membership
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                          Reference ID
                        </p>
                        <p className="font-mono text-xs font-bold text-stone-800 tabular-nums">
                          {app.applicationReference}
                        </p>
                      </div>

                      <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          isActive
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : isRejected
                            ? "bg-red-50 text-red-700 border-red-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {isActive ? (
                          <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                        ) : isRejected ? (
                          <XCircle size={13} className="text-red-600 shrink-0" />
                        ) : (
                          <Clock size={13} className="text-amber-600 shrink-0" />
                        )}
                        <span>{formatMembershipStatusLabel(app.status)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Highlighted Main Application Details Grid */}
                  <div className="px-5 py-4 bg-stone-50/75 grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Membership Fee Paid
                      </p>
                      <p className="mt-1 font-['Fraunces',Georgia,serif] text-xl font-bold text-stone-900 tabular-nums">
                        ₹{Number(app.priceSnapshot || 0).toLocaleString("en-IN")}
                      </p>
                      <p className="text-[11px] text-stone-500">Locked purchase price</p>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Validity &amp; Benefit
                      </p>
                      <p className="mt-1 text-sm font-extrabold text-stone-900 tabular-nums">
                        {app.validityDaysSnapshot} Days
                      </p>
                      <p className="text-[11px] font-bold text-emerald-700">
                        Fixed {app.discountPercentSnapshot || FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Payment Channel
                      </p>
                      <p className="mt-1 text-sm font-bold text-stone-900">{methodLabel}</p>
                      <p className="text-[11px] text-stone-500 capitalize">
                        {app.source === "offline_cash" ? "Shop counter cash" : "Verified submission"}
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Shop Exclusivity
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: shopAccent }}
                        />
                        <p className="text-sm font-bold text-stone-900 truncate">{app.shopName}</p>
                      </div>
                      <p className="text-[11px] text-stone-500">Valid for this shop only</p>
                    </div>
                  </div>

                  {/* Verification Guidance / Status Callout Footer */}
                  <div className="px-5 py-3.5 border-t border-stone-100 bg-white">
                    {isRejected ? (
                      <div className="inline-flex items-start gap-2 rounded-xl bg-red-50/80 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                        <XCircle size={14} className="mt-0.5 shrink-0" />
                        <span>
                          <strong className="font-bold">Rejection Reason:</strong>{" "}
                          {app.rejectionReason || "Application was declined by the shop owner."}
                        </span>
                      </div>
                    ) : isActive ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <p className="font-semibold text-emerald-800 flex items-center gap-1.5">
                          <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                          <span>
                            Digital card verified &amp; activated — fixed 2% OFF applies automatically at {app.shopName} checkout.
                          </span>
                        </p>
                        {app.cardId && (
                          <span className="font-mono text-[11px] font-bold text-stone-500 tabular-nums">
                            Card Issued
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <p className="font-medium text-amber-800 flex items-center gap-1.5">
                          <ShieldCheck size={14} className="text-amber-600 shrink-0" />
                          <span>
                            Your digital card, QR verification token, and 2% checkout discount activate as soon as {app.shopName} confirms your payment.
                          </span>
                        </p>
                        <span className="text-[11px] font-bold text-amber-700 whitespace-nowrap">
                          Under Shop Verification
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Usage History Modal */}
      {historyCard && (
        <div
          className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
          onClick={() => setHistoryCard(null)}
        >
          <div
            className="bg-white rounded-3xl border border-stone-200 max-w-lg w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-100">
              <h3 className="font-['Fraunces',Georgia,serif] text-lg font-bold text-stone-900 flex items-center gap-2">
                <History size={18} className="text-emerald-700" /> 2% Discount History ·{" "}
                {historyCard.shopName}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryCard(null)}
                className="p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            {cardSnapshots.length === 0 ? (
              <p className="text-sm text-stone-500 py-4 text-center">
                No discounted orders recorded with this card yet. Place an eligible order from{" "}
                <strong>{historyCard.shopName}</strong> and your fixed 2% OFF applies automatically!
              </p>
            ) : (
              <div className="divide-y divide-stone-100">
                {cardSnapshots.map((s: any) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-stone-900">
                        Order #{String(s.orderId).slice(-6).toUpperCase()}
                      </p>
                      <p className="text-stone-500 tabular-nums">
                        Eligible Subtotal: ₹{s.eligibleSubtotal} → Net: ₹{s.netShopTotal}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-700 text-sm tabular-nums">
                      -₹{Number(s.discountAmount || 0).toFixed(2)} (2%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* QR Verification Modal */}
      {qrVerifyModal && (
        <div
          className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
          onClick={() => setQrVerifyModal(null)}
        >
          <div
            className="bg-white rounded-3xl border border-stone-200 max-w-sm w-full p-6 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-['Fraunces',Georgia,serif] text-lg font-bold text-stone-900 flex items-center justify-center gap-2">
              <QrCode size={18} className="text-emerald-700" /> Membership QR Verification
            </h3>
            <img
              src={qrVerifyModal.qrDataUrl}
              alt="Membership QR"
              className="w-44 h-44 mx-auto border border-stone-200 rounded-2xl p-2 bg-white"
            />
            <p className="font-mono text-xs font-bold text-stone-800 tabular-nums">
              {qrVerifyModal.card.membershipNumber}
            </p>
            {qrVerifyModal.verifying ? (
              <p className="text-xs text-stone-500">Verifying cryptographic signature...</p>
            ) : qrVerifyModal.result?.valid ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-center justify-center gap-2 font-bold">
                <CheckCircle2 size={16} /> Verified Active for {qrVerifyModal.card.shopName}
              </div>
            ) : (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 flex items-center justify-center gap-2 font-bold">
                <ShieldCheck size={16} /> {qrVerifyModal.result?.reason || "Not valid"}
              </div>
            )}
            <button
              type="button"
              onClick={() => setQrVerifyModal(null)}
              className="w-full py-2.5 rounded-xl bg-[#151412] hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Renewal Application Modal */}
      {renewTarget && (
        <MembershipApplicationModal
          settings={renewTarget.settings}
          applicationType="renewal"
          onClose={() => setRenewTarget(null)}
        />
      )}
    </div>
  );
}
