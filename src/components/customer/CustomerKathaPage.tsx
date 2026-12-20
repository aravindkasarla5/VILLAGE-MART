import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RecaptchaVerifier, linkWithPhoneNumber, ConfirmationResult } from "firebase/auth";
import { collection, getDocs, limit, onSnapshot, query, where } from "firebase/firestore";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  Package,
  Receipt,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";
import { auth, db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { cn } from "../../lib/utils";
import { roundRupees } from "../../lib/referralWalletService";
import {
  KathaClaimRequestDoc,
  KathaPurchaseDoc,
  KathaPurchaseItem,
  KathaRecordDoc,
  formatIstTimestamp,
  isRecordEffectivelyOverdue,
  submitCustomerKathaClaimTransaction,
} from "../../lib/kathaService";

type CustomerKathaFilter = "all" | "open" | "partial" | "overdue" | "settled" | "closed";

function maskIndianPhone(phone?: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "••••••";
  return `+91 ••••••${digits.slice(-4)}`;
}

export default function CustomerKathaPage() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [records, setRecords] = useState<KathaRecordDoc[]>([]);
  const [purchases, setPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [fallbackPurchases, setFallbackPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [claims, setClaims] = useState<KathaClaimRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CustomerKathaFilter>("all");

  // Walk-in OTP claim modal state (Scenario 3)
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [claimShopId, setClaimShopId] = useState("");
  const [claimMobile, setClaimMobile] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpConfirmation, setOtpConfirmation] = useState<ConfirmationResult | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState("");
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setRecords([]);
      setClaims([]);
      setLoading(false);
      return;
    }

    const qRecords = query(
      collection(db, "kathaRecords"),
      where("registeredCustomerId", "==", user.uid),
      limit(100)
    );
    const unsubRecords = onSnapshot(
      qRecords,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as KathaRecordDoc))
          .filter((r) => !r.linkStatus || r.linkStatus !== "walkin")
          .sort((a: any, b: any) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
        setRecords(list);
        setLoading(false);
      },
      (err) => {
        console.error("Customer Katha listener error:", err);
        setLoading(false);
      }
    );

    const unsubShops = onSnapshot(
      query(collection(db, "shops"), limit(100)),
      (snap) => setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {}
    );

    const unsubClaims = onSnapshot(
      query(
        collection(db, "kathaClaimRequests"),
        where("customerUid", "==", user.uid),
        limit(50)
      ),
      (snap) =>
        setClaims(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaClaimRequestDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => {}
    );

    const unsubPurchases = onSnapshot(
      query(
        collection(db, "kathaPurchases"),
        where("registeredCustomerId", "==", user.uid),
        limit(250)
      ),
      (snap) =>
        setPurchases(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaPurchaseDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      (err) => console.error("Customer kathaPurchases listener error:", err)
    );

    return () => {
      unsubRecords();
      unsubShops();
      unsubClaims();
      unsubPurchases();
    };
  }, [user?.uid]);

  // Legacy fallback for linked records whose child kathaPurchases lack registeredCustomerId yet
  useEffect(() => {
    if (!user?.uid || records.length === 0) return;
    const missingRecordIds = records
      .filter(
        (r) =>
          Number(r.purchasesCount || 0) > 0 &&
          !purchases.some((p) => p.recordId === r.recordId)
      )
      .map((r) => r.recordId)
      .slice(0, 12);

    if (missingRecordIds.length === 0) return;

    let cancelled = false;
    (async () => {
      const collected: KathaPurchaseDoc[] = [];
      await Promise.all(
        missingRecordIds.map(async (rid) => {
          try {
            const snap = await getDocs(
              query(collection(db, "kathaPurchases"), where("recordId", "==", rid), limit(40))
            );
            snap.docs.forEach((d) => collected.push({ id: d.id, ...d.data() } as KathaPurchaseDoc));
          } catch {
            // ignore if rules reject unindexed record
          }
        })
      );
      if (!cancelled && collected.length > 0) {
        setFallbackPurchases(collected);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, records, purchases]);

  useEffect(() => {
    if (profile?.phone && !claimMobile) {
      const digits = String(profile.phone).replace(/\D/g, "").slice(-10);
      if (digits.length === 10) setClaimMobile(digits);
    }
  }, [profile?.phone, claimMobile]);

  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore cleanup failure
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  const shopMap = useMemo(() => {
    const map: Record<string, any> = {};
    shops.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [shops]);

  const purchasesByRecord = useMemo(() => {
    const seen = new Set<string>();
    const map: Record<string, KathaPurchaseDoc[]> = {};
    [...purchases, ...fallbackPurchases].forEach((p) => {
      const key = p.purchaseId || p.id;
      if (!key || seen.has(key)) return;
      seen.add(key);
      if (!map[p.recordId]) map[p.recordId] = [];
      map[p.recordId].push(p);
    });
    return map;
  }, [purchases, fallbackPurchases]);

  const approvedShops = useMemo(() => {
    const approved = shops.filter((s) => s.isApproved);
    return approved.length > 0 ? approved : shops;
  }, [shops]);

  const summary = useMemo(() => {
    let activeShopKathas = 0;
    let totalCreditPaise = 0;
    let totalPaidPaise = 0;
    let totalRemainingPaise = 0;
    let overdueCount = 0;

    records.forEach((r) => {
      const creditP = Number(r.totalCreditPaise ?? Math.round((r.totalCreditAmount || 0) * 100));
      const paidP = Number(r.totalPaidPaise ?? Math.round((r.totalPaidAmount || 0) * 100));
      const remP = Number(r.remainingBalancePaise ?? Math.round((r.remainingBalance || 0) * 100));
      totalCreditPaise += creditP;
      totalPaidPaise += paidP;
      if (r.status !== "closed") {
        activeShopKathas += 1;
        totalRemainingPaise += remP;
        if (isRecordEffectivelyOverdue(r)) overdueCount += 1;
      }
    });

    return {
      activeShopKathas,
      totalCredit: Math.round(totalCreditPaise) / 100,
      totalPaid: Math.round(totalPaidPaise) / 100,
      totalRemaining: Math.round(totalRemainingPaise) / 100,
      overdueCount,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      const effOverdue = isRecordEffectivelyOverdue(r);
      if (statusFilter === "overdue" && !effOverdue) return false;
      if (statusFilter !== "all" && statusFilter !== "overdue" && r.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const sName = (r.shopName || shopMap[r.shopId]?.name || "").toLowerCase();
      return (
        r.kathaNumber.toLowerCase().includes(q) ||
        sName.includes(q) ||
        (r.lastPurchaseSummary || "").toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, searchQuery, shopMap]);

  const resetClaimModal = () => {
    setClaimModalOpen(false);
    setClaimError("");
    setOtpCode("");
    setOtpConfirmation(null);
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // ignore
      }
      recaptchaVerifierRef.current = null;
    }
  };

  const handleStartWalkinClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError("");
    if (!auth.currentUser) {
      setClaimError("Please sign in to verify and claim a Katha.");
      return;
    }
    if (!claimShopId) {
      setClaimError("Select the VillageMart shop where your walk-in Katha was opened.");
      return;
    }
    const cleanPhone10 = claimMobile.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone10)) {
      setClaimError("Enter a valid 10-digit Indian mobile number starting with 6–9.");
      return;
    }

    const alreadyLinked = records.find(
      (r) =>
        r.shopId === claimShopId &&
        r.normalizedPhone === cleanPhone10 &&
        r.status !== "closed"
    );
    if (alreadyLinked) {
      setClaimError(
        `Katha ${alreadyLinked.kathaNumber} at ${
          alreadyLinked.shopName || shopMap[claimShopId]?.name || "this shop"
        } is already linked to your account.`
      );
      return;
    }

    setClaimBusy(true);
    try {
      // Allow immediate claim submission if either Firebase Auth phone OR registered Profile phone matches
      const linkedPhone = String(auth.currentUser.phoneNumber || "").replace(/\D/g, "").slice(-10);
      const profilePhone10 = String(profile?.phone || "").replace(/\D/g, "").slice(-10);
      if (linkedPhone === cleanPhone10 || profilePhone10 === cleanPhone10) {
        const res = await submitCustomerKathaClaimTransaction({
          shopId: claimShopId,
          mobile: cleanPhone10,
        });
        showToast(`Claim submitted for ${res.kathaNumber} at ${res.shopName}! Awaiting Shopkeeper approval.`);
        resetClaimModal();
        return;
      }

      if (!recaptchaContainerRef.current) {
        setClaimError("Verification widget not ready. Please reopen and try again.");
        return;
      }
      if (!recaptchaVerifierRef.current) {
        recaptchaVerifierRef.current = new RecaptchaVerifier(auth, recaptchaContainerRef.current, {
          size: "invisible",
        });
      }

      const confirmation = await linkWithPhoneNumber(
        auth.currentUser,
        `+91${cleanPhone10}`,
        recaptchaVerifierRef.current
      );
      setOtpConfirmation(confirmation);
      showToast(`OTP sent to +91 ${cleanPhone10}`);
    } catch (err: any) {
      const code = String(err?.code || "");
      const selectedShopName = shopMap[claimShopId]?.name || "the shopkeeper";
      if (
        code === "auth/operation-not-allowed" ||
        code === "auth/internal-error" ||
        code === "auth/captcha-check-failed" ||
        code === "auth/invalid-app-credential" ||
        code === "auth/network-request-failed"
      ) {
        setClaimError(
          `SMS OTP verification is unavailable right now. Save +91 ${cleanPhone10} in My Profile → Personal Details and retry here, or ask ${selectedShopName} to link your Katha directly.`
        );
      } else if (code === "auth/provider-already-linked") {
        setClaimError(
          "Another mobile number is already OTP-linked to your login. Use your registered mobile number or ask the shopkeeper to verify you in person."
        );
      } else if (code === "auth/credential-already-in-use") {
        setClaimError("This phone number is already verified on another VillageMart account.");
      } else {
        setClaimError(err?.message || "Could not verify mobile number right now.");
      }
    } finally {
      setClaimBusy(false);
    }
  };

  const handleConfirmOtpAndSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpConfirmation) return;
    setClaimError("");
    const code = otpCode.trim();
    if (code.length < 6) {
      setClaimError("Enter the 6-digit OTP sent to your mobile.");
      return;
    }

    setClaimBusy(true);
    try {
      await otpConfirmation.confirm(code);
      await auth.currentUser?.getIdToken(true);
      const cleanPhone10 = claimMobile.replace(/\D/g, "").slice(-10);
      const res = await submitCustomerKathaClaimTransaction({
        shopId: claimShopId,
        mobile: cleanPhone10,
      });
      showToast(
        `Claim submitted for ${res.kathaNumber} at ${res.shopName}. Awaiting Shopkeeper approval.`
      );
      resetClaimModal();
    } catch (err: any) {
      setClaimError(err?.message || "Invalid OTP or no active Katha found for this number.");
    } finally {
      setClaimBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Editorial Ledger Header */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full opacity-25"
          style={{
            background: "radial-gradient(circle, rgba(234,88,12,0.55) 0%, rgba(21,20,18,0) 70%)",
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
              <BookOpenCheck size={15} />
              <span>PERSONAL CREDIT PASSBOOK</span>
            </div>
            <h1
              className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              My Digital Katha
            </h1>
            <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed">
              Review all shop credit purchases, physical cash payment receipts, and transparent running
              balances linked to your VillageMart account.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setClaimError("");
              setClaimModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-xs sm:text-sm font-bold transition-colors cursor-pointer shrink-0"
          >
            <KeyRound size={15} />
            <span>Claim Walk-In Katha (OTP)</span>
          </button>
        </div>
      </section>

      {/* Strict Physical Cash Payment Notice */}
      <section className="rounded-2xl bg-[#fffaf4] border border-amber-200/90 px-4 sm:px-5 py-3.5 flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
          <Banknote size={18} />
        </div>
        <div className="text-xs sm:text-sm text-stone-700 leading-relaxed">
          <p className="font-bold text-stone-900">Physical Shop Cash Payment Only</p>
          <p className="text-xs text-stone-600 mt-0.5">
            Digital Katha balances cannot be paid online. Please settle dues in physical cash at the
            respective shop counter — your Shopkeeper will record it immediately and issue an official
            receipt here.
          </p>
        </div>
      </section>

      {/* 4 Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SummaryKpiCard
          label="Active Shop Kathas"
          value={String(summary.activeShopKathas)}
          sublabel={summary.overdueCount > 0 ? `${summary.overdueCount} past due date` : "Linked to your profile"}
          icon={Store}
          tone="dark"
        />
        <SummaryKpiCard
          label="Total Credit Taken"
          value={`₹${summary.totalCredit.toLocaleString("en-IN")}`}
          sublabel={`Across ${records.length} ledger${records.length === 1 ? "" : "s"}`}
          icon={ShoppingBag}
          tone="neutral"
        />
        <SummaryKpiCard
          label="Total Cash Paid"
          value={`₹${summary.totalPaid.toLocaleString("en-IN")}`}
          sublabel="Verified in-store payments"
          icon={CheckCircle2}
          tone="emerald"
        />
        <SummaryKpiCard
          label="Remaining Balance"
          value={`₹${summary.totalRemaining.toLocaleString("en-IN")}`}
          sublabel={summary.totalRemaining > 0 ? "Pay physically at shop" : "All active balances clear"}
          icon={Banknote}
          tone={summary.totalRemaining > 0 ? "orange" : "emerald"}
        />
      </section>

      {/* Pending / Recent OTP Claim Requests (Scenario 3) */}
      {claims.length > 0 && (
        <section className="bg-white rounded-[24px] border border-stone-200/90 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-stone-900">Walk-In Katha Link Requests</h2>
            <span className="text-xs text-stone-500">{claims.length} request(s)</span>
          </div>
          <div className="divide-y divide-stone-100">
            {claims.map((c) => (
              <div key={c.claimId} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-stone-900">
                    {c.shopName || "VillageMart Shop"} · <span className="font-mono">{c.kathaNumber}</span>
                  </p>
                  <p className="text-stone-500">
                    Verified +91 {c.verifiedPhone} · Submitted {formatIstTimestamp(c.createdAt)}
                  </p>
                  {c.decisionNote && <p className="text-stone-600 mt-0.5">{c.decisionNote}</p>}
                </div>
                <span
                  className={cn(
                    "self-start sm:self-center text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg",
                    c.status === "approved"
                      ? "bg-emerald-50 text-emerald-700"
                      : c.status === "rejected"
                      ? "bg-red-50 text-red-700"
                      : "bg-amber-50 text-amber-800"
                  )}
                >
                  {c.status.replace(/_/g, " ")}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search & Status Filters */}
      <div className="bg-white rounded-[24px] border border-stone-200/90 p-4 space-y-3">
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by shop name, Katha reference #, or item summary..."
            className="w-full pl-10 pr-4 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: `All (${records.length})` },
              { id: "open", label: "Open" },
              { id: "partial", label: "Partial" },
              { id: "overdue", label: "Overdue" },
              { id: "settled", label: "Settled" },
              { id: "closed", label: "Closed" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer",
                statusFilter === f.id
                  ? "bg-[#151412] text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Katha Cards List */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[1, 2].map((n) => (
            <div key={n} className="h-72 rounded-[26px] bg-white border border-stone-200 animate-pulse" />
          ))}
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white rounded-[28px] border border-stone-200/90 p-10 sm:p-14 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center">
            <BookOpenCheck size={26} />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base sm:text-lg font-bold tracking-wide text-stone-900">
              NO KATHA RECORDS FOUND
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 leading-relaxed">
              Your shop credit records will appear here when a participating Village Mart shop creates a
              Katha linked to your account.
            </p>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setClaimModalOpen(true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl border border-stone-300 hover:border-stone-900 text-xs sm:text-sm font-semibold text-stone-800 cursor-pointer"
            >
              <KeyRound size={15} />
              <span>Have an offline shop Katha? Verify &amp; Claim</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredRecords.map((rec) => {
            const shopInfo = shopMap[rec.shopId];
            const shopName = rec.shopName || shopInfo?.name || "VillageMart Shop";
            const shopLocation = rec.shopLocation || shopInfo?.address || "";
            const shopLogoUrl = rec.shopLogoUrl || shopInfo?.imageUrl || "";
            const effOverdue = isRecordEffectivelyOverdue(rec);
            const totalCredit = roundRupees(rec.totalCreditAmount || 0);
            const totalPaid = roundRupees(rec.totalPaidAmount || 0);
            const remaining = roundRupees(rec.remainingBalance || 0);
            const progressPct =
              totalCredit > 0 ? Math.min(100, Math.round((totalPaid / totalCredit) * 100)) : 0;

            const statusLabel =
              rec.status === "closed"
                ? "CLOSED"
                : effOverdue
                ? "OVERDUE"
                : rec.status === "settled"
                ? "SETTLED"
                : rec.status === "partial"
                ? "PARTIAL"
                : "OPEN";

            const statusTextCls =
              rec.status === "closed"
                ? "bg-stone-100 text-stone-700"
                : effOverdue
                ? "bg-red-50 text-red-700"
                : rec.status === "settled"
                ? "bg-emerald-50 text-emerald-700"
                : rec.status === "partial"
                ? "bg-amber-50 text-amber-800"
                : "bg-orange-50 text-orange-700";

            return (
              <article
                key={rec.recordId}
                className="bg-white rounded-[26px] border border-stone-200/90 hover:border-stone-300 transition-colors overflow-hidden flex flex-col justify-between"
              >
                {/* Top Shop Identity Band */}
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      {shopLogoUrl ? (
                        <img
                          src={shopLogoUrl}
                          alt={shopName}
                          className="w-12 h-12 rounded-2xl object-cover border border-stone-200 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center font-bold text-lg shrink-0">
                          {shopName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3
                          className="text-lg sm:text-xl font-bold text-stone-950 leading-snug truncate"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          {shopName}
                        </h3>
                        {shopLocation && (
                          <p className="text-xs text-stone-500 flex items-center gap-1 mt-0.5 truncate">
                            <MapPin size={12} className="shrink-0 text-stone-400" />
                            <span className="truncate">{shopLocation}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-stone-500">
                          <span className="font-mono font-semibold text-stone-700">{rec.kathaNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <ShieldCheck size={12} />
                            Linked
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-bold tracking-wider uppercase shrink-0",
                        statusTextCls
                      )}
                    >
                      {statusLabel}
                    </span>
                  </div>

                  {/* Hero Balance & Repayment Progress Bar */}
                  <div className="rounded-2xl bg-[#faf8f4] border border-stone-200/70 p-4 space-y-3">
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                          Remaining Balance
                        </p>
                        <p
                          className={cn(
                            "text-3xl font-bold tabular-nums leading-none mt-1",
                            remaining > 0 ? "text-orange-600" : "text-emerald-700"
                          )}
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          ₹{remaining.toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-bold text-stone-800 tabular-nums">{progressPct}% settled</span>
                        <p className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                          {rec.purchasesCount || 0} bill(s) · {rec.paymentsCount || 0} cash pay(s)
                        </p>
                      </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-stone-200/80 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          remaining <= 0 ? "bg-emerald-600" : "bg-[#151412]"
                        )}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Key Metrics Hairline Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-stone-100 text-xs">
                    <div>
                      <p className="text-stone-500">Total Credit</p>
                      <p className="font-bold text-stone-900 tabular-nums mt-0.5">
                        ₹{totalCredit.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Total Paid (Cash)</p>
                      <p className="font-bold text-emerald-700 tabular-nums mt-0.5">
                        ₹{totalPaid.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Latest Purchase</p>
                      <p className="font-semibold text-stone-800 tabular-nums mt-0.5">
                        {rec.lastPurchaseDateIst || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">{rec.dueDate ? "Due Date" : "Last Payment"}</p>
                      <p
                        className={cn(
                          "font-semibold tabular-nums mt-0.5",
                          effOverdue ? "text-red-700 font-bold" : "text-stone-800"
                        )}
                      >
                        {rec.dueDate || rec.lastPaymentDateIst || "—"}
                      </p>
                    </div>
                  </div>

                  {/* Purchased Products Preview + Customer/Settlement Note */}
                  <div className="space-y-2.5 text-xs">
                    {(() => {
                      const recPurchases = purchasesByRecord[rec.recordId] || [];
                      const allItems: KathaPurchaseItem[] = recPurchases.flatMap((p) => p.items || []);
                      if (allItems.length > 0) {
                        const visibleItems = allItems.slice(0, 3);
                        const extraCount = allItems.length - visibleItems.length;
                        return (
                          <div className="rounded-2xl bg-[#faf8f4] border border-stone-200/80 p-3 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-stone-500">
                              <span className="inline-flex items-center gap-1.5 text-stone-700">
                                <ShoppingBag size={12} className="text-orange-600" />
                                Purchased Products ({allItems.length})
                              </span>
                              <span>Rate × Qty</span>
                            </div>
                            <div className="divide-y divide-stone-200/70">
                              {visibleItems.map((it, idx) => (
                                <div key={idx} className="py-1.5 flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {it.productImageUrl ? (
                                      <img
                                        src={it.productImageUrl}
                                        alt={it.productName}
                                        referrerPolicy="no-referrer"
                                        className="w-7 h-7 rounded-lg object-cover border border-stone-200 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-7 h-7 rounded-lg bg-white border border-stone-200 text-stone-500 flex items-center justify-center shrink-0">
                                        <Package size={13} />
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-semibold text-stone-900 truncate">{it.productName}</p>
                                      <p className="text-[11px] text-stone-500 tabular-nums">
                                        {it.quantity} {it.unit || "pcs"} × ₹{roundRupees(it.unitPrice).toLocaleString("en-IN")}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="font-bold text-stone-900 tabular-nums shrink-0">
                                    ₹{roundRupees(it.lineTotal).toLocaleString("en-IN")}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {extraCount > 0 && (
                              <p className="text-[11px] font-semibold text-orange-700 pt-0.5">
                                +{extraCount} more product{extraCount === 1 ? "" : "s"} in full passbook
                              </p>
                            )}
                          </div>
                        );
                      }
                      if (rec.lastPurchaseSummary) {
                        return (
                          <div className="flex items-start justify-between gap-2 text-stone-700">
                            <span className="text-stone-500 shrink-0">Recent Bill:</span>
                            <span className="font-medium text-right line-clamp-2">{rec.lastPurchaseSummary}</span>
                          </div>
                        );
                      }
                      return null;
                    })()}
                    <div className="flex items-center justify-between gap-2 text-stone-600">
                      <span className="text-stone-500">Account Holder:</span>
                      <span className="font-medium text-stone-800">
                        {rec.customerName || "Customer"} ({maskIndianPhone(rec.normalizedPhone)})
                      </span>
                    </div>
                    {remaining > 0 && rec.status !== "closed" && (
                      <p className="pt-1 text-[11px] font-medium text-amber-800 flex items-center gap-1.5">
                        <CalendarClock size={13} className="shrink-0" />
                        <span>Pay physically in cash at {shopName} counter.</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-5 sm:px-6 pb-5 pt-1">
                  <Link
                    to={`/customer/katha/${rec.recordId}`}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Receipt size={15} />
                    <span>View Products &amp; Full Passbook</span>
                    <ArrowRight size={15} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Scenario 3: OTP-Verified Walk-In Katha Claim Modal */}
      {claimModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-stone-100 pb-3.5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-600">
                  OTP Ownership Check
                </p>
                <h2
                  className="text-xl font-bold text-stone-950 mt-0.5"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Claim Walk-In Shop Katha
                </h2>
              </div>
              <button
                type="button"
                onClick={resetClaimModal}
                className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {claimError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>{claimError}</span>
              </div>
            )}

            {!otpConfirmation ? (
              <form onSubmit={handleStartWalkinClaim} className="space-y-4">
                <p className="text-xs text-stone-600 leading-relaxed">
                  If a VillageMart shopkeeper opened a physical Katha using your mobile number before you
                  registered, verify your mobile via OTP and submit a link request for Shopkeeper approval.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Select VillageMart Shop *
                  </label>
                  <select
                    value={claimShopId}
                    onChange={(e) => setClaimShopId(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  >
                    <option value="">Choose participating shop...</option>
                    {approvedShops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name || s.id}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    10-Digit Mobile Number Given at Shop *
                  </label>
                  <div className="flex items-center rounded-xl border border-stone-200 bg-[#f7f6f2] overflow-hidden focus-within:border-stone-900">
                    <span className="px-3 py-2.5 text-xs font-mono font-bold text-stone-500 border-r border-stone-200">
                      +91
                    </span>
                    <input
                      type="tel"
                      maxLength={10}
                      value={claimMobile}
                      onChange={(e) => setClaimMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      placeholder="10-digit mobile"
                      required
                      className="w-full px-3 py-2.5 bg-transparent text-sm font-mono outline-none"
                    />
                  </div>
                </div>

                <div ref={recaptchaContainerRef} />

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={resetClaimModal}
                    className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={claimBusy}
                    className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {claimBusy ? "Verifying..." : "Verify Mobile & Request Link"}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConfirmOtpAndSubmitClaim} className="space-y-4">
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                  <Clock size={15} className="shrink-0" />
                  <span>Enter the 6-digit SMS OTP sent to +91 {claimMobile}.</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    6-Digit Verification OTP *
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    inputMode="numeric"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    required
                    className="w-full px-3.5 py-3 bg-[#f7f6f2] rounded-xl border border-stone-200 font-mono text-lg tracking-widest text-center outline-none focus:border-stone-900"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetClaimModal}
                    className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={claimBusy}
                    className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {claimBusy ? "Submitting Claim..." : "Confirm OTP & Send Request"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryKpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  sublabel: string;
  icon: React.ComponentType<{ size?: number }>;
  tone: "dark" | "orange" | "emerald" | "neutral";
}) {
  const iconCls =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "orange"
      ? "bg-orange-50 text-orange-600"
      : tone === "dark"
      ? "bg-[#151412] text-amber-300"
      : "bg-stone-100 text-stone-700";

  return (
    <div className="bg-white p-4 sm:p-5 rounded-[22px] border border-stone-200/90 flex flex-col justify-between gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-stone-500">{label}</span>
        <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center shrink-0", iconCls)}>
          <Icon size={15} />
        </div>
      </div>
      <div>
        <p
          className={cn(
            "text-2xl sm:text-3xl font-bold tabular-nums leading-none",
            tone === "orange"
              ? "text-orange-600"
              : tone === "emerald"
              ? "text-emerald-700"
              : "text-stone-950"
          )}
          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
        >
          {value}
        </p>
        <p className="text-[11px] text-stone-500 mt-1.5 truncate">{sublabel}</p>
      </div>
    </div>
  );
}
