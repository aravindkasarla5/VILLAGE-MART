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
  Award,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  IndianRupee,
  Loader2,
  Lock,
  Palette,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { roundRupees } from "../../lib/referralWalletService";
import {
  FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
  MEMBERSHIP_COLOR_THEMES,
  MembershipApplicationDoc,
  MembershipCardDoc,
  MembershipColorTheme,
  MembershipPaymentDoc,
  MembershipPaymentMethod,
  ShopMembershipSettingDoc,
  fetchPaletteAvailabilityApi,
  findCustomerForManualMembershipApi,
  formatMembershipDate,
  formatMembershipStatusLabel,
  getEffectiveCardStatus,
  getMembershipThemeByIdOrHex,
  manualAssignMembershipCashApi,
  pickDeterministicThemeForShop,
  reviewMembershipApplicationApi,
  saveShopMembershipSettingsApi,
  verifyMembershipQrApi,
} from "../../lib/membershipService";
import DigitalMembershipCard from "../membership/DigitalMembershipCard";

type ShopTab = "applications" | "members" | "manual_cash" | "settings";

export default function ShopkeeperMembershipsPanel() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<ShopTab>("applications");
  const [shopDoc, setShopDoc] = useState<any | null>(null);
  const [settingsDoc, setSettingsDoc] = useState<ShopMembershipSettingDoc | null>(null);
  const [applications, setApplications] = useState<MembershipApplicationDoc[]>([]);
  const [payments, setPayments] = useState<MembershipPaymentDoc[]>([]);
  const [cards, setCards] = useState<MembershipCardDoc[]>([]);
  const [recentShopCustomers, setRecentShopCustomers] = useState<
    Array<{ uid: string; name: string; phone?: string }>
  >([]);

  // Palette availability
  const [usedByOtherShops, setUsedByOtherShops] = useState<
    Record<string, { shopId: string; shopName: string }>
  >({});

  // Settings Form State
  const [enabled, setEnabled] = useState(false);
  const [price, setPrice] = useState("99");
  const [validityDays, setValidityDays] = useState("90");
  const [termsText, setTermsText] = useState(
    "Valid only for eligible products purchased from this shop. Fixed 2% discount auto-applies at checkout. Non-transferable."
  );
  const [renewalsEnabled, setRenewalsEnabled] = useState(true);
  const [supportedMethods, setSupportedMethods] = useState<MembershipPaymentMethod[]>([
    "shop_qr",
    "offline_cash",
  ]);
  const [cardColorId, setCardColorId] = useState<string>("emerald_forest");
  const [upiId, setUpiId] = useState("");
  const [upiQrUrl, setUpiQrUrl] = useState("");
  const [cashInstructions, setCashInstructions] = useState(
    "Visit our shop counter, pay the membership fee in cash, and collect your instant digital card."
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Filters & Modals
  const [appFilter, setAppFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [memberFilter, setMemberFilter] = useState<"active" | "expired" | "offline_cash" | "all">(
    "active"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [processingAppId, setProcessingAppId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<MembershipApplicationDoc | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [proofPreviewModal, setProofPreviewModal] = useState<MembershipPaymentDoc | null>(null);
  const [previewCardModal, setPreviewCardModal] = useState<MembershipCardDoc | null>(null);

  // Offline Cash Manual Assignment State
  const [lookupInput, setLookupInput] = useState("");
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [foundCustomer, setFoundCustomer] = useState<{
    uid: string;
    name: string;
    maskedHint: string;
    existingCardStatus: "none" | "active" | "expired" | "suspended";
    existingCardNumber?: string;
  } | null>(null);
  const [lookupAttempted, setLookupAttempted] = useState(false);
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [cashNote, setCashNote] = useState("");
  const [assigningCash, setAssigningCash] = useState(false);

  // QR Verify Test Modal
  const [qrVerifyInput, setQrVerifyInput] = useState("");
  const [qrVerifyResult, setQrVerifyResult] = useState<{
    valid: boolean;
    reason?: string;
    card?: MembershipCardDoc;
  } | null>(null);
  const [verifyingQr, setVerifyingQr] = useState(false);

  useEffect(() => {
    if (!user) return;
    const shopId = user.uid;

    const unsubShop = onSnapshot(doc(db, "shops", shopId), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setShopDoc(d);
        setUpiId((prev) => prev || String(d?.upiId || ""));
        setUpiQrUrl((prev) => prev || String(d?.upiQrUrl || ""));
      }
    });

    const unsubSettings = onSnapshot(doc(db, "shopMembershipSettings", shopId), (snap) => {
      if (snap.exists()) {
        const s = snap.data() as ShopMembershipSettingDoc;
        setSettingsDoc(s);
        setEnabled(Boolean(s.enabled));
        setPrice(String(s.price ?? 99));
        setValidityDays(String(s.validityDays ?? 90));
        setTermsText(String(s.termsText || ""));
        setRenewalsEnabled(s.renewalsEnabled !== false);
        setSupportedMethods(
          Array.isArray(s.supportedPaymentMethods) && s.supportedPaymentMethods.length > 0
            ? s.supportedPaymentMethods
            : ["shop_qr", "offline_cash"]
        );
        setCardColorId(s.cardColorId || pickDeterministicThemeForShop(shopId).id);
        setUpiId(String(s.upiId || ""));
        setUpiQrUrl(String(s.upiQrUrl || ""));
        setCashInstructions(String(s.cashInstructions || ""));
      } else {
        setCardColorId(pickDeterministicThemeForShop(shopId).id);
      }
    });

    const unsubApps = onSnapshot(
      query(collection(db, "membershipApplications"), where("shopId", "==", shopId), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipApplicationDoc));
        list.sort(
          (a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );
        setApplications(list);
      },
      () => setApplications([])
    );

    const unsubPays = onSnapshot(
      query(collection(db, "membershipPayments"), where("shopId", "==", shopId), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipPaymentDoc));
        list.sort(
          (a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );
        setPayments(list);
      },
      () => setPayments([])
    );

    const unsubCards = onSnapshot(
      query(collection(db, "membershipCards"), where("shopId", "==", shopId), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipCardDoc));
        list.sort((a, b) => (b.issuedAtMs || 0) - (a.issuedAtMs || 0));
        setCards(list);
      },
      () => setCards([])
    );

    const unsubOrders = onSnapshot(
      query(collection(db, "orders"), where("shopId", "==", shopId), limit(100)),
      (snap) => {
        const map = new Map<string, { uid: string; name: string; phone?: string }>();
        snap.docs.forEach((d) => {
          const od = d.data();
          const cId = String(od.customerId || "");
          if (cId && !map.has(cId)) {
            map.set(cId, {
              uid: cId,
              name: String(od.customerName || "Customer"),
              phone: od.customerPhone ? String(od.customerPhone) : undefined,
            });
          }
        });
        setRecentShopCustomers(Array.from(map.values()));
      },
      () => setRecentShopCustomers([])
    );

    fetchPaletteAvailabilityApi(user, shopId)
      .then((res) => {
        setUsedByOtherShops(res.usedByOtherShops || {});
        if (!settingsDoc && res.recommendedTheme) {
          setCardColorId(res.recommendedTheme.id);
        }
      })
      .catch(() => {});

    return () => {
      unsubShop();
      unsubSettings();
      unsubApps();
      unsubPays();
      unsubCards();
      unsubOrders();
    };
  }, [user?.uid]);

  const paymentsByAppId = useMemo(() => {
    const map = new Map<string, MembershipPaymentDoc>();
    for (const p of payments) {
      map.set(p.applicationId, p);
    }
    return map;
  }, [payments]);

  const stats = useMemo(() => {
    const now = Date.now();
    const activeCount = cards.filter((c) => getEffectiveCardStatus(c, now) === "active").length;
    const expiredCount = cards.filter((c) => getEffectiveCardStatus(c, now) === "expired").length;
    const pendingAppsCount = applications.filter((a) =>
      [
        "submitted",
        "payment_pending",
        "payment_submitted",
        "verification_pending",
        "under_review",
      ].includes(a.status)
    ).length;
    const offlineCashCount = payments.filter(
      (p) => p.paymentMethod === "offline_cash" && p.verificationStatus === "verified"
    ).length;
    const totalRevenue = payments.reduce((sum, p) => {
      if (p.verificationStatus === "verified") {
        return roundRupees(sum + Number(p.amount || 0));
      }
      return sum;
    }, 0);
    return { activeCount, expiredCount, pendingAppsCount, offlineCashCount, totalRevenue };
  }, [cards, applications, payments]);

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((a) => {
      const isPending = [
        "submitted",
        "payment_pending",
        "payment_submitted",
        "verification_pending",
        "under_review",
      ].includes(a.status);
      if (appFilter === "pending" && !isPending) return false;
      if (appFilter === "approved" && a.status !== "active" && a.status !== "approved") return false;
      if (appFilter === "rejected" && a.status !== "rejected") return false;
      if (!q) return true;
      return (
        String(a.customerName || "").toLowerCase().includes(q) ||
        String(a.applicationReference || "").toLowerCase().includes(q) ||
        String(a.customerEmail || "").toLowerCase().includes(q)
      );
    });
  }, [applications, appFilter, searchQuery]);

  const filteredCards = useMemo(() => {
    const now = Date.now();
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((c) => {
      const eff = getEffectiveCardStatus(c, now);
      if (memberFilter === "active" && eff !== "active") return false;
      if (memberFilter === "expired" && eff !== "expired") return false;
      if (memberFilter === "offline_cash" && c.source !== "offline_cash") return false;
      if (!q) return true;
      return (
        String(c.customerName || "").toLowerCase().includes(q) ||
        String(c.membershipNumber || "").toLowerCase().includes(q) ||
        String(c.receiptReference || "").toLowerCase().includes(q)
      );
    });
  }, [cards, memberFilter, searchQuery]);

  const toggleMethod = (m: MembershipPaymentMethod) => {
    setSupportedMethods((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
    );
  };

  const handleQrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
      showToast("Please upload a JPG, PNG, or WebP QR code image.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      if (res.length > 145000) {
        showToast("QR image is too large (max ~140 KB).", "error");
        return;
      }
      setUpiQrUrl(res);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const numericPrice = roundRupees(Number(price));
    const numericDays = Math.floor(Number(validityDays));

    if (!Number.isFinite(numericPrice) || numericPrice < 1 || numericPrice > 50000) {
      showToast("Memberships must be paid-only (₹1 to ₹50,000).", "error");
      return;
    }
    if (!Number.isFinite(numericDays) || numericDays < 1 || numericDays > 3650) {
      showToast("Validity duration must be between 1 and 3,650 days.", "error");
      return;
    }
    if (supportedMethods.length === 0) {
      showToast("Select at least one supported payment method.", "error");
      return;
    }

    setSavingSettings(true);
    try {
      await saveShopMembershipSettingsApi(user, {
        shopId: user.uid,
        shopName: String(shopDoc?.name || profile?.name || "Village Shop"),
        shopLogoUrl: String(shopDoc?.logoUrl || ""),
        enabled,
        price: numericPrice,
        validityDays: numericDays,
        termsText: termsText.trim(),
        renewalsEnabled,
        supportedPaymentMethods: supportedMethods,
        cardColorId,
        upiId: upiId.trim(),
        upiQrUrl: upiQrUrl.trim(),
        cashInstructions: cashInstructions.trim(),
      });
      showToast("Shop membership settings saved securely!", "success");
    } catch (err: any) {
      showToast(err?.message || "Failed to save membership settings.", "error");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleApproveApplication = async (app: MembershipApplicationDoc) => {
    if (!user) return;
    setProcessingAppId(app.applicationId || app.id);
    try {
      await reviewMembershipApplicationApi({
        user,
        application: app,
        decision: "approve",
      });
      showToast(`Membership activated for ${app.customerName}!`, "success");
    } catch (err: any) {
      showToast(err?.message || "Could not approve application.", "error");
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !rejectTarget) return;
    if (rejectionReason.trim().length < 4) {
      showToast("Please provide a rejection reason (at least 4 characters).", "error");
      return;
    }
    setProcessingAppId(rejectTarget.applicationId || rejectTarget.id);
    try {
      await reviewMembershipApplicationApi({
        user,
        application: rejectTarget,
        decision: "reject",
        rejectionReason: rejectionReason.trim(),
      });
      showToast("Application rejected and customer notified.", "info");
      setRejectTarget(null);
      setRejectionReason("");
    } catch (err: any) {
      showToast(err?.message || "Could not reject application.", "error");
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleFindCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !lookupInput.trim()) return;
    setSearchingCustomer(true);
    setLookupAttempted(true);
    setFoundCustomer(null);
    setCashConfirmed(false);
    try {
      const res = await findCustomerForManualMembershipApi(user, user.uid, lookupInput.trim());
      if (res.found && res.customer) {
        setFoundCustomer(res.customer);
      }
    } catch (err: any) {
      showToast(err?.message || "Lookup failed.", "error");
    } finally {
      setSearchingCustomer(false);
    }
  };

  const handleSelectRecentCustomer = async (c: { uid: string; name: string }) => {
    if (!user) return;
    setLookupInput(c.uid);
    setSearchingCustomer(true);
    setLookupAttempted(true);
    setCashConfirmed(false);
    try {
      const res = await findCustomerForManualMembershipApi(user, user.uid, c.uid);
      if (res.found && res.customer) {
        setFoundCustomer(res.customer);
      } else {
        const existing = cards.find((card) => card.customerId === c.uid);
        const effStatus = existing ? getEffectiveCardStatus(existing) : "none";
        setFoundCustomer({
          uid: c.uid,
          name: c.name,
          maskedHint: `Shop Order Customer (${c.uid.slice(0, 6)}…)`,
          existingCardStatus: effStatus,
          existingCardNumber: existing?.membershipNumber,
        });
      }
    } catch {
      const existing = cards.find((card) => card.customerId === c.uid);
      setFoundCustomer({
        uid: c.uid,
        name: c.name,
        maskedHint: `Shop Order Customer (${c.uid.slice(0, 6)}…)`,
        existingCardStatus: existing ? getEffectiveCardStatus(existing) : "none",
        existingCardNumber: existing?.membershipNumber,
      });
    } finally {
      setSearchingCustomer(false);
    }
  };

  const handleManualCashAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !foundCustomer) return;
    if (!settingsDoc) {
      showToast("Save your Membership Settings first (price, validity, card color).", "error");
      setActiveTab("settings");
      return;
    }
    if (!cashConfirmed) {
      showToast("Confirm that cash payment was received at your shop counter.", "error");
      return;
    }
    setAssigningCash(true);
    try {
      const res = await manualAssignMembershipCashApi({
        user,
        shopId: user.uid,
        targetCustomerId: foundCustomer.uid,
        targetCustomerName: foundCustomer.name,
        cashConfirmed: true,
        notes: cashNote.trim(),
      });
      showToast(
        `Membership ${res.membershipNumber} activated! Receipt: ${res.receiptReference}`,
        "success"
      );
      setFoundCustomer(null);
      setLookupInput("");
      setLookupAttempted(false);
      setCashConfirmed(false);
      setCashNote("");
      setActiveTab("members");
    } catch (err: any) {
      showToast(err?.message || "Failed to assign offline cash membership.", "error");
    } finally {
      setAssigningCash(false);
    }
  };

  const handleVerifyQrInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !qrVerifyInput.trim()) return;
    setVerifyingQr(true);
    setQrVerifyResult(null);
    try {
      const res = await verifyMembershipQrApi(user, qrVerifyInput.trim());
      setQrVerifyResult({
        valid: res.valid,
        reason: res.reason,
        card: res.card,
      });
    } catch (err: any) {
      showToast(err?.message || "QR verification failed.", "error");
    } finally {
      setVerifyingQr(false);
    }
  };

  const activePreviewTheme: MembershipColorTheme = getMembershipThemeByIdOrHex(cardColorId);
  const currentPlanPrice = settingsDoc?.price ?? Number(price || 99);
  const currentPlanDays = settingsDoc?.validityDays ?? Number(validityDays || 90);
  const currentPlanEnabled = settingsDoc ? settingsDoc.enabled : enabled;

  const getInitials = (name?: string) => {
    const clean = String(name || "M").trim();
    if (!clean) return "M";
    const parts = clean.split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Merchant Canopy Hero */}
      <div className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white border border-white/10 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)] p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #10b981 0%, #f59e0b 45%, transparent 72%)" }}
        />

        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-amber-300">
              <CreditCard size={14} className="text-emerald-400 shrink-0" />
              <span>Paid Shop Membership · Fixed {FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% Discount</span>
            </div>

            <h2 className="font-['Fraunces',Georgia,serif] text-2xl sm:text-[32px] font-semibold tracking-tight text-white leading-[1.15]">
              Shop Digital Membership Management
            </h2>

            <p className="text-sm text-stone-300 leading-relaxed">
              Manage your shop-exclusive membership pricing, isolated UPI & cash channels, card styling, online application verification, and counter issuance.
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("manual_cash")}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold tracking-wide shadow-lg shadow-emerald-950/40 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus size={16} />
              <span>ASSIGN MEMBERSHIP MANUALLY</span>
            </button>
          </div>
        </div>

        {/* Live Shop Plan Snapshot Strip */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Shop Membership Fee
            </p>
            <p className="mt-1 font-['Fraunces',Georgia,serif] text-xl font-semibold text-white tabular-nums">
              ₹{Number(currentPlanPrice || 0).toLocaleString("en-IN")}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Plan Validity & Benefit
            </p>
            <p className="mt-1 text-sm font-bold text-stone-100 tabular-nums">
              {currentPlanDays} Days ·{" "}
              <span className="text-emerald-400">{FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF</span>
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Applications Status
            </p>
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-left hover:underline cursor-pointer"
            >
              <span
                className={
                  currentPlanEnabled ? "text-emerald-400" : "text-amber-300"
                }
              >
                {currentPlanEnabled ? "Accepting Applications" : "Paused (Configure)"}
              </span>
            </button>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Card Theme
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-white/30 shrink-0"
                style={{ background: activePreviewTheme.gradientCss }}
              />
              <span className="text-sm font-semibold text-stone-100 truncate">
                {activePreviewTheme.name}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Executive KPI Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Membership Revenue
            </span>
            <span className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <IndianRupee size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-stone-900 tabular-nums">
            ₹{stats.totalRevenue.toLocaleString("en-IN")}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Verified collections</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Active Cards
            </span>
            <span className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <CheckCircle2 size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-emerald-700 tabular-nums">
            {stats.activeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Unexpired members</p>
        </div>

        <div
          className={`rounded-2xl border p-4 sm:p-5 shadow-xs ${
            stats.pendingAppsCount > 0
              ? "bg-amber-50/40 border-amber-200"
              : "bg-white border-stone-200"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-600 whitespace-nowrap">
              Pending Review
            </span>
            <span className="h-7 w-7 rounded-lg bg-amber-100/80 text-amber-700 inline-flex items-center justify-center shrink-0">
              <Clock size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-amber-700 tabular-nums">
            {stats.pendingAppsCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-500">Awaiting your approval</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Offline Cash
            </span>
            <span className="h-7 w-7 rounded-lg bg-indigo-50 text-indigo-700 inline-flex items-center justify-center shrink-0">
              <Banknote size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-indigo-700 tabular-nums">
            {stats.offlineCashCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Counter issued</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs col-span-2 md:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500 whitespace-nowrap">
              Expired Cards
            </span>
            <span className="h-7 w-7 rounded-lg bg-stone-100 text-stone-600 inline-flex items-center justify-center shrink-0">
              <Award size={14} />
            </span>
          </div>
          <p className="mt-2 font-['Fraunces',Georgia,serif] text-2xl sm:text-[26px] font-semibold text-stone-700 tabular-nums">
            {stats.expiredCount}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">Eligible for renewal</p>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="bg-white rounded-2xl border border-stone-200 p-1.5 grid grid-cols-2 lg:flex lg:flex-wrap gap-1.5 shadow-xs">
        {[
          {
            id: "applications" as ShopTab,
            label: `Applications (${stats.pendingAppsCount})`,
            icon: Clock,
          },
          {
            id: "members" as ShopTab,
            label: `Members & Cards (${cards.length})`,
            icon: Users,
          },
          {
            id: "manual_cash" as ShopTab,
            label: "Offline Cash Assign",
            icon: Banknote,
          },
          {
            id: "settings" as ShopTab,
            label: "Membership Settings",
            icon: Settings,
          },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center justify-center lg:justify-start gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? "bg-[#151412] text-white shadow-xs"
                  : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              }`}
            >
              <Icon size={15} className="shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: APPLICATIONS */}
      {activeTab === "applications" && (
        <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
            <div className="flex flex-wrap items-center gap-2">
              {(["pending", "approved", "rejected", "all"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAppFilter(f)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold capitalize transition whitespace-nowrap cursor-pointer ${
                    appFilter === f
                      ? "bg-[#151412] text-white shadow-xs"
                      : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  {f}
                </button>
              ))}
              <span className="text-xs text-stone-400 font-medium pl-1 tabular-nums">
                {filteredApplications.length}{" "}
                {filteredApplications.length === 1 ? "request" : "requests"}
              </span>
            </div>

            <div className="relative w-full sm:w-72">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer, email, or ref..."
                className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-stone-200 bg-stone-50/70 text-xs text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="text-center py-14 px-4 rounded-2xl border border-dashed border-stone-200 bg-stone-50/60">
              <div className="mx-auto h-11 w-11 rounded-2xl bg-white border border-stone-200 flex items-center justify-center text-stone-400 mb-3 shadow-xs">
                <CreditCard size={20} />
              </div>
              <p className="text-sm font-bold text-stone-800">
                No membership applications in this view
              </p>
              <p className="text-xs text-stone-500 mt-1">
                New online requests and renewals from your shop customers will appear here for verification.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredApplications.map((app) => {
                const pay = paymentsByAppId.get(app.applicationId || app.id);
                const isReviewable = [
                  "submitted",
                  "payment_pending",
                  "payment_submitted",
                  "verification_pending",
                  "under_review",
                ].includes(app.status);
                const busy = processingAppId === (app.applicationId || app.id);
                const isApprovedOrActive = app.status === "active" || app.status === "approved";
                const isRejected = app.status === "rejected";
                const methodLabel =
                  app.paymentMethod === "shop_qr"
                    ? "Shop Direct UPI QR"
                    : app.paymentMethod === "offline_cash"
                    ? "Offline Counter Cash"
                    : "Online Checkout";
                const avatarAccent = app.cardColorHexSnapshot || "#065F46";
                const proofCode = pay?.utrNumber || pay?.gatewayTransactionId || pay?.receiptReference || "";
                const proofKind = pay?.utrNumber
                  ? "UTR"
                  : pay?.gatewayTransactionId
                  ? "REF"
                  : pay?.receiptReference
                  ? "RCPT"
                  : "";
                const proofAccentBorder = pay?.utrNumber
                  ? "border-l-emerald-500"
                  : pay?.gatewayTransactionId
                  ? "border-l-indigo-500"
                  : "border-l-stone-300";
                const paymentVerified =
                  String(pay?.verificationStatus || "").toLowerCase() === "verified";
                const escapedProofCode = proofCode
                  ? String(proofCode).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
                  : "";
                const cleanedInstrument =
                  pay?.instrumentLabel && escapedProofCode
                    ? String(pay.instrumentLabel)
                        .replace(new RegExp(`[·\\-\\s]*${proofKind}\\s*${escapedProofCode}`, "i"), "")
                        .replace(new RegExp(`[·\\-\\s]*${escapedProofCode}`, "i"), "")
                        .trim()
                    : pay?.instrumentLabel || "";

                return (
                  <div
                    key={app.id}
                    className={`rounded-[26px] border-[1.5px] overflow-hidden bg-white transition-all duration-200 ${
                      isReviewable
                        ? "border-amber-400/90 ring-1 ring-amber-200/70 shadow-[0_14px_34px_-16px_rgba(180,83,9,0.28)]"
                        : isApprovedOrActive
                        ? "border-emerald-300/85 ring-1 ring-emerald-100 shadow-[0_12px_30px_-16px_rgba(5,150,105,0.18)]"
                        : isRejected
                        ? "border-rose-300/85 ring-1 ring-rose-100 shadow-[0_10px_24px_-16px_rgba(190,18,60,0.16)]"
                        : "border-stone-300/85 shadow-[0_10px_28px_-16px_rgba(21,20,18,0.18)] hover:border-stone-400"
                    }`}
                  >
                    {/* Obsidian Identity & Status Header Canopy */}
                    <div className="relative bg-[#151412] text-white px-5 py-4 overflow-hidden">
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full blur-3xl ${
                          isApprovedOrActive
                            ? "bg-emerald-500/20"
                            : isRejected
                            ? "bg-rose-500/20"
                            : "bg-amber-400/20"
                        }`}
                      />

                      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className="h-12 w-12 rounded-2xl flex items-center justify-center text-sm font-extrabold text-white shrink-0 shadow-lg ring-2 ring-white/20"
                            style={{ backgroundColor: avatarAccent }}
                          >
                            {getInitials(app.customerName)}
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <h4 className="font-['Fraunces',Georgia,serif] text-lg font-bold text-white capitalize truncate leading-tight">
                                {app.customerName}
                              </h4>
                              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300/95 shrink-0">
                                {app.applicationType === "renewal" ? "Renewal" : "New Member"}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-300 truncate mt-0.5">
                              {app.customerEmail || "VillageMart Customer"}
                            </p>
                            <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                              Submitted {formatMembershipDate(app.createdAt)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 pt-2.5 sm:pt-0 border-t border-white/10 sm:border-t-0 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${
                              isApprovedOrActive
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/35"
                                : isRejected
                                ? "bg-rose-500/15 text-rose-300 border-rose-400/35"
                                : "bg-amber-400/15 text-amber-300 border-amber-300/35"
                            }`}
                          >
                            {isApprovedOrActive ? (
                              <CheckCircle2 size={12} className="shrink-0" />
                            ) : isRejected ? (
                              <XCircle size={12} className="shrink-0" />
                            ) : (
                              <Clock size={12} className="shrink-0" />
                            )}
                            <span>{formatMembershipStatusLabel(app.status)}</span>
                          </span>

                          <div className="text-right">
                            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-500 leading-none">
                              Reference ID
                            </p>
                            <p className="font-mono text-xs font-bold text-amber-200 tracking-wide mt-0.5 tabular-nums">
                              {app.applicationReference}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Highlighted 3-Column Financial & Plan Strip */}
                    <div className="grid grid-cols-3 divide-x divide-stone-200/80 bg-[#faf9f6] border-b border-stone-200/80">
                      <div className="px-3.5 sm:px-5 py-3.5 min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                          Fee Paid
                        </p>
                        <p className="mt-1 font-['Fraunces',Georgia,serif] text-xl sm:text-2xl font-bold text-stone-950 tabular-nums leading-none">
                          ₹{Number(app.priceSnapshot || 0).toLocaleString("en-IN")}
                        </p>
                        <p className="text-[10px] text-stone-500 mt-1 truncate">
                          Locked price
                        </p>
                      </div>

                      <div className="px-3.5 sm:px-5 py-3.5 min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                          Validity
                        </p>
                        <p className="mt-1 text-sm sm:text-base font-extrabold text-stone-950 tabular-nums leading-tight">
                          {app.validityDaysSnapshot} Days
                        </p>
                        <p className="text-[11px] font-bold text-emerald-700 mt-0.5 truncate">
                          Fixed {app.discountPercentSnapshot || FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF
                        </p>
                      </div>

                      <div className="px-3.5 sm:px-5 py-3.5 min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                          Payment
                        </p>
                        <p className="mt-1 text-xs sm:text-sm font-bold text-stone-950 leading-snug line-clamp-2">
                          {methodLabel}
                        </p>
                        <p
                          className={`text-[10px] font-bold mt-0.5 inline-flex items-center gap-1 capitalize ${
                            paymentVerified
                              ? "text-emerald-700"
                              : pay?.verificationStatus
                              ? "text-amber-700"
                              : "text-stone-500"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              paymentVerified
                                ? "bg-emerald-500"
                                : pay?.verificationStatus
                                ? "bg-amber-500"
                                : "bg-stone-400"
                            }`}
                          />
                          <span>{pay?.verificationStatus || "Pending"}</span>
                        </p>
                      </div>
                    </div>

                    {/* Transaction Proof / UTR Spotlight */}
                    <div className="px-5 py-3.5 bg-white">
                      <div className={`border-l-2 pl-3.5 space-y-1 ${proofAccentBorder}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500">
                            Transaction Proof {proofKind ? `/ ${proofKind}` : ""}
                          </p>
                          {paymentVerified && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                              <ShieldCheck size={12} /> Verified
                            </span>
                          )}
                        </div>

                        {proofCode ? (
                          <>
                            <p className="font-mono text-xs sm:text-sm font-bold text-stone-950 break-all tracking-wide tabular-nums leading-snug">
                              {proofCode}
                            </p>
                            {cleanedInstrument && (
                              <p className="text-[11px] text-stone-500">{cleanedInstrument}</p>
                            )}
                          </>
                        ) : (
                          <p className="text-xs font-medium text-stone-400">
                            No UTR reference attached
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Footer: Integrated Receipt Card / Rejection Reason / Approval Actions */}
                    {(pay?.screenshotPreview || isReviewable || app.rejectionReason || app.termsAccepted) && (
                      <div className="px-5 py-3.5 bg-[#faf9f6]/80 border-t border-stone-200/80 space-y-3">
                        {app.rejectionReason ? (
                          <div className="flex items-start gap-2.5 border-l-2 border-rose-500 pl-3 py-0.5 text-xs text-rose-700">
                            <XCircle size={14} className="mt-0.5 shrink-0" />
                            <span>
                              <strong className="font-bold">Rejection Reason:</strong>{" "}
                              {app.rejectionReason}
                            </span>
                          </div>
                        ) : pay?.screenshotPreview ? (
                          <div className="flex items-center justify-between gap-3 rounded-2xl bg-white border border-stone-200/90 hover:border-orange-300 p-2.5 transition-colors shadow-[0_6px_16px_-12px_rgba(21,20,18,0.18)]">
                            <button
                              type="button"
                              onClick={() => setProofPreviewModal(pay)}
                              className="group flex items-center gap-3 min-w-0 text-left cursor-pointer flex-1"
                            >
                              <img
                                src={pay.screenshotPreview}
                                alt="Payment proof thumbnail"
                                className="h-11 w-11 rounded-xl object-cover border border-stone-200 group-hover:border-orange-400 transition shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs sm:text-[13px] font-bold text-stone-900 group-hover:text-orange-700 transition truncate">
                                  Payment Screenshot Attached
                                </p>
                                <p className="text-[11px] text-stone-500 truncate">
                                  Inspect receipt image before approval
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setProofPreviewModal(pay)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Eye size={13} />
                              <span>View Proof</span>
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs text-stone-600 flex items-center gap-1.5">
                            <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                            <span>
                              {app.termsAccepted
                                ? "Customer accepted shop-specific membership terms."
                                : "Shop-isolated membership request."}
                            </span>
                          </p>
                        )}

                        {isReviewable && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproveApplication(app)}
                              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm disabled:opacity-60 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              {busy ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={14} />
                              )}
                              <span>Approve & Activate</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setRejectTarget(app);
                                setRejectionReason("");
                              }}
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 hover:border-rose-300 text-rose-700 text-xs font-bold disabled:opacity-60 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              <XCircle size={14} />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MEMBERS & CARDS */}
      {activeTab === "members" && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-xs">
            {/* Registry Header + Cumulative Savings Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
              <div>
                <h3 className="font-['Fraunces',Georgia,serif] text-xl font-semibold text-stone-900">
                  Issued Digital Membership Cards
                </h3>
                <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                  {cards.length} total {cards.length === 1 ? "card" : "cards"} issued ·{" "}
                  <span className="font-semibold text-emerald-700">
                    ₹
                    {cards
                      .reduce((sum, item) => sum + Number(item.totalDiscountSaved || 0), 0)
                      .toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{" "}
                    total 2% savings claimed
                  </span>
                </p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search
                  size={14}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search member or card #..."
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50/70 text-xs text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Filter Segments */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: "active", label: "Active", count: stats.activeCount },
                    { id: "expired", label: "Expired", count: stats.expiredCount },
                    {
                      id: "offline_cash",
                      label: "Offline Cash",
                      count: cards.filter((c) => c.source === "offline_cash").length,
                    },
                    { id: "all", label: "All Cards", count: cards.length },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMemberFilter(f.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                      memberFilter === f.id
                        ? "bg-[#151412] text-white shadow-xs"
                        : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                    }`}
                  >
                    <span>{f.label}</span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        memberFilter === f.id ? "text-stone-300" : "text-stone-400"
                      }`}
                    >
                      {f.count}
                    </span>
                  </button>
                ))}
              </div>

              <span className="text-xs font-medium text-stone-400 tabular-nums">
                Showing {filteredCards.length} of {cards.length}
              </span>
            </div>

            {filteredCards.length === 0 ? (
              <div className="text-center py-14 px-4 rounded-2xl border border-dashed border-stone-200 bg-stone-50/60">
                <div className="mx-auto h-11 w-11 rounded-2xl bg-white border border-stone-200 flex items-center justify-center text-stone-400 mb-3 shadow-xs">
                  <Users size={20} />
                </div>
                <p className="text-sm font-bold text-stone-800">
                  No membership cards match this view
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Approved online requests and manual cash assignments will appear here cleanly.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile & Tablet Card Ledger (100% visible, zero horizontal clipping) */}
                <div className="lg:hidden space-y-3.5">
                  {filteredCards.map((c) => {
                    const eff = getEffectiveCardStatus(c);
                    const isActive = eff === "active";
                    const sourceLabel =
                      c.source === "offline_cash"
                        ? "Offline Cash"
                        : c.source === "renewal"
                        ? "Card Renewal"
                        : "Online Application";
                    const cardAccent = c.cardColorHex || "#065F46";

                    return (
                      <div
                        key={c.id}
                        className="rounded-2xl border border-stone-200 bg-white overflow-hidden shadow-xs"
                      >
                        <div className="px-4 py-3.5 border-b border-stone-100 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="h-10 w-10 rounded-xl flex items-center justify-center text-xs font-extrabold text-white shrink-0 shadow-xs"
                              style={{ backgroundColor: cardAccent }}
                            >
                              {getInitials(c.customerName)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-stone-900 truncate">
                                {c.customerName}
                              </p>
                              <p className="text-[11px] text-stone-500 truncate">
                                Issued {formatMembershipDate(c.issuedAtMs)}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize border shrink-0 ${
                              isActive
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-red-50 text-red-700 border-red-200"
                            }`}
                          >
                            {isActive ? (
                              <CheckCircle2 size={12} className="text-emerald-600" />
                            ) : (
                              <XCircle size={12} className="text-red-600" />
                            )}
                            {eff}
                          </span>
                        </div>

                        <div className="p-4 bg-stone-50/70 space-y-3.5">
                          <div className="rounded-xl bg-white border border-stone-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                                Digital Card Number
                              </p>
                              <p className="font-mono text-xs sm:text-sm font-bold text-stone-900 tabular-nums whitespace-nowrap overflow-x-auto">
                                {c.membershipNumber}
                              </p>
                            </div>
                            <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg shrink-0 whitespace-nowrap">
                              {c.discountPercent || FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% OFF
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                Fee Snapshot
                              </p>
                              <p className="mt-0.5 font-['Fraunces',Georgia,serif] text-lg font-bold text-stone-900 tabular-nums">
                                ₹{c.pricePaidSnapshot}
                              </p>
                            </div>

                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                Source
                              </p>
                              <p className="mt-1 font-bold text-stone-800">{sourceLabel}</p>
                            </div>

                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                Valid Until
                              </p>
                              <p className="mt-0.5 font-semibold text-stone-800 tabular-nums">
                                {formatMembershipDate(c.expiresAtMs)}
                              </p>
                            </div>

                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                2% Discount Usage
                              </p>
                              <p className="mt-0.5 font-semibold text-stone-900 tabular-nums">
                                {c.usageCount || 0} orders{" "}
                                <span className="text-emerald-700">
                                  (₹{Number(c.totalDiscountSaved || 0).toFixed(2)})
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="px-4 py-3 border-t border-stone-100 bg-white">
                          <button
                            type="button"
                            onClick={() => setPreviewCardModal(c)}
                            className="w-full py-2.5 rounded-xl bg-[#151412] hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            <Eye size={14} /> View Digital Card & QR
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop High-Clarity Registry Table */}
                <div className="hidden lg:block rounded-2xl border border-stone-200 overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-stone-50/90 border-b border-stone-200 text-[11px] font-bold text-stone-500 uppercase tracking-[0.08em]">
                        <th className="py-3.5 px-4 whitespace-nowrap">Member</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Card Number</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Fee Snapshot</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Source</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Expires</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">2% Usage & Savings</th>
                        <th className="py-3.5 px-4 text-right whitespace-nowrap">Card</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 bg-white">
                      {filteredCards.map((c) => {
                        const eff = getEffectiveCardStatus(c);
                        const isActive = eff === "active";
                        const sourceLabel =
                          c.source === "offline_cash"
                            ? "Offline Cash"
                            : c.source === "renewal"
                            ? "Renewal"
                            : "Online Application";
                        const cardAccent = c.cardColorHex || "#065F46";

                        return (
                          <tr key={c.id} className="hover:bg-stone-50/80 transition">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[11px] font-extrabold text-white shrink-0"
                                  style={{ backgroundColor: cardAccent }}
                                >
                                  {getInitials(c.customerName)}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-bold text-stone-900 whitespace-nowrap">
                                    {c.customerName}
                                  </p>
                                  {c.customerEmail && (
                                    <p className="text-[11px] text-stone-400 truncate max-w-[160px]">
                                      {c.customerEmail}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100/90 border border-stone-200 font-mono text-[11px] font-bold text-stone-800 tabular-nums">
                                {c.membershipNumber}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize border ${
                                  isActive
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                    : "bg-red-50 text-red-700 border-red-200"
                                }`}
                              >
                                {isActive ? (
                                  <CheckCircle2 size={12} className="text-emerald-600" />
                                ) : (
                                  <XCircle size={12} className="text-red-600" />
                                )}
                                {eff}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className="font-['Fraunces',Georgia,serif] text-base font-bold text-stone-900 tabular-nums">
                                ₹{c.pricePaidSnapshot}
                              </span>
                              <span className="block text-[10px] text-stone-400 tabular-nums">
                                {c.validityDaysSnapshot} days
                              </span>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-stone-700">
                              {sourceLabel}
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap text-stone-700 font-medium tabular-nums">
                              {formatMembershipDate(c.expiresAtMs)}
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap tabular-nums">
                              <span className="font-bold text-stone-900">{c.usageCount || 0}</span>{" "}
                              <span className="text-stone-500">orders</span>
                              <span className="block text-[11px] font-bold text-emerald-700">
                                ₹{Number(c.totalDiscountSaved || 0).toFixed(2)} saved
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setPreviewCardModal(c)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151412] hover:bg-stone-800 text-white font-bold text-[11px] transition whitespace-nowrap cursor-pointer"
                              >
                                <Eye size={13} /> View Card
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* QR Counter Verifier */}
          <div className="bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
            <div className="bg-[#151412] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode size={16} className="text-emerald-400 shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold tracking-wide">
                  Verify Customer Membership QR Code
                </h3>
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Cryptographic Signature Check
              </span>
            </div>

            <div className="p-5 sm:p-6 space-y-3">
              <form onSubmit={handleVerifyQrInput} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={qrVerifyInput}
                  onChange={(e) => setQrVerifyInput(e.target.value)}
                  placeholder="Paste scanned QR JSON payload or signed token..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50/70 text-xs font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="submit"
                  disabled={verifyingQr || !qrVerifyInput.trim()}
                  className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck size={14} />
                  {verifyingQr ? "Checking..." : "Verify Signature"}
                </button>
              </form>

              {qrVerifyResult && (
                <div
                  className={`p-4 rounded-2xl text-xs font-semibold border ${
                    qrVerifyResult.valid
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-red-50 border-red-200 text-red-700"
                  }`}
                >
                  {qrVerifyResult.valid && qrVerifyResult.card ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-emerald-800 flex items-center gap-1.5">
                          <CheckCircle2 size={14} /> VERIFIED ACTIVE MEMBERSHIP CARD
                        </p>
                        <p className="mt-1 text-stone-800">
                          <strong>{qrVerifyResult.card.customerName}</strong> ·{" "}
                          <span className="font-mono">{qrVerifyResult.card.membershipNumber}</span>
                        </p>
                      </div>
                      <div className="text-left sm:text-right tabular-nums">
                        <p className="text-emerald-800 font-bold">
                          Fixed {qrVerifyResult.card.discountPercent || 2}% Discount Eligible
                        </p>
                        <p className="text-[11px] text-stone-600">
                          Valid until {formatMembershipDate(qrVerifyResult.card.expiresAtMs)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    `INVALID / NOT ACTIVE: ${qrVerifyResult.reason || "Could not verify QR."}`
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OFFLINE CASH MANUAL ASSIGNMENT */}
      {activeTab === "manual_cash" && (
        <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 space-y-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-4">
            <div>
              <h3 className="text-lg font-extrabold text-stone-900 flex items-center gap-2">
                <Banknote size={18} className="text-emerald-700" /> Offline Cash Membership Assignment
              </h3>
              <p className="text-xs text-stone-600 mt-0.5">
                Issue an immediate digital membership card after collecting cash in person at your shop.
              </p>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 tabular-nums whitespace-nowrap">
              Current Shop Fee: ₹{settingsDoc?.price || price} · {settingsDoc?.validityDays || validityDays} Days · Fixed 2% OFF
            </div>
          </div>

          {!settingsDoc && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-3">
              <span>Please configure and save your Shop Membership Settings before issuing cards.</span>
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-bold shrink-0 cursor-pointer"
              >
                Go to Settings
              </button>
            </div>
          )}

          {/* Customer Search */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <form onSubmit={handleFindCustomer} className="space-y-2">
                <label className="text-xs font-bold text-stone-700 uppercase tracking-wider">
                  1. Find Registered VillageMart Customer
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="Customer Email, 10-digit Phone, Referral Code, or User ID"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={searchingCustomer || !lookupInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-stone-800 text-white text-xs font-bold disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {searchingCustomer ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                    Lookup
                  </button>
                </div>
              </form>

              {recentShopCustomers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                    Or Quick-Select Recent Customers of Your Shop
                  </p>
                  <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                    {recentShopCustomers.slice(0, 12).map((c) => (
                      <button
                        key={c.uid}
                        type="button"
                        onClick={() => handleSelectRecentCustomer(c)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-semibold text-stone-800 transition cursor-pointer"
                      >
                        <UserCheck size={12} className="text-emerald-700" />
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {lookupAttempted && !searchingCustomer && !foundCustomer && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  No matching customer profile found. Ask the customer to log into VillageMart once or provide their exact registered Email / Referral Code / User ID.
                </div>
              )}
            </div>

            {/* Confirmation & Activation */}
            <div>
              {foundCustomer ? (
                <form
                  onSubmit={handleManualCashAssign}
                  className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                        Selected Customer
                      </p>
                      <h4 className="text-lg font-extrabold text-stone-900">{foundCustomer.name}</h4>
                      <p className="text-xs text-stone-600 font-mono">{foundCustomer.maskedHint}</p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase ${
                        foundCustomer.existingCardStatus === "active"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {foundCustomer.existingCardStatus === "none"
                        ? "Eligible (New)"
                        : `Card: ${foundCustomer.existingCardStatus}`}
                    </span>
                  </div>

                  {foundCustomer.existingCardStatus === "active" ? (
                    <div className="p-3 rounded-xl bg-amber-100/80 border border-amber-300 text-xs font-semibold text-amber-950">
                      This customer already has an active unexpired membership card (
                      {foundCustomer.existingCardNumber}) for your shop. Duplicate active cards are blocked.
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="text-xs font-bold text-stone-700">
                          Counter Receipt Note (Optional)
                        </label>
                        <input
                          type="text"
                          value={cashNote}
                          onChange={(e) => setCashNote(e.target.value)}
                          maxLength={120}
                          placeholder="e.g. Paid ₹99 cash at front counter"
                          className="mt-1 w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs"
                        />
                      </div>

                      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-stone-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cashConfirmed}
                          onChange={(e) => setCashConfirmed(e.target.checked)}
                          className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-600"
                        />
                        <span className="text-xs text-stone-800 font-semibold leading-relaxed">
                          I confirm that I have collected{" "}
                          <strong className="text-emerald-700 tabular-nums">
                            ₹{settingsDoc?.price || price} cash
                          </strong>{" "}
                          for this shop's {settingsDoc?.validityDays || validityDays}-day paid membership card.
                        </span>
                      </label>

                      <button
                        type="submit"
                        disabled={assigningCash || !cashConfirmed || !settingsDoc}
                        className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {assigningCash ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <ShieldCheck size={16} />
                        )}
                        Confirm Cash & Activate Digital Card
                      </button>
                    </>
                  )}
                </form>
              ) : (
                <div className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-xs text-stone-500">
                  Search or select a customer on the left to confirm offline cash payment and issue their instant digital membership card.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MEMBERSHIP SETTINGS */}
      {activeTab === "settings" && (
        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
        >
          <div className="lg:col-span-2 bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-xs">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-stone-100">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">
                  Accept New Membership Applications
                </h3>
                <p className="text-xs text-stone-500">
                  Disabling applications hides the shop banner for new buyers without deactivating existing active cards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnabled((v) => !v)}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold transition whitespace-nowrap cursor-pointer ${
                  enabled
                    ? "bg-emerald-700 text-white"
                    : "bg-stone-200 text-stone-700"
                }`}
              >
                {enabled ? "ENABLED" : "DISABLED"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-bold text-stone-700">
                  Membership Price (₹ Paid Only)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  step="1"
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-stone-700 flex items-center gap-1">
                  Member Discount <Lock size={11} className="text-stone-400" />
                </label>
                <input
                  type="text"
                  readOnly
                  value={`${FIXED_MEMBERSHIP_DISCOUNT_PERCENT}% FIXED`}
                  className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-100 text-sm font-extrabold text-emerald-700 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-stone-700">Validity Duration (Days)</label>
                <select
                  value={["30", "90", "180", "365"].includes(validityDays) ? validityDays : "custom"}
                  onChange={(e) => {
                    if (e.target.value !== "custom") setValidityDays(e.target.value);
                  }}
                  className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm font-semibold bg-white"
                >
                  <option value="30">30 Days (1 Month)</option>
                  <option value="90">90 Days (3 Months)</option>
                  <option value="180">180 Days (6 Months)</option>
                  <option value="365">365 Days (1 Year)</option>
                  <option value="custom">Custom ({validityDays} days)</option>
                </select>
                {!["30", "90", "180", "365"].includes(validityDays) && (
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={validityDays}
                    onChange={(e) => setValidityDays(e.target.value)}
                    className="mt-2 w-full px-3 py-2 rounded-xl border border-stone-200 text-xs tabular-nums"
                  />
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-stone-50 border border-stone-200">
              <div>
                <p className="text-xs font-bold text-stone-900">Allow Card Renewals</p>
                <p className="text-[11px] text-stone-500">
                  Lets existing/expired members apply to extend their card validity.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenewalsEnabled((v) => !v)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                  renewalsEnabled
                    ? "bg-emerald-700 text-white"
                    : "bg-stone-200 text-stone-700"
                }`}
              >
                {renewalsEnabled ? "Renewals ON" : "Renewals OFF"}
              </button>
            </div>

            {/* Supported Shop-Isolated Payment Methods */}
            <div className="space-y-3">
              <label className="text-xs font-bold text-stone-700 uppercase tracking-wider">
                Your Shop's Supported Membership Payment Methods (Isolated)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    id: "shop_qr" as MembershipPaymentMethod,
                    label: "Shop Direct UPI QR",
                    desc: "Paid directly to your UPI",
                  },
                  {
                    id: "online" as MembershipPaymentMethod,
                    label: "Online Payment Ref",
                    desc: "Verified online checkout",
                  },
                  {
                    id: "offline_cash" as MembershipPaymentMethod,
                    label: "Offline Cash Counter",
                    desc: "Manual shop activation",
                  },
                ].map((m) => {
                  const selected = supportedMethods.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMethod(m.id)}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                        selected
                          ? "border-emerald-600 bg-emerald-50/70"
                          : "border-stone-200 bg-white hover:bg-stone-50"
                      }`}
                    >
                      <p className="text-xs font-extrabold text-stone-900">{m.label}</p>
                      <p className="text-[11px] text-stone-500 mt-0.5">{m.desc}</p>
                    </button>
                  );
                })}
              </div>

              {supportedMethods.includes("shop_qr") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-stone-50 border border-stone-200">
                  <div>
                    <label className="text-xs font-bold text-stone-700">
                      Shop Membership UPI ID
                    </label>
                    <input
                      type="text"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourshop@okaxis"
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700">
                      Upload Shop UPI QR Image (Optional)
                    </label>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleQrImageUpload}
                      className="mt-1 block w-full text-xs text-stone-600"
                    />
                    {upiQrUrl && (
                      <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                        Shop QR configured ({Math.round(upiQrUrl.length / 1024)} KB)
                      </p>
                    )}
                  </div>
                </div>
              )}

              {supportedMethods.includes("offline_cash") && (
                <div>
                  <label className="text-xs font-bold text-stone-700">
                    Offline Cash Counter Instructions
                  </label>
                  <input
                    type="text"
                    value={cashInstructions}
                    onChange={(e) => setCashInstructions(e.target.value)}
                    maxLength={400}
                    className="mt-1 w-full px-3.5 py-2 rounded-xl border border-stone-200 text-xs"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-stone-700">
                Membership Terms & Conditions (Saved per purchase snapshot)
              </label>
              <textarea
                rows={3}
                value={termsText}
                onChange={(e) => setTermsText(e.target.value)}
                maxLength={2000}
                className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs"
              />
            </div>

            {/* Distinct Card Primary Color Picker */}
            <div className="space-y-2.5">
              <label className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                <Palette size={14} className="text-emerald-700" /> Distinct Shop Card Primary Color
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {MEMBERSHIP_COLOR_THEMES.map((theme) => {
                  const selected = cardColorId === theme.id;
                  const takenInfo = usedByOtherShops[theme.id];
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setCardColorId(theme.id)}
                      className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                        selected
                          ? "border-stone-900 ring-2 ring-stone-900/20"
                          : "border-stone-200 hover:border-stone-300"
                      }`}
                    >
                      <div
                        className="h-6 w-full rounded-lg mb-1.5"
                        style={{ background: theme.gradientCss }}
                      />
                      <p className="text-[11px] font-bold text-stone-900 truncate">{theme.name}</p>
                      {takenInfo ? (
                        <p className="text-[10px] text-amber-700 truncate">
                          Used: {takenInfo.shopName}
                        </p>
                      ) : (
                        <p className="text-[10px] text-emerald-700">Available</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {savingSettings ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              Save Shop Membership Settings
            </button>
          </div>

          {/* Live Card Preview */}
          <div className="space-y-3 lg:sticky lg:top-6">
            <div className="bg-white rounded-3xl border border-stone-200 p-4 space-y-3 shadow-xs">
              <p className="text-xs font-extrabold uppercase tracking-wider text-stone-500">
                Live Digital Card Preview
              </p>
              <DigitalMembershipCard
                compact
                hideCustomerActions
                card={{
                  id: "preview",
                  cardId: "preview",
                  membershipNumber: "VM-MEM-SHOP-PREVIEW",
                  shopId: user?.uid || "shop",
                  shopName: String(shopDoc?.name || profile?.name || "Your Shop"),
                  shopLogoUrl: String(shopDoc?.logoUrl || ""),
                  customerId: "sample",
                  customerName: "Sample Customer",
                  status: "active",
                  discountPercent: 2,
                  pricePaidSnapshot: Number(price || 99),
                  validityDaysSnapshot: Number(validityDays || 90),
                  termsSnapshot: termsText,
                  cardColorId: activePreviewTheme.id,
                  cardColorHex: activePreviewTheme.hex,
                  source: "online_application",
                  qrSignature: "preview-signature",
                  issuedAtMs: Date.now(),
                  expiresAtMs: Date.now() + Number(validityDays || 90) * 86400000,
                  usageCount: 3,
                  totalDiscountSaved: 42.5,
                }}
              />
            </div>
          </div>
        </form>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-stone-200 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-stone-900">
                Reject Membership Application
              </h4>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-stone-600">
              Enter a clear reason for rejecting <strong>{rejectTarget.customerName}</strong>'s
              application (<span className="font-mono">{rejectTarget.applicationReference}</span>).
            </p>
            <form onSubmit={handleRejectSubmit} className="space-y-4">
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. UPI transaction could not be matched in shop bank statement."
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingAppId !== null}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Proof Modal */}
      {proofPreviewModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-stone-200 max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-stone-900">
                Payment Screenshot & UTR Proof
              </h4>
              <button
                type="button"
                onClick={() => setProofPreviewModal(null)}
                className="p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="text-xs space-y-1 text-stone-600">
              <p>
                Customer: <strong className="text-stone-900">{proofPreviewModal.customerName}</strong>
              </p>
              <p>
                Amount:{" "}
                <strong className="text-stone-900 tabular-nums">₹{proofPreviewModal.amount}</strong>
              </p>
              {proofPreviewModal.utrNumber && (
                <p>
                  UTR:{" "}
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {proofPreviewModal.utrNumber}
                  </strong>
                </p>
              )}
            </div>
            {proofPreviewModal.screenshotPreview && (
              <img
                src={proofPreviewModal.screenshotPreview}
                alt="Payment Proof"
                className="w-full max-h-96 object-contain rounded-2xl border border-stone-200 bg-stone-50"
              />
            )}
          </div>
        </div>
      )}

      {/* Card Preview Modal */}
      {previewCardModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-stone-200 max-w-xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-stone-900">
                Digital Membership Card Details
              </h4>
              <button
                type="button"
                onClick={() => setPreviewCardModal(null)}
                className="p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <DigitalMembershipCard card={previewCardModal} hideCustomerActions />
          </div>
        </div>
      )}
    </div>
  );
}
