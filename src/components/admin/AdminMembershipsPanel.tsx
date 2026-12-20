import React, { useEffect, useMemo, useState } from "react";
import { collection, limit, onSnapshot, query } from "firebase/firestore";
import {
  Award,
  Banknote,
  CheckCircle2,
  Clock,
  IndianRupee,
  Search,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { db } from "../../lib/firebase";
import {
  MembershipApplicationDoc,
  MembershipCardDoc,
  MembershipPaymentDoc,
  ShopMembershipSettingDoc,
  formatMembershipDate,
  formatMembershipStatusLabel,
  getEffectiveCardStatus,
} from "../../lib/membershipService";

export default function AdminMembershipsPanel() {
  const [settings, setSettings] = useState<ShopMembershipSettingDoc[]>([]);
  const [cards, setCards] = useState<MembershipCardDoc[]>([]);
  const [applications, setApplications] = useState<MembershipApplicationDoc[]>([]);
  const [payments, setPayments] = useState<MembershipPaymentDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"shops" | "cards" | "applications" | "audit">("shops");

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "shopMembershipSettings"), limit(120)), (snap) => {
      setSettings(snap.docs.map((d) => d.data() as ShopMembershipSettingDoc));
    });
    const u2 = onSnapshot(query(collection(db, "membershipCards"), limit(250)), (snap) => {
      setCards(snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipCardDoc)));
    });
    const u3 = onSnapshot(query(collection(db, "membershipApplications"), limit(250)), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as MembershipApplicationDoc))
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setApplications(list);
    });
    const u4 = onSnapshot(query(collection(db, "membershipPayments"), limit(250)), (snap) => {
      setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() } as MembershipPaymentDoc)));
    });
    const u5 = onSnapshot(query(collection(db, "membershipAuditLogs"), limit(200)), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setAuditLogs(list);
    });

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const summary = useMemo(() => {
    const verifiedPayments = payments.filter((p) => p.verificationStatus === "verified");
    const totalRevenue = verifiedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const activeCards = cards.filter((c) => getEffectiveCardStatus(c) === "active").length;
    const offlineCashCards = cards.filter((c) => c.source === "offline_cash").length;
    const pendingApps = applications.filter((a) =>
      [
        "submitted",
        "payment_pending",
        "payment_submitted",
        "verification_pending",
        "under_review",
      ].includes(a.status)
    ).length;
    const totalDiscountGiven = cards.reduce(
      (sum, c) => sum + Number(c.totalDiscountSaved || 0),
      0
    );
    return {
      enabledShops: settings.filter((s) => s.enabled).length,
      totalRevenue,
      activeCards,
      offlineCashCards,
      pendingApps,
      totalDiscountGiven,
    };
  }, [settings, cards, applications, payments]);

  const qLower = search.trim().toLowerCase();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[26px] bg-[#151412] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300">
            Platform Oversight · Fixed 2% Shop-Isolated Rule
          </p>
          <h1
            className="text-2xl sm:text-3xl font-bold mt-1"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Shop Memberships Monitor
          </h1>
          <p className="text-xs text-stone-300 mt-1">
            Audit paid shop-specific membership programs, pricing, verified revenue, offline cash assignments, and usage savings across VillageMart.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search shop, member, card #..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
          />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <Store size={13} /> Participating Shops
          </p>
          <p className="text-xl font-extrabold text-stone-900 mt-1">{summary.enabledShops}</p>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <IndianRupee size={13} /> Verified Revenue
          </p>
          <p className="text-xl font-extrabold text-emerald-700 mt-1">
            ₹{summary.totalRevenue.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <CheckCircle2 size={13} /> Active Cards
          </p>
          <p className="text-xl font-extrabold text-stone-900 mt-1">{summary.activeCards}</p>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <Clock size={13} /> Pending Review
          </p>
          <p className="text-xl font-extrabold text-amber-700 mt-1">{summary.pendingApps}</p>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <Banknote size={13} /> Offline Cash
          </p>
          <p className="text-xl font-extrabold text-stone-900 mt-1">{summary.offlineCashCards}</p>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
            <Award size={13} /> 2% Discounts Given
          </p>
          <p className="text-xl font-extrabold text-orange-600 mt-1">
            ₹{summary.totalDiscountGiven.toFixed(0)}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "shops", label: `Shop Plans (${settings.length})` },
          { id: "cards", label: `Issued Cards (${cards.length})` },
          { id: "applications", label: `Applications (${applications.length})` },
          { id: "audit", label: `Audit Logs (${auditLogs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
              tab === t.id
                ? "bg-[#151412] text-white"
                : "bg-white border border-stone-200 text-stone-600 hover:border-stone-400"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === "shops" && (
        <div className="bg-white rounded-3xl border border-stone-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 text-stone-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Shop</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Validity</th>
                <th className="px-4 py-3">Payment Methods</th>
                <th className="px-4 py-3">Card Color</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {settings
                .filter(
                  (s) =>
                    !qLower ||
                    s.shopName.toLowerCase().includes(qLower) ||
                    s.shopId.toLowerCase().includes(qLower)
                )
                .map((s) => (
                  <tr key={s.shopId}>
                    <td className="px-4 py-3 font-bold text-stone-900">{s.shopName}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                          s.enabled
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        {s.enabled ? "Enabled" : "Paused"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold">₹{s.price}</td>
                    <td className="px-4 py-3 font-bold text-emerald-700">2% Fixed</td>
                    <td className="px-4 py-3">{s.validityDays} Days</td>
                    <td className="px-4 py-3">
                      {(s.supportedPaymentMethods || []).join(", ")}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded-full border border-stone-200"
                          style={{ background: s.cardColorHex }}
                        />
                        <span className="font-mono text-[11px]">{s.cardColorId}</span>
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "cards" && (
        <div className="bg-white rounded-3xl border border-stone-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 text-stone-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Membership #</th>
                <th className="px-4 py-3">Shop</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3">Saved (2%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {cards
                .filter(
                  (c) =>
                    !qLower ||
                    c.membershipNumber.toLowerCase().includes(qLower) ||
                    c.shopName.toLowerCase().includes(qLower) ||
                    c.customerName.toLowerCase().includes(qLower)
                )
                .map((c) => {
                  const st = getEffectiveCardStatus(c);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono font-bold">{c.membershipNumber}</td>
                      <td className="px-4 py-3 font-semibold">{c.shopName}</td>
                      <td className="px-4 py-3">{c.customerName}</td>
                      <td className="px-4 py-3 capitalize">
                        {String(c.source || "").replace("_", " ")}
                      </td>
                      <td className="px-4 py-3 font-bold">₹{c.pricePaidSnapshot}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            st === "active"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {st.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3">{formatMembershipDate(c.expiresAtMs)}</td>
                      <td className="px-4 py-3 font-bold text-emerald-700">
                        ₹{Number(c.totalDiscountSaved || 0).toFixed(2)} ({c.usageCount || 0} orders)
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {tab === "applications" && (
        <div className="bg-white rounded-3xl border border-stone-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 text-stone-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Ref</th>
                <th className="px-4 py-3">Shop</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Fee</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {applications
                .filter(
                  (a) =>
                    !qLower ||
                    a.applicationReference.toLowerCase().includes(qLower) ||
                    a.shopName.toLowerCase().includes(qLower) ||
                    a.customerName.toLowerCase().includes(qLower)
                )
                .map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono font-bold">{a.applicationReference}</td>
                    <td className="px-4 py-3 font-semibold">{a.shopName}</td>
                    <td className="px-4 py-3">{a.customerName}</td>
                    <td className="px-4 py-3 uppercase">{a.paymentMethod}</td>
                    <td className="px-4 py-3 font-bold">₹{a.priceSnapshot}</td>
                    <td className="px-4 py-3 font-semibold">
                      {formatMembershipStatusLabel(a.status)}
                    </td>
                    <td className="px-4 py-3">{formatMembershipDate(a.createdAt)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && (
        <div className="bg-white rounded-3xl border border-stone-200 divide-y divide-stone-100">
          {auditLogs.length === 0 ? (
            <p className="p-6 text-sm text-stone-500">No membership audit events recorded yet.</p>
          ) : (
            auditLogs.slice(0, 60).map((log: any) => (
              <div key={log.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <p className="font-bold text-stone-900 flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-emerald-700" />
                    {log.action} · Shop {String(log.shopId || "").slice(0, 8)}
                  </p>
                  <p className="text-stone-700">{log.summary}</p>
                  {log.metadata && <p className="text-[11px] text-stone-500">{log.metadata}</p>}
                </div>
                <span className="text-[11px] text-stone-400 shrink-0">
                  {formatMembershipDate(log.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
