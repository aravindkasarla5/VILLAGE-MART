import React, { useState, useEffect, useMemo } from "react";
import { Routes, Route, Link, useLocation } from "react-router-dom";
import {
  Users,
  ShieldCheck,
  BarChart3,
  Check,
  X,
  Search,
  Tags,
  Plus,
  Trash2,
  Bell,
  CreditCard,
  ArrowRight,
  Store,
  IndianRupee,
  Wallet,
  Clock,
  Award,
  BookOpenCheck,
  Headphones,
} from "lucide-react";
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  query,
  limit,
} from "firebase/firestore";
import { db, sendNotification } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { cn } from "../../lib/utils";
import NotificationsView from "../NotificationsView";
import PaymentHistory from "../PaymentHistory";
import AdminReferralWalletPanel from "./AdminReferralWalletPanel";
import AdminMembershipsPanel from "./AdminMembershipsPanel";
import AdminKathaPanel from "./AdminKathaPanel";
import AdminSupportPanel from "../support/AdminSupportPanel";
import { getShopAvailabilitySummary } from "../../lib/shopAvailabilityService";
import {
  adjustRegisteredCustomersCountAsAdmin,
  reconcileRegisteredCustomersCountAsAdmin,
} from "../../lib/customerCountService";
import { triggerShopPushEvent } from "../../lib/pushNotificationService";

export default function AdminDashboard() {
  const location = useLocation();
  const { t } = useI18n();
  const [pendingShopCount, setPendingShopCount] = useState(0);

  useEffect(() => {
    return onSnapshot(
      query(collection(db, "shops"), limit(100)),
      (snap) => {
        setPendingShopCount(snap.docs.filter((d) => !d.data().isApproved).length);
      },
      () => setPendingShopCount(0)
    );
  }, []);

  const navItems = [
    { name: t("nav.users"), shortName: t("tab.users"), path: "/admin", icon: Users },
    {
      name: t("nav.shopApprovals"),
      shortName: t("tab.shops"),
      path: "/admin/shops",
      icon: ShieldCheck,
      badge: pendingShopCount,
    },
    { name: t("nav.categories"), shortName: t("tab.categories"), path: "/admin/categories", icon: Tags },
    { name: t("nav.memberships"), shortName: t("tab.members"), path: "/admin/memberships", icon: Award },
    { name: t("nav.digitalKatha"), shortName: t("tab.katha"), path: "/admin/katha", icon: BookOpenCheck },
    { name: t("nav.payments"), shortName: t("tab.payments"), path: "/admin/payments", icon: CreditCard },
    { name: t("nav.walletsReferrals"), shortName: t("tab.wallets"), path: "/admin/wallets", icon: Wallet },
    { name: t("nav.analytics"), shortName: t("tab.analytics"), path: "/admin/analytics", icon: BarChart3 },
    { name: t("nav.customerSupport"), shortName: t("tab.support"), path: "/admin/support", icon: Headphones },
    { name: t("nav.notifications"), shortName: t("tab.alerts"), path: "/admin/notifications", icon: Bell },
  ];

  const mobileTabs = navItems.slice(0, 5);

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)] bg-[#f7f6f2]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 bg-white border-r border-stone-200/85 p-4 flex-col gap-2 shrink-0">
        <div className="px-3.5 py-3 mb-2 rounded-2xl bg-[#151412] text-white flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-300/15 text-amber-300 flex items-center justify-center shrink-0">
            <ShieldCheck size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.14em] text-amber-300 font-semibold">
              {t("admin.platformControl")}
            </p>
            <p
              className="text-sm font-semibold text-white truncate"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {t("admin.adminConsole")}
            </p>
          </div>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Admin navigation">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                to={item.path}
                className={cn(
                  "flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap",
                  isActive
                    ? "bg-[#151412] text-white shadow-sm"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-950"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon size={17} className={isActive ? "text-amber-300" : "text-stone-400"} />
                  <span className="truncate">{item.name}</span>
                </span>
                {item.badge ? (
                  <span
                    className={cn(
                      "min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums",
                      isActive ? "bg-orange-600 text-white" : "bg-amber-100 text-amber-800"
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 px-4 pt-5 pb-24 md:p-8 max-w-6xl w-full mx-auto">
        <Routes>
          <Route path="/" element={<UserManagement />} />
          <Route path="/shops" element={<ShopApprovals />} />
          <Route path="/categories" element={<CategoryManagement />} />
          <Route path="/memberships" element={<AdminMembershipsPanel />} />
          <Route path="/katha" element={<AdminKathaPanel />} />
          <Route path="/payments" element={<PaymentHistory scope="admin" />} />
          <Route path="/wallets" element={<AdminReferralWalletPanel />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/support" element={<AdminSupportPanel />} />
          <Route path="/notifications" element={<NotificationsView />} />
        </Routes>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Admin Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-stone-200/90 h-16 px-1.5 flex items-center justify-around z-40 shadow-[0_-8px_24px_-12px_rgba(21,20,18,0.14)]"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = location.pathname === tab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-semibold transition-all min-w-[58px]",
                active ? "text-[#151412]" : "text-stone-400 hover:text-stone-700"
              )}
            >
              <div
                className={cn(
                  "relative w-8 h-7 rounded-lg flex items-center justify-center transition-colors",
                  active ? "bg-[#151412] text-amber-300" : "bg-transparent"
                )}
              >
                <Icon size={17} />
                {tab.badge ? (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {tab.badge}
                  </span>
                ) : null}
              </div>
              <span className="leading-none">{tab.shortName}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function UserManagement() {
  const { showToast } = useToast();
  const { t } = useI18n();
  const [users, setUsers] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "users"), limit(100)), (snap) => {
      setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    });
    const u2 = onSnapshot(query(collection(db, "shops"), limit(100)), (snap) => {
      setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    });
    const u3 = onSnapshot(query(collection(db, "orders"), limit(200)), (snap) => {
      setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    });
    void reconcileRegisteredCustomersCountAsAdmin();
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchSearch =
        !q ||
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q);
      const matchRole = roleFilter === "all" || u.role === roleFilter;
      return matchSearch && matchRole;
    });
  }, [users, search, roleFilter]);

  const pendingShops = shops.filter((s) => !s.isApproved).length;
  const approvedShops = shops.filter((s) => s.isApproved).length;
  const totalGmv = orders
    .filter((o) => o.status !== "cancelled" && o.status !== "rejected")
    .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

  const toggleBlock = async (u: any) => {
    const next = !u.isBlocked;
    await updateDoc(doc(db, "users", u.id), {
      isBlocked: next,
      updatedAt: serverTimestamp(),
    });
    if (u.role === "customer") {
      void adjustRegisteredCustomersCountAsAdmin(next ? -1 : 1);
    }
    showToast(next ? `Blocked ${u.name}` : `Unblocked ${u.name}`, "info");
  };

  const changeRole = async (u: any, nextRole: string) => {
    const prevRole = u.role;
    await updateDoc(doc(db, "users", u.id), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    if (!u.isBlocked && prevRole !== nextRole) {
      if (prevRole === "customer") {
        void adjustRegisteredCustomersCountAsAdmin(-1);
      } else if (nextRole === "customer") {
        void adjustRegisteredCustomersCountAsAdmin(1);
      }
    }
    showToast(`Updated ${u.name} to ${nextRole}`);
  };

  return (
    <div className="space-y-6">
      {/* Dark Obsidian Executive Admin Home Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white px-5 sm:px-8 py-6 sm:py-7 shadow-[0_22px_52px_-24px_rgba(21,20,18,0.7)]">
        <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-amber-400/14 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-amber-300 font-semibold">
                <ShieldCheck size={13} />
                <span>{t("admin.bannerBadge")}</span>
              </div>
              <h1
                className="text-3xl sm:text-4xl font-semibold tracking-tight text-white"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {t("admin.dashboardTitle")}
              </h1>
              <p className="text-xs sm:text-sm text-stone-300">
                {t("admin.dashboardDesc")}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/admin/shops"
                className="px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <Store size={14} />
                <span>
                  {pendingShops > 0
                    ? t("admin.reviewPending", { count: pendingShops })
                    : t("admin.shopApprovals")}
                </span>
              </Link>
              <Link
                to="/admin/analytics"
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                {t("admin.analytics")}
              </Link>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                {t("admin.accounts")}
              </p>
              <p
                className="text-xl sm:text-2xl font-semibold text-white tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {users.length}
              </p>
            </div>
            <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-4">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                {t("admin.verifiedShops")}
              </p>
              <p
                className="text-xl sm:text-2xl font-semibold text-amber-300 tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {approvedShops} / {shops.length}
              </p>
            </div>
            <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-4">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                {t("admin.totalOrders")}
              </p>
              <p
                className="text-xl sm:text-2xl font-semibold text-white tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {orders.length}
              </p>
            </div>
            <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-4">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                {t("admin.platformGmv")}
              </p>
              <p
                className="text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums mt-0.5 truncate"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                ₹{totalGmv.toLocaleString("en-IN")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Admin Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: t("admin.shopApprovals"),
            sub: pendingShops > 0 ? t("admin.awaitingReview", { count: pendingShops }) : t("admin.allVerified"),
            to: "/admin/shops",
            icon: Store,
          },
          {
            label: t("nav.categories"),
            sub: t("admin.storeDepartments"),
            to: "/admin/categories",
            icon: Tags,
          },
          {
            label: t("shop.paymentLedger"),
            sub: t("admin.allReceipts"),
            to: "/admin/payments",
            icon: IndianRupee,
          },
          {
            label: t("admin.analytics"),
            sub: t("admin.growthHealth"),
            to: "/admin/analytics",
            icon: BarChart3,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="group bg-white rounded-2xl border border-stone-200/90 hover:border-stone-400 p-3.5 sm:p-4 flex items-center justify-between gap-2.5 transition-all shadow-[0_8px_24px_-18px_rgba(24,24,27,0.14)]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-stone-100 group-hover:bg-[#151412] text-stone-700 group-hover:text-amber-300 flex items-center justify-center shrink-0 transition-colors">
                  <Icon size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                    {item.label}
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">{item.sub}</p>
                </div>
              </div>
              <ArrowRight
                size={14}
                className="text-stone-400 group-hover:text-orange-600 group-hover:translate-x-0.5 transition-all shrink-0"
              />
            </Link>
          );
        })}
      </div>

      {/* User Management Folio */}
      <section className="bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2
              className="text-lg font-semibold text-stone-900"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {t("admin.userDirectory")}
            </h2>
            <p className="text-xs text-stone-500 tabular-nums mt-0.5">
              {filtered.length} / {users.length}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                placeholder={t("admin.searchUsers")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full sm:w-52 pl-9 pr-3 py-2 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm outline-none focus:border-orange-500"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm font-medium outline-none"
            >
              <option value="all">{t("admin.allRoles")}</option>
              <option value="customer">{t("admin.customers")}</option>
              <option value="shopkeeper">{t("admin.shopkeepers")}</option>
              <option value="admin">{t("admin.admins")}</option>
            </select>
          </div>
        </div>

        {/* Mobile Card View */}
        <div className="sm:hidden divide-y divide-stone-100">
          {filtered.map((u) => (
            <div key={u.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-stone-900 truncate">
                    {u.name || "Unnamed"}
                  </p>
                  <p className="text-xs text-stone-500 truncate">{u.email}</p>
                </div>
                <span
                  className={cn(
                    "text-xs font-semibold shrink-0",
                    u.isBlocked ? "text-red-600" : "text-emerald-700"
                  )}
                >
                  {u.isBlocked ? t("admin.blocked") : t("common.active")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2.5">
                <select
                  value={u.role}
                  onChange={(e) => changeRole(u, e.target.value)}
                  className="px-3 py-1.5 bg-[#faf9f6] border border-stone-200 rounded-xl text-xs font-semibold capitalize outline-none"
                >
                  <option value="customer">{t("auth.roleCustomer")}</option>
                  <option value="shopkeeper">{t("auth.roleShopkeeper")}</option>
                  <option value="admin">{t("admin.admins")}</option>
                </select>
                <button
                  type="button"
                  onClick={() => toggleBlock(u)}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors",
                    u.isBlocked
                      ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      : "border-red-200 text-red-600 hover:bg-red-50"
                  )}
                >
                  {u.isBlocked ? t("admin.unblock") : t("admin.block")}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table View */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50/70 text-stone-500 text-xs font-semibold border-b border-stone-100">
              <tr>
                <th className="px-6 py-3.5">{t("admin.member")}</th>
                <th className="px-6 py-3.5">{t("admin.role")}</th>
                <th className="px-6 py-3.5">{t("common.status")}</th>
                <th className="px-6 py-3.5 text-right">{t("admin.action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.map((u) => (
                <tr key={u.id} className="hover:bg-stone-50/70 transition-colors">
                  <td className="px-6 py-4">
                    <p className="font-semibold text-stone-900">{u.name || "Unnamed"}</p>
                    <p className="text-xs text-stone-500">{u.email}</p>
                  </td>
                  <td className="px-6 py-4">
                    <select
                      value={u.role}
                      onChange={(e) => changeRole(u, e.target.value)}
                      className="px-2.5 py-1.5 bg-[#faf9f6] border border-stone-200 rounded-lg text-xs font-semibold capitalize outline-none"
                    >
                      <option value="customer">customer</option>
                      <option value="shopkeeper">shopkeeper</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="px-6 py-4 text-xs font-semibold">
                    <span className={u.isBlocked ? "text-red-600" : "text-emerald-700"}>
                      {u.isBlocked ? "Blocked" : "Active"}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleBlock(u)}
                      className={cn(
                        "px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer",
                        u.isBlocked
                          ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          : "border-red-200 text-red-600 hover:bg-red-50"
                      )}
                    >
                      {u.isBlocked ? "Unblock" : "Block"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function ShopApprovals() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [shops, setShops] = useState<any[]>([]);
  const [ownerMap, setOwnerMap] = useState<Record<string, any>>({});

  useEffect(() => {
    const unsubShops = onSnapshot(query(collection(db, "shops"), limit(100)), (snap) => {
      setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    });
    const unsubUsers = onSnapshot(
      query(collection(db, "users"), limit(200)),
      (snap) => {
        const m: Record<string, any> = {};
        snap.docs.forEach((d) => {
          m[d.id] = { id: d.id, ...d.data() };
        });
        setOwnerMap(m);
      },
      () => {}
    );
    return () => {
      unsubShops();
      unsubUsers();
    };
  }, []);

  const availabilityStats = useMemo(() => {
    let openCount = 0;
    let closedCount = 0;
    shops.forEach((s) => {
      if (getShopAvailabilitySummary(s).isClosed) closedCount += 1;
      else openCount += 1;
    });
    return { openCount, closedCount };
  }, [shops]);

  const toggleApproval = async (shop: any) => {
    const next = !shop.isApproved;
    await updateDoc(doc(db, "shops", shop.id), {
      isApproved: next,
      updatedAt: serverTimestamp(),
    });
    const ownerUid = shop.ownerUid || shop.id;
    await sendNotification({
      userId: ownerUid,
      title: next ? "Shop Approved!" : "Shop Approval Paused",
      message: next
        ? `${shop.name} is now verified and live for village customers.`
        : `${shop.name} was paused by an administrator.`,
      type: "shop",
    });
    if (user) {
      triggerShopPushEvent(user, {
        eventType: "shop_approval_changed",
        shopId: shop.id,
      });
    }
    if (user && user.uid !== ownerUid) {
      await sendNotification({
        userId: user.uid,
        title: next ? `Approved ${shop.name}` : `Paused ${shop.name}`,
        message: next
          ? `${shop.name} is now verified and visible in the village marketplace.`
          : `${shop.name} has been paused from public listings.`,
        type: "shop",
      });
    }
    showToast(next ? `Approved ${shop.name}` : `Revoked ${shop.name}`, "info");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Shop Approvals</h1>
        <p className="text-sm text-zinc-500 mt-1">Verify local village merchants before they appear in the directory.</p>
      </div>

      {shops.length === 0 ? (
        <div className="bg-white rounded-2xl border border-zinc-200 p-12 text-center text-sm text-zinc-500">
          No shops registered yet.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {shops.map((shop) => {
              const availability = getShopAvailabilitySummary(shop);
              return (
                <div
                  key={shop.id}
                  className="bg-white p-6 rounded-2xl border border-zinc-200 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-zinc-900 truncate">{shop.name}</h3>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider shrink-0",
                          availability.isClosed
                            ? "bg-red-100 text-red-700"
                            : "bg-emerald-100 text-emerald-700"
                        )}
                      >
                        {availability.statusLabel}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">
                      {shop.address || "No address provided"}
                      {shop.phone ? ` · ${shop.phone}` : ""}
                    </p>
                    <p
                      className={`text-xs font-semibold mt-2 ${
                        shop.isApproved ? "text-emerald-700" : "text-amber-700"
                      }`}
                    >
                      {shop.isApproved ? "Approved & Live" : "Pending Approval"}
                    </p>
                  </div>
                  <button
                    onClick={() => toggleApproval(shop)}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0",
                      shop.isApproved
                        ? "border border-red-200 text-red-600 hover:bg-red-50"
                        : "bg-emerald-700 text-white hover:bg-emerald-800"
                    )}
                  >
                    {shop.isApproved ? <X size={15} /> : <Check size={15} />}
                    {shop.isApproved ? "Revoke" : "Approve"}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Read-Only Live Shop Availability Monitoring */}
          <section className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-zinc-900">Live Shop Availability Overview</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Read-only monitoring. Each Shop Owner independently manages their own OPEN / CLOSED status.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
                  {availabilityStats.openCount} OPEN
                </span>
                <span className="px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 tabular-nums">
                  {availabilityStats.closedCount} CLOSED
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50/80 text-zinc-500 border-b border-zinc-100">
                  <tr>
                    <th className="py-3 px-5 font-semibold">Shop Name</th>
                    <th className="py-3 px-4 font-semibold">Shop Owner</th>
                    <th className="py-3 px-4 font-semibold">Current Status</th>
                    <th className="py-3 px-4 font-semibold">Last Status Update</th>
                    <th className="py-3 px-5 font-semibold">Expected Reopening</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {shops.map((shop) => {
                    const owner = ownerMap[shop.ownerUid || shop.id];
                    const availability = getShopAvailabilitySummary(shop);
                    return (
                      <tr key={`avail-${shop.id}`} className="hover:bg-zinc-50/60">
                        <td className="py-3.5 px-5 font-semibold text-zinc-900">
                          {shop.name || "Unnamed Shop"}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-600">
                          <div>{owner?.name || shop.ownerName || "Shop Owner"}</div>
                          {(owner?.email || shop.phone) && (
                            <div className="text-[11px] text-zinc-400">
                              {owner?.email || shop.phone}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={cn(
                              "inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider",
                              availability.isClosed
                                ? "bg-red-100 text-red-700"
                                : "bg-emerald-100 text-emerald-700"
                            )}
                          >
                            {availability.statusLabel}
                          </span>
                          {availability.isClosed && availability.closedReason && (
                            <p className="text-[11px] text-zinc-500 mt-1 max-w-[220px] truncate" title={availability.closedReason}>
                              {availability.closedReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-zinc-600 tabular-nums whitespace-nowrap">
                          {availability.statusUpdatedLabel || "—"}
                        </td>
                        <td className="py-3.5 px-5 text-zinc-600 whitespace-nowrap">
                          {availability.isClosed && availability.expectedReopenLabel ? (
                            <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                              <Clock size={12} />
                              {availability.expectedReopenLabel}
                            </span>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function CategoryManagement() {
  const { showToast } = useToast();
  const [categories, setCategories] = useState<any[]>([]);
  const [name, setName] = useState("");

  useEffect(() => {
    return onSnapshot(query(collection(db, "categories"), limit(50)), (snap) => {
      setCategories(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
  }, []);

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addDoc(collection(db, "categories"), {
      name: name.trim(),
    });
    setName("");
    showToast("Category added");
  };

  const removeCategory = async (id: string) => {
    await deleteDoc(doc(db, "categories", id));
    showToast("Category removed", "info");
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Store Categories</h1>
        <p className="text-sm text-zinc-500 mt-1">Manage custom grocery categories shown in the customer market.</p>
      </div>

      <form onSubmit={addCategory} className="bg-white p-5 rounded-2xl border border-zinc-200 flex gap-3">
        <input
          type="text"
          placeholder="New category name (e.g. Organic Millets)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm outline-none focus:border-orange-500"
          required
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors whitespace-nowrap"
        >
          <Plus size={16} />
          Add
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-zinc-200 divide-y divide-zinc-100">
        {categories.length === 0 ? (
          <p className="p-8 text-center text-sm text-zinc-500">
            No custom categories yet. Default village grocery categories are active automatically.
          </p>
        ) : (
          categories.map((cat) => (
            <div key={cat.id} className="px-5 py-3.5 flex items-center justify-between">
              <span className="font-semibold text-sm text-zinc-900">{cat.name}</span>
              <button
                onClick={() => removeCategory(cat.id)}
                className="p-1.5 text-zinc-400 hover:text-red-600"
                aria-label="Delete category"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function Analytics() {
  const [users, setUsers] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "users"), limit(200)), (s) =>
      setUsers(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(query(collection(db, "shops"), limit(100)), (s) =>
      setShops(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(query(collection(db, "orders"), limit(200)), (s) =>
      setOrders(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u4 = onSnapshot(query(collection(db, "products"), limit(200)), (s) =>
      setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  const totalGmv = orders
    .filter((o) => o.status !== "cancelled" && o.status !== "rejected")
    .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
  const approvedShops = shops.filter((s) => s.isApproved).length;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      pending: 0,
      accepted: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    orders.forEach((o) => {
      const key = counts[o.status] !== undefined ? o.status : "cancelled";
      counts[key] += 1;
    });
    return counts;
  }, [orders]);

  const topShops = useMemo(() => {
    const revByShop: Record<string, { name: string; revenue: number; orders: number }> = {};
    shops.forEach((s) => {
      revByShop[s.id] = { name: s.name, revenue: 0, orders: 0 };
    });
    orders.forEach((o) => {
      if (o.status === "cancelled" || o.status === "rejected") return;
      if (!revByShop[o.shopId]) {
        revByShop[o.shopId] = { name: o.shopName || "Village Shop", revenue: 0, orders: 0 };
      }
      revByShop[o.shopId].revenue += Number(o.totalAmount || 0);
      revByShop[o.shopId].orders += 1;
    });
    return Object.values(revByShop)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [shops, orders]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">Marketplace Analytics</h1>
        <p className="text-sm text-zinc-500 mt-1">Real-time transaction volume, order health, and top shops.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-5 rounded-2xl border border-zinc-200">
          <p className="text-xs font-medium text-zinc-500">Gross Order Volume</p>
          <p className="text-3xl font-bold text-zinc-900 mt-2 tabular-nums">₹{totalGmv.toLocaleString()}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-zinc-200">
          <p className="text-xs font-medium text-zinc-500">Total Orders</p>
          <p className="text-3xl font-bold text-zinc-900 mt-2 tabular-nums">{orders.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-zinc-200">
          <p className="text-xs font-medium text-zinc-500">Verified Shops</p>
          <p className="text-3xl font-bold text-zinc-900 mt-2 tabular-nums">
            {approvedShops} / {shops.length}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-zinc-200">
          <p className="text-xs font-medium text-zinc-500">Catalog & Users</p>
          <p className="text-3xl font-bold text-zinc-900 mt-2 tabular-nums">
            {products.length} · {users.length}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Order Status Breakdown */}
        <section className="bg-white p-6 rounded-2xl border border-zinc-200 space-y-4">
          <h2 className="text-lg font-bold text-zinc-900">Order Fulfillment Breakdown</h2>
          <div className="space-y-3">
            {Object.entries(statusCounts).map(([status, count]) => {
              const numCount = Number(count);
              const pct = orders.length > 0 ? Math.round((numCount / orders.length) * 100) : 0;
              return (
                <div key={status} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="capitalize text-zinc-700">{status}</span>
                    <span className="text-zinc-500 tabular-nums">
                      {numCount} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-zinc-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-orange-600 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top Performing Shops */}
        <section className="bg-white p-6 rounded-2xl border border-zinc-200 space-y-4">
          <h2 className="text-lg font-bold text-zinc-900">Top Shops by Volume</h2>
          {topShops.length === 0 ? (
            <p className="text-sm text-zinc-500 py-4">No shop activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {topShops.map((shop, idx) => (
                <div key={idx} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-zinc-900">
                      0{idx + 1}. {shop.name}
                    </p>
                    <p className="text-xs text-zinc-500 tabular-nums">{shop.orders} orders</p>
                  </div>
                  <span className="font-bold text-zinc-900 tabular-nums">
                    ₹{shop.revenue.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
