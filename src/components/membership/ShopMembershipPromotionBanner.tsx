import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, doc, limit, onSnapshot, query, where } from "firebase/firestore";
import { Award, CheckCircle2, Clock, ShieldCheck, Sparkles, Store, XCircle } from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import {
  FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
  MembershipApplicationDoc,
  MembershipCardDoc,
  ShopMembershipSettingDoc,
  formatMembershipDate,
  formatMembershipStatusLabel,
  getMembershipThemeByIdOrHex,
  isMembershipCardCurrentlyActive,
  makeMembershipCardDocId,
} from "../../lib/membershipService";
import MembershipApplicationModal from "./MembershipApplicationModal";

interface ShopMembershipPromotionBannerProps {
  shopId: string;
  shopDoc?: any;
}

export default function ShopMembershipPromotionBanner({
  shopId,
  shopDoc,
}: ShopMembershipPromotionBannerProps) {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [settings, setSettings] = useState<ShopMembershipSettingDoc | null>(null);
  const [activeCard, setActiveCard] = useState<MembershipCardDoc | null>(null);
  const [latestApp, setLatestApp] = useState<MembershipApplicationDoc | null>(null);
  const [showApplyModal, setShowApplyModal] = useState(false);

  useEffect(() => {
    if (!shopId) {
      setSettings(null);
      return;
    }
    return onSnapshot(
      doc(db, "shopMembershipSettings", shopId),
      (snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as ShopMembershipSettingDoc);
        } else {
          setSettings(null);
        }
      },
      () => setSettings(null)
    );
  }, [shopId]);

  useEffect(() => {
    if (!user || !shopId) {
      setActiveCard(null);
      setLatestApp(null);
      return;
    }
    const cardId = makeMembershipCardDocId(shopId, user.uid);
    const u1 = onSnapshot(
      doc(db, "membershipCards", cardId),
      (snap) => {
        setActiveCard(snap.exists() ? ({ id: snap.id, ...snap.data() } as MembershipCardDoc) : null);
      },
      () => setActiveCard(null)
    );

    const u2 = onSnapshot(
      query(
        collection(db, "membershipApplications"),
        where("customerId", "==", user.uid),
        limit(50)
      ),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MembershipApplicationDoc))
          .filter((a) => a.shopId === shopId)
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setLatestApp(rows[0] || null);
      },
      () => setLatestApp(null)
    );

    return () => {
      u1();
      u2();
    };
  }, [user?.uid, shopId]);

  // If customer already holds an active unexpired card for this shop, always show their active card status instead of offering duplicate purchase
  const hasActiveCard = isMembershipCardCurrentlyActive(activeCard);

  if (!settings || !settings.enabled) {
    // Still show active card banner if an existing card remains valid even after new applications were paused
    if (!hasActiveCard) return null;
  }

  const theme = getMembershipThemeByIdOrHex(
    activeCard?.cardColorId || settings?.cardColorId,
    activeCard?.cardColorHex || settings?.cardColorHex
  );
  const displayShopName = settings?.shopName || shopDoc?.name || activeCard?.shopName || "This Shop";
  const displayLogo = settings?.shopLogoUrl || shopDoc?.logoUrl || activeCard?.shopLogoUrl || "";

  if (hasActiveCard && activeCard) {
    return (
      <div
        className="rounded-2xl p-4 sm:p-5 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{ background: theme.gradientCss }}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center overflow-hidden shrink-0">
            {displayLogo ? (
              <img src={displayLogo} alt={displayShopName} className="w-full h-full object-cover" />
            ) : (
              <Award size={20} />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-400/25 border border-emerald-200/30 text-[11px] font-bold">
                <CheckCircle2 size={12} /> Active Member · {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF Auto-Applied
              </span>
              <span className="font-mono text-xs text-white/85">{activeCard.membershipNumber}</span>
            </div>
            <p className="text-sm font-bold truncate">
              You are a paid member of {displayShopName}
            </p>
            <p className="text-xs text-white/80">
              Valid until {formatMembershipDate(activeCard.expiresAtMs)} · Works ONLY on eligible products from {displayShopName}.
            </p>
          </div>
        </div>
        <Link
          to="/customer/memberships"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white text-zinc-900 hover:bg-amber-100 text-xs font-bold shrink-0 transition"
        >
          View Digital Card
        </Link>
      </div>
    );
  }

  if (!settings || !settings.enabled) return null;

  const isPendingOpenApp =
    latestApp &&
    ["submitted", "payment_pending", "payment_submitted", "verification_pending", "under_review", "approved"].includes(
      latestApp.status
    );

  return (
    <>
      <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
        <div
          className="h-1.5 w-full"
          style={{ background: theme.gradientCss }}
        />
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className="w-12 h-12 rounded-2xl text-white flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
              style={{ background: theme.gradientCss }}
            >
              {displayLogo ? (
                <img src={displayLogo} alt={displayShopName} className="w-full h-full object-cover" />
              ) : (
                <Store size={22} />
              )}
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                  <Sparkles size={11} /> Fixed {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF
                </span>
                <span className="text-xs font-bold text-zinc-900">
                  {displayShopName} Membership · ₹{settings.price} / {settings.validityDays} Days
                </span>
              </div>
              <h4 className="text-sm sm:text-base font-extrabold text-zinc-900">
                Become a Member of This Shop &amp; Enjoy 2% OFF on Every Eligible Order!
              </h4>
              <p className="text-xs text-zinc-500 flex items-start gap-1.5">
                <ShieldCheck size={13} className="text-zinc-400 shrink-0 mt-0.5" />
                <span>
                  This membership is valid ONLY for eligible products purchased from this particular shop. It cannot be used at other shops.
                </span>
              </p>
              {latestApp?.status === "rejected" && (
                <p className="text-xs text-red-600 flex items-center gap-1.5 pt-0.5 font-medium">
                  <XCircle size={13} /> Previous application rejected:{" "}
                  {latestApp.rejectionReason || "Please review details and reapply."}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start lg:self-center">
            {isPendingOpenApp ? (
              <Link
                to="/customer/memberships"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold hover:bg-amber-100 transition whitespace-nowrap"
              >
                <Clock size={14} />
                {formatMembershipStatusLabel(latestApp.status)} · Track
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    navigate("/login");
                    return;
                  }
                  setShowApplyModal(true);
                }}
                className="px-5 py-2.5 rounded-xl text-white text-xs font-extrabold tracking-wide shadow-sm hover:opacity-95 transition whitespace-nowrap"
                style={{ background: theme.gradientCss }}
              >
                APPLY NOW · ₹{settings.price}
              </button>
            )}
          </div>
        </div>
      </div>

      {showApplyModal && (
        <MembershipApplicationModal
          settings={settings}
          shopDoc={shopDoc}
          applicationType={activeCard ? "renewal" : "new"}
          onClose={() => setShowApplyModal(false)}
        />
      )}
    </>
  );
}
