import React, { useState, useEffect, useMemo } from "react";
import { Routes, Route, Link, useLocation, useSearchParams } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  Settings,
  Plus,
  Check,
  X,
  Pencil,
  Trash2,
  AlertTriangle,
  Truck,
  CheckCircle2,
  Bell,
  Store,
  QrCode,
  CreditCard,
  ArrowRight,
  Clock,
  IndianRupee,
  ShieldCheck,
  Search,
  Minus,
  MapPin,
  Phone,
  Upload,
  Image as ImageIcon,
  Eye,
  XCircle,
  Gift,
  Layers,
  Award,
  BookOpenCheck,
  Headphones,
  Users,
  ListOrdered,
} from "lucide-react";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  addDoc,
  getDocs,
  serverTimestamp,
  deleteDoc,
  limit,
} from "firebase/firestore";
import { db, sendNotification } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";
import ProductImage from "../ProductImage";
import NotificationsView from "../NotificationsView";
import { buildOrderQueue } from "../../lib/orderQueueUtils";
import PaymentHistory from "../PaymentHistory";
import ShopkeeperReferrals from "./ShopkeeperReferrals";
import ShopkeeperCombos from "./ShopkeeperCombos";
import ShopkeeperMembershipsPanel from "./ShopkeeperMembershipsPanel";
import ShopkeeperKathaPanel from "./ShopkeeperKathaPanel";
import ShopkeeperSupportPanel from "../support/ShopkeeperSupportPanel";
import { PRODUCT_PHOTO_PRESETS, STARTER_PRODUCTS } from "../../lib/catalogData";
import {
  processReferralRewardOnDelivery,
  refundWalletForOrder,
} from "../../lib/referralWalletService";
import {
  getShopAvailabilitySummary,
  updateShopAvailabilityStatus,
} from "../../lib/shopAvailabilityService";
import { triggerOrderPushEvent } from "../../lib/pushNotificationService";
import { fetchServerRegisteredCustomersCount } from "../../lib/customerCountService";

const PRODUCT_CATEGORIES = [
  "Vegetables",
  "Fruits",
  "Grains & Rice",
  "Dairy",
  "Spices",
  "Daily Needs",
  "Beverages",
];

export default function ShopkeeperDashboard() {
  const location = useLocation();
  const { user } = useAuth();
  const { t } = useI18n();
  const [pendingOrderCount, setPendingOrderCount] = useState(0);
  const [openSupportCount, setOpenSupportCount] = useState(0);

  useEffect(() => {
    if (!user) {
      setPendingOrderCount(0);
      setOpenSupportCount(0);
      return;
    }
    const u1 = onSnapshot(
      query(collection(db, "orders"), where("shopId", "==", user.uid), limit(100)),
      (snap) => {
        const count = snap.docs.filter((d) => d.data().status === "pending").length;
        setPendingOrderCount(count);
      },
      () => setPendingOrderCount(0)
    );
    const u2 = onSnapshot(
      query(collection(db, "supportTickets"), where("shopOwnerUid", "==", user.uid), limit(100)),
      (snap) => {
        const count = snap.docs.filter(
          (d) => !["resolved", "closed"].includes(String(d.data().status || ""))
        ).length;
        setOpenSupportCount(count);
      },
      () => setOpenSupportCount(0)
    );
    return () => {
      u1();
      u2();
    };
  }, [user?.uid]);

  const navItems = [
    { name: t("nav.overview"), shortName: t("tab.overview"), path: "/shopkeeper", icon: LayoutDashboard },
    { name: t("nav.products"), shortName: t("tab.products"), path: "/shopkeeper/products", icon: Package },
    { name: t("nav.comboOffers"), shortName: t("tab.combos"), path: "/shopkeeper/combos", icon: Layers },
    {
      name: t("tab.orders"),
      shortName: t("tab.orders"),
      path: "/shopkeeper/orders",
      icon: ShoppingBag,
      badge: pendingOrderCount,
    },
    { name: t("nav.payments"), shortName: t("tab.payments"), path: "/shopkeeper/payments", icon: CreditCard },
    { name: t("nav.memberships"), shortName: t("tab.members"), path: "/shopkeeper/memberships", icon: Award },
    { name: t("nav.digitalKatha"), shortName: t("tab.katha"), path: "/shopkeeper/katha", icon: BookOpenCheck },
    { name: t("nav.referrals"), shortName: t("tab.referrals"), path: "/shopkeeper/referrals", icon: Gift },
    {
      name: t("nav.customerSupport"),
      shortName: t("tab.support"),
      path: "/shopkeeper/support",
      icon: Headphones,
      badge: openSupportCount,
    },
    { name: t("nav.shopProfile"), shortName: t("tab.shop"), path: "/shopkeeper/profile", icon: Settings },
    { name: t("nav.notifications"), shortName: t("tab.alerts"), path: "/shopkeeper/notifications", icon: Bell },
  ];

  const mobileTabs = navItems.slice(0, 5);

  const isRouteActive = (path: string) =>
    location.pathname === path || (path !== "/shopkeeper" && location.pathname.startsWith(path));

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)] bg-[#f7f6f2]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 bg-white border-r border-stone-200/85 p-4 flex-col gap-2 shrink-0">
        <div className="px-3.5 py-3 mb-2 rounded-2xl bg-[#151412] text-white flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-300/15 text-amber-300 flex items-center justify-center shrink-0">
            <Store size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.14em] text-amber-300 font-semibold">
              {t("shop.storeAdmin")}
            </p>
            <p
              className="text-sm font-semibold text-white truncate"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {t("shop.merchantConsole")}
            </p>
          </div>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Shopkeeper navigation">
          {navItems.map((item) => {
            const active = isRouteActive(item.path);
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                to={item.path}
                className={cn(
                  "flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap",
                  active
                    ? "bg-[#151412] text-white shadow-sm"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-950"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon size={17} className={active ? "text-amber-300" : "text-stone-400"} />
                  <span className="truncate">{item.name}</span>
                </span>
                {item.badge ? (
                  <span
                    className={cn(
                      "min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums",
                      active ? "bg-orange-600 text-white" : "bg-orange-100 text-orange-700"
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
          <Route path="/" element={<Overview />} />
          <Route path="/products" element={<Products />} />
          <Route path="/combos" element={<ShopkeeperCombos />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/payments" element={<PaymentHistory scope="shopkeeper" />} />
          <Route path="/memberships" element={<ShopkeeperMembershipsPanel />} />
          <Route path="/katha" element={<ShopkeeperKathaPanel />} />
          <Route path="/referrals" element={<ShopkeeperReferrals />} />
          <Route path="/support" element={<ShopkeeperSupportPanel />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/notifications" element={<NotificationsView />} />
        </Routes>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Store Admin Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-stone-200/90 h-16 px-1.5 flex items-center justify-around z-40 shadow-[0_-8px_24px_-12px_rgba(21,20,18,0.14)]"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = isRouteActive(tab.path);
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all min-w-[60px]",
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

function Overview() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const { t, formatCategory } = useI18n();
  const [products, setProducts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [shop, setShop] = useState<any>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [registeredCustomersCount, setRegisteredCustomersCount] = useState<number | null>(null);
  const [loadingCustomerCount, setLoadingCustomerCount] = useState(true);
  const [customerCountError, setCustomerCountError] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoadingCustomerCount(true);
    setCustomerCountError(false);

    let unsubMetric: (() => void) | null = null;
    let usingServerCount = false;

    const startLiveMetricListener = () => {
      unsubMetric = onSnapshot(
        doc(db, "platformMetrics", "registeredCustomers"),
        (snap) => {
          if (!active || usingServerCount) return;
          if (snap.exists()) {
            const raw = Number(snap.data()?.totalCustomers ?? 0);
            setRegisteredCustomersCount(Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0);
          } else {
            setRegisteredCustomersCount(0);
          }
          setCustomerCountError(false);
          setLoadingCustomerCount(false);
        },
        () => {
          if (!active || usingServerCount) return;
          setCustomerCountError(true);
          setLoadingCustomerCount(false);
        }
      );
    };

    void fetchServerRegisteredCustomersCount(user).then((res) => {
      if (!active) return;
      if (res.source === "server" && res.count !== null) {
        usingServerCount = true;
        setRegisteredCustomersCount(res.count);
        setCustomerCountError(false);
        setLoadingCustomerCount(false);
      } else {
        startLiveMetricListener();
      }
    });

    const unsubShop = onSnapshot(doc(db, "shops", user.uid), (snap) => {
      if (snap.exists()) setShop({ id: snap.id, ...snap.data() });
    });
    const unsubProducts = onSnapshot(
      query(collection(db, "products"), where("shopId", "==", user.uid), limit(100)),
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubOrders = onSnapshot(
      query(collection(db, "orders"), where("shopId", "==", user.uid), limit(100)),
      (snap) =>
        setOrders(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        )
    );
    return () => {
      active = false;
      if (unsubMetric) unsubMetric();
      unsubShop();
      unsubProducts();
      unsubOrders();
    };
  }, [user]);

  const deliveredRevenue = orders
    .filter((o) => o.status === "delivered")
    .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
  const totalSalesVolume = orders
    .filter((o) => o.status !== "cancelled" && o.status !== "rejected")
    .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
  const pendingOrders = orders.filter((o) => o.status === "pending").length;
  const deliveredOrders = orders.filter((o) => o.status === "delivered").length;
  const lowStockProducts = products.filter((p) => (p.inventoryCount ?? 0) <= 5);
  const inStockCount = products.filter((p) => (p.inventoryCount ?? 0) > 0).length;

  const quickRestock = async (product: any) => {
    await updateDoc(doc(db, "products", product.id), {
      inventoryCount: Number(product.inventoryCount || 0) + 10,
      updatedAt: serverTimestamp(),
    });
    showToast(`Added +10 stock to ${product.name}`);
  };

  const submitShopAvailability = async (nextIsOpen: boolean) => {
    if (!user || !shop || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const res = await updateShopAvailabilityStatus(user, {
        shopId: user.uid,
        isOpen: nextIsOpen,
        closedReason: "",
        closedMessage: "",
        expectedReopenAt: "",
      });
      await sendNotification({
        userId: user.uid,
        title: nextIsOpen ? "Shop Reopened for Orders" : "Shop Marked as CLOSED",
        message: nextIsOpen
          ? `${res.shopName || "Your shop"} is now OPEN and accepting new customer orders.`
          : `${res.shopName || "Your shop"} is now CLOSED. All products and combos show CLOSED until you reopen. Existing orders remain unaffected.`,
        type: "shop",
      });
      showToast(
        nextIsOpen
          ? "Shop is now OPEN — eligible products and combos are available again."
          : "Shop is now CLOSED — all your product and combo cards display CLOSED.",
        "info"
      );
    } catch (err: any) {
      showToast(err?.message || "Could not update shop availability.", "error");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const shopTitle = shop?.name || (profile?.name ? `${profile.name}'s Shop` : "Shop Overview");
  const shopAvailability = getShopAvailabilitySummary(shop, new Date(clockTick));
  const isShopOpen = shopAvailability.isOpen;

  return (
    <div className="space-y-6">
      {/* Refined Obsidian Merchant Command Card */}
      <section className="relative overflow-hidden rounded-[30px] bg-gradient-to-br from-[#1b1916] via-[#131210] to-[#0b0a09] text-white px-5 sm:px-8 py-6 sm:py-7 ring-1 ring-white/[0.09] shadow-[0_28px_64px_-24px_rgba(12,10,9,0.78)]">
        {/* Subtle Top Gilded Edge & Measured Ambient Glow */}
        <div
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/45 to-transparent"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -top-28 -right-24 w-72 h-72 rounded-full bg-amber-400/[0.11] blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-28 -left-20 w-64 h-64 rounded-full bg-orange-500/[0.08] blur-3xl"
          aria-hidden="true"
        />

        <div className="relative space-y-6">
          {/* Clean Top Status & Merchant Rail */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-4 border-b border-white/[0.08] text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 font-semibold tracking-wide whitespace-nowrap shrink-0",
                  isShopOpen ? "text-emerald-300" : "text-red-300"
                )}
              >
                {isShopOpen ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <span>{isShopOpen ? t("shop.openNow") : t("shop.closed")}</span>
              </span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-stone-300/95 font-medium whitespace-nowrap tabular-nums">
                <Clock size={13} className="text-amber-300/80 shrink-0" />
                <span>{shopAvailability.dailyHoursLabel}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {shop && !shop.isApproved ? (
                <span className="text-amber-300/95 font-medium whitespace-nowrap">
                  {t("shop.approvalPending")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium whitespace-nowrap">
                  <ShieldCheck size={14} className="shrink-0" />
                  <span>{t("shop.verifiedMerchant")}</span>
                </span>
              )}
            </div>
          </div>

          {/* Store Identity & Balanced Primary Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
            <div className="flex items-center gap-4 sm:gap-5 min-w-0">
              <div className="w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-[20px] overflow-hidden bg-white/[0.06] ring-1 ring-amber-300/35 shadow-[0_14px_30px_-10px_rgba(0,0,0,0.85)] flex items-center justify-center shrink-0">
                {shop?.logoUrl ? (
                  <img
                    src={shop.logoUrl}
                    alt={shopTitle}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Store size={28} className="text-amber-300" />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                {shop?.category && (
                  <p className="text-xs font-medium text-amber-300/85 tracking-wide truncate">
                    {formatCategory(shop.category)}
                  </p>
                )}
                <h1
                  className="text-[26px] sm:text-[34px] font-semibold tracking-tight leading-[1.12] text-white truncate"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {shopTitle}
                </h1>
                <p className="text-[13px] sm:text-sm text-stone-300/85 leading-relaxed">
                  {isShopOpen
                    ? t("shop.overviewHeroOpen")
                    : `${t("shop.overviewHeroClosed")}${
                        shopAvailability.expectedReopenLabel
                          ? ` · ${shopAvailability.expectedReopenLabel}`
                          : ""
                      }.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 sm:gap-3 w-full lg:w-auto shrink-0">
              {shop && (
                isShopOpen ? (
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => submitShopAvailability(false)}
                    className="min-h-[46px] px-4 sm:px-5 py-2.5 rounded-2xl text-[13px] font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 flex items-center justify-center gap-2 cursor-pointer bg-gradient-to-b from-red-500 to-red-600 hover:from-red-500 hover:to-red-500 text-white ring-1 ring-inset ring-white/15 shadow-[0_12px_24px_-10px_rgba(220,38,38,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50"
                  >
                    <XCircle size={15} />
                    <span>{updatingStatus ? t("shop.closing") : t("shop.closeShop")}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => submitShopAvailability(true)}
                    className="min-h-[46px] px-4 sm:px-5 py-2.5 rounded-2xl text-[13px] font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 flex items-center justify-center gap-2 cursor-pointer bg-gradient-to-b from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white ring-1 ring-inset ring-white/15 shadow-[0_12px_24px_-10px_rgba(16,185,129,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
                  >
                    <CheckCircle2 size={15} />
                    <span>{updatingStatus ? t("shop.reopening") : t("shop.reopenShop")}</span>
                  </button>
                )
              )}
              <Link
                to="/shopkeeper/products"
                className="min-h-[46px] px-4 sm:px-5 py-2.5 rounded-2xl bg-gradient-to-b from-amber-200 via-amber-300 to-amber-400 hover:from-amber-200 hover:to-amber-300 text-[#141210] text-[13px] font-bold ring-1 ring-inset ring-white/40 shadow-[0_12px_24px_-10px_rgba(251,191,36,0.45)] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <Plus size={16} strokeWidth={2.5} />
                <span>{t("shop.addProduct")}</span>
              </Link>
            </div>
          </div>

          {/* Aligned 3-Column Performance Bar */}
          <div className="pt-5 border-t border-white/[0.08] space-y-3">
            <div className="grid grid-cols-3 divide-x divide-white/[0.09]">
              <div className="min-w-0 pr-3 sm:pr-5">
                <p className="text-[11px] sm:text-xs font-medium text-stone-400 whitespace-nowrap truncate">
                  {t("shop.totalVolume")}
                </p>
                <p
                  className="text-xl sm:text-[28px] font-semibold tracking-tight leading-none text-amber-300 tabular-nums mt-2 truncate"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  ₹{totalSalesVolume.toLocaleString("en-IN")}
                </p>
              </div>
              <div className="min-w-0 px-3 sm:px-5">
                <p className="text-[11px] sm:text-xs font-medium text-stone-400 whitespace-nowrap truncate">
                  {t("tab.orders")}
                </p>
                <p
                  className="text-xl sm:text-[28px] font-semibold tracking-tight leading-none text-white tabular-nums mt-2"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {orders.length}
                </p>
              </div>
              <div className="min-w-0 pl-3 sm:pl-5">
                <p className="text-[11px] sm:text-xs font-medium text-stone-400 whitespace-nowrap truncate">
                  {t("shop.delivered")}
                </p>
                <p
                  className="text-xl sm:text-[28px] font-semibold tracking-tight leading-none text-emerald-400 tabular-nums mt-2"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {deliveredOrders}
                </p>
              </div>
            </div>

            {shopAvailability.statusUpdatedLabel && (
              <p className="text-[11px] text-stone-400/80 tabular-nums">
                {shopAvailability.statusUpdatedLabel}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Sculpted KPI Metric Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5">
        <StatCard
          label={t("shop.deliveredRevenue")}
          value={`₹${deliveredRevenue.toLocaleString("en-IN")}`}
          sub={t("shop.settledSales")}
          icon={IndianRupee}
          tone="emerald"
        />
        <StatCard
          label={t("shop.pendingOrders")}
          value={String(pendingOrders)}
          sub={pendingOrders > 0 ? t("shop.needsConfirmation") : t("shop.allCaughtUp")}
          icon={Clock}
          tone={pendingOrders > 0 ? "orange" : "neutral"}
        />
        <StatCard
          label={t("shop.activeProducts")}
          value={String(products.length)}
          sub={t("shop.inStockNow", { count: inStockCount })}
          icon={Package}
          tone="dark"
        />
        <StatCard
          label={t("shop.lowStockAlerts")}
          value={String(lowStockProducts.length)}
          sub={lowStockProducts.length > 0 ? t("shop.restockRecommended") : t("shop.stockHealthy")}
          icon={AlertTriangle}
          tone={lowStockProducts.length > 0 ? "danger" : "neutral"}
        />
      </div>

      {/* Platform-Wide Registered Customers Statistic (Shop Owner Only, Read-Only Aggregate) */}
      <div
        className="bg-white p-5 sm:p-6 rounded-[24px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        aria-live="polite"
      >
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0 shadow-sm">
            <Users size={22} />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-[13px] font-semibold text-stone-500 leading-tight">
              {t("shop.registeredCustomers")}
            </p>
            <p className="text-xs text-stone-400 mt-1">
              {customerCountError
                ? t("shop.registeredCustomersError")
                : registeredCustomersCount === 0
                ? t("shop.noCustomersYet")
                : t("shop.registeredCustomersDesc")}
            </p>
          </div>
        </div>
        <div className="sm:text-right pl-16 sm:pl-0 shrink-0">
          {loadingCustomerCount ? (
            <div
              className="h-9 w-24 rounded-xl bg-stone-100 animate-pulse sm:ml-auto"
              aria-label={t("common.loading")}
            />
          ) : (
            <p
              className={cn(
                "text-3xl sm:text-4xl font-bold tabular-nums leading-none",
                customerCountError ? "text-stone-400" : "text-stone-950"
              )}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {customerCountError
                ? "—"
                : Number(registeredCustomersCount ?? 0).toLocaleString("en-IN")}
            </p>
          )}
        </div>
      </div>

      {/* Quick Store Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: t("shop.catalogStock"),
            sub: `${products.length}`,
            to: "/shopkeeper/products",
            icon: Package,
          },
          {
            label: t("nav.customerOrders"),
            sub: `${pendingOrders} ${t("status.pending").toLowerCase()}`,
            to: "/shopkeeper/orders",
            icon: ShoppingBag,
          },
          {
            label: t("shop.paymentLedger"),
            sub: t("shop.upiReceiptsSub"),
            to: "/shopkeeper/payments",
            icon: CreditCard,
          },
          {
            label: t("shop.upiStoreSetup"),
            sub: t("shop.qrHoursSub"),
            to: "/shopkeeper/profile",
            icon: QrCode,
          },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              to={action.to}
              className="group bg-white rounded-2xl border border-stone-200/90 hover:border-stone-400 p-3.5 sm:p-4 flex items-center justify-between gap-2.5 transition-all shadow-[0_8px_24px_-18px_rgba(24,24,27,0.14)]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-stone-100 group-hover:bg-[#151412] text-stone-700 group-hover:text-amber-300 flex items-center justify-center shrink-0 transition-colors">
                  <Icon size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                    {action.label}
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">{action.sub}</p>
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

      {/* Live Orders & Low Stock Two-Column Folios */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Orders */}
        <section className="lg:col-span-7 bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
                <ShoppingBag size={16} />
              </div>
              <div className="min-w-0">
                <h2
                  className="text-base sm:text-lg font-semibold text-stone-900 truncate"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Recent Orders
                </h2>
                <p className="text-[11px] text-stone-500">Latest incoming village orders</p>
              </div>
            </div>
            <Link
              to="/shopkeeper/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:text-orange-700 whitespace-nowrap shrink-0"
            >
              <span>Manage all</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="p-5 sm:p-6">
            {orders.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
                  <ShoppingBag size={20} />
                </div>
                <p
                  className="text-base font-semibold text-stone-800"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  No orders received yet
                </p>
                <p className="text-xs text-stone-500 max-w-xs mx-auto">
                  Once customers place orders from your catalog, they will stream here live.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {orders.slice(0, 5).map((o) => {
                  const shortId = `#${String(o.id).slice(-6).toUpperCase()}`;
                  const statusColor =
                    o.status === "delivered"
                      ? "text-emerald-700"
                      : o.status === "cancelled" || o.status === "rejected"
                      ? "text-red-600"
                      : "text-orange-600";
                  return (
                    <div
                      key={o.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900 truncate">
                          <span className="font-mono text-xs text-stone-500 mr-2">{shortId}</span>
                          {o.items.map((i: any) => `${i.quantity}× ${i.name}`).join(", ")}
                        </p>
                        <p className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className={cn("font-semibold capitalize", statusColor)}>
                            {o.status}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{String(o.paymentMethod || "cod").toUpperCase()}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{o.paymentStatus || "pending"}</span>
                        </p>
                      </div>
                      <span
                        className="font-bold text-stone-950 text-base tabular-nums shrink-0"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        ₹{Number(o.totalAmount || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Low Stock Alert Panel */}
        <section className="lg:col-span-5 bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                  lowStockProducts.length > 0
                    ? "bg-amber-100 text-amber-700"
                    : "bg-emerald-50 text-emerald-700"
                )}
              >
                <AlertTriangle size={16} />
              </div>
              <div className="min-w-0">
                <h2
                  className="text-base sm:text-lg font-semibold text-stone-900 truncate"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Low Stock Items
                </h2>
                <p className="text-[11px] text-stone-500">Quick 1-tap inventory top-up</p>
              </div>
            </div>
            <Link
              to="/shopkeeper/products"
              className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:text-orange-700 whitespace-nowrap shrink-0"
            >
              <span>Inventory</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="p-5 sm:p-6">
            {lowStockProducts.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 size={20} />
                </div>
                <p
                  className="text-base font-semibold text-stone-800"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Inventory looks healthy
                </p>
                <p className="text-xs text-stone-500 max-w-xs mx-auto">
                  All products have comfortable stock levels for incoming village orders.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {lowStockProducts.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-900 truncate capitalize">
                        {p.name}
                      </p>
                      <p className="text-xs text-red-600 font-medium tabular-nums mt-0.5">
                        {p.inventoryCount === 0 ? "Out of stock" : `Only ${p.inventoryCount} left`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => quickRestock(p)}
                      className="px-3.5 py-2 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      +10 Stock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ size?: number }>;
  tone?: "emerald" | "orange" | "dark" | "danger" | "neutral";
}) {
  const medallionClass =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "orange"
      ? "bg-orange-50 text-orange-600"
      : tone === "danger"
      ? "bg-red-50 text-red-600"
      : tone === "dark"
      ? "bg-[#151412] text-amber-300"
      : "bg-stone-100 text-stone-600";

  const valueClass =
    tone === "danger"
      ? "text-red-600"
      : tone === "orange"
      ? "text-orange-600"
      : tone === "emerald"
      ? "text-emerald-700"
      : "text-stone-950";

  return (
    <div className="bg-white p-4 sm:p-5 rounded-[24px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] sm:text-xs font-semibold text-stone-500 leading-tight">{label}</p>
        <div
          className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center shrink-0",
            medallionClass
          )}
        >
          <Icon size={16} />
        </div>
      </div>
      <div>
        <p
          className={cn("text-2xl sm:text-3xl font-bold tabular-nums leading-none", valueClass)}
          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
        >
          {value}
        </p>
        <p className="text-[11px] text-stone-400 mt-1.5 truncate">{sub}</p>
      </div>
    </div>
  );
}

function Products() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [products, setProducts] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [stockFilter, setStockFilter] = useState<"all" | "in" | "low" | "out">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const productFileInputRef = React.useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    name: "",
    price: "",
    unit: "1 kg",
    inventoryCount: "",
    description: "",
    category: "Vegetables",
    imageUrl: "",
  });

  useEffect(() => {
    setImagePreviewFailed(false);
  }, [form.imageUrl]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "products"), where("shopId", "==", user.uid), limit(100));
    return onSnapshot(q, (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    });
  }, [user]);

  const inventoryStats = useMemo(() => {
    const total = products.length;
    const outOfStock = products.filter((p) => Number(p.inventoryCount ?? 0) === 0).length;
    const lowStock = products.filter((p) => {
      const count = Number(p.inventoryCount ?? 0);
      return count > 0 && count <= 5;
    }).length;
    const inStock = total - outOfStock;
    const categoriesCount = new Set(products.map((p) => p.category || "General")).size;
    return { total, inStock, lowStock, outOfStock, categoriesCount };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const count = Number(p.inventoryCount ?? 0);
      if (stockFilter === "in" && count <= 5) return false;
      if (stockFilter === "low" && (count === 0 || count > 5)) return false;
      if (stockFilter === "out" && count !== 0) return false;
      if (categoryFilter !== "All" && (p.category || "General") !== categoryFilter) return false;
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q) ||
        String(p.description || "").toLowerCase().includes(q) ||
        String(p.unit || "").toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, categoryFilter, stockFilter]);

  const openAdd = () => {
    setEditingId(null);
    setForm({
      name: "",
      price: "",
      unit: "1 kg",
      inventoryCount: "20",
      description: "",
      category: "Vegetables",
      imageUrl: "",
    });
    setModalOpen(true);
  };

  const openEdit = (p: any) => {
    setEditingId(p.id);
    setForm({
      name: p.name || "",
      price: String(p.price ?? ""),
      unit: p.unit || "",
      inventoryCount: String(p.inventoryCount ?? 0),
      description: p.description || "",
      category: p.category || "Vegetables",
      imageUrl: p.imageUrl || "",
    });
    setModalOpen(true);
  };

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingImage(true);
    try {
      const dataUrl = await compressShopUploadImage(file, {
        maxWidth: 640,
        maxHeight: 480,
      });
      setForm((prev) => ({ ...prev, imageUrl: dataUrl }));
      showToast("Product photo uploaded!");
    } catch (err: any) {
      showToast(err?.message || "Could not upload product image", "error");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const payload = {
      name: form.name.trim().slice(0, 140),
      price: Number(form.price) || 0,
      unit: form.unit.trim().slice(0, 40),
      inventoryCount: Math.max(0, Number(form.inventoryCount) || 0),
      description: form.description.trim().slice(0, 800),
      category: form.category.slice(0, 80),
      imageUrl: form.imageUrl.trim().slice(0, 150000),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, "products", editingId), payload);
        showToast("Product updated");
      } else {
        await addDoc(collection(db, "products"), {
          ...payload,
          shopId: user.uid,
          createdAt: serverTimestamp(),
        });
        showToast("Product added to catalog");
      }
      setModalOpen(false);
    } catch {
      showToast("Failed to save product", "error");
    }
  };

  const handleDelete = async (id: string, name: string) => {
    await deleteDoc(doc(db, "products", id));
    showToast(`Deleted ${name}`, "info");
  };

  const adjustStock = async (p: any, delta: number) => {
    const next = Math.max(0, Number(p.inventoryCount || 0) + delta);
    await updateDoc(doc(db, "products", p.id), {
      inventoryCount: next,
      updatedAt: serverTimestamp(),
    });
  };

  const [loadingStarter, setLoadingStarter] = useState(false);

  const handleLoadStarterProducts = async () => {
    if (!user || loadingStarter) return;
    setLoadingStarter(true);
    try {
      const existingNames = new Set(products.map((p) => (p.name || "").trim().toLowerCase()));
      const toCreate = STARTER_PRODUCTS.filter((p) => !existingNames.has(p.name.toLowerCase()));
      if (toCreate.length === 0) {
        showToast("Starter products are already in your catalog", "info");
        return;
      }
      await Promise.all(
        toCreate.map((item) =>
          addDoc(collection(db, "products"), {
            name: item.name,
            price: item.price,
            unit: item.unit,
            inventoryCount: item.inventoryCount,
            category: item.category,
            description: item.description,
            imageUrl: item.imageUrl,
            shopId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      showToast(`Added ${toCreate.length} products with photos!`);
    } catch {
      showToast("Could not add starter products", "error");
    } finally {
      setLoadingStarter(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Catalog Command Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
          style={{
            background: "var(--vm-glow-accent)",
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-400">
              <span className="text-amber-300 font-semibold">Store Inventory</span>
              <span aria-hidden="true">·</span>
              <span>Live Catalog Management</span>
            </div>
            <h1
              className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight text-balance"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Products &amp; Stock
            </h1>
            <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed">
              Manage pricing, high-resolution product photos, and live shelf quantities in real time.
            </p>
          </div>

          <div className="w-full lg:w-auto p-1.5 rounded-2xl bg-white/[0.05] border border-white/10 grid grid-cols-2 lg:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadStarterProducts}
              disabled={loadingStarter}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[44px] px-3 sm:px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/12 text-stone-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Package size={15} className="shrink-0" />
              <span className="sm:hidden">{loadingStarter ? "Adding..." : "Load Starter"}</span>
              <span className="hidden sm:inline">
                {loadingStarter ? "Adding..." : "Load Starter Products"}
              </span>
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[44px] px-3 sm:px-5 py-2.5 rounded-xl bg-amber-300 text-stone-950 hover:bg-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer shadow-sm"
            >
              <Plus size={16} className="shrink-0" />
              <span>Add Product</span>
            </button>
          </div>
        </div>

        {/* Live Inventory Summary Bar */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-3 gap-4 sm:gap-6">
          <div>
            <p className="text-[11px] font-medium text-stone-400">Listed Items</p>
            <p
              className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {inventoryStats.total}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">Available Stock</p>
            <p
              className="text-xl sm:text-2xl font-bold text-emerald-300 tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {inventoryStats.inStock}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">Low / Out of Stock</p>
            <p
              className={cn(
                "text-xl sm:text-2xl font-bold tabular-nums mt-0.5",
                inventoryStats.lowStock + inventoryStats.outOfStock > 0
                  ? "text-amber-300"
                  : "text-stone-300"
              )}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {inventoryStats.lowStock + inventoryStats.outOfStock}
            </p>
          </div>
        </div>
      </section>

      {/* Search & Filter Toolbar (visible when products exist) */}
      {products.length > 0 && (
        <section className="bg-white rounded-[22px] border-[1.5px] border-stone-200/95 p-3.5 sm:p-4 shadow-[0_12px_28px_-22px_rgba(24,24,27,0.16)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-0">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by product name, unit, or category..."
                className="w-full pl-9 pr-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm text-stone-900 transition-colors"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm font-medium text-stone-800 sm:w-44 cursor-pointer"
            >
              <option value="All">All Categories</option>
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-4 sm:flex items-center gap-1 p-1 bg-[#f3f1ec] rounded-xl border border-stone-200/80">
            {[
              { id: "all", label: "All" },
              { id: "in", label: "Healthy" },
              { id: "low", label: "Low" },
              { id: "out", label: "Out" },
            ].map((tab) => {
              const active = stockFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id as "all" | "in" | "low" | "out")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer",
                    active
                      ? "bg-[#151412] text-white shadow-xs"
                      : "text-stone-600 hover:text-stone-950"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty State vs Populated Product Cards */}
      {products.length === 0 ? (
        <section className="bg-white rounded-[26px] border-[1.5px] border-stone-300/90 shadow-[0_18px_40px_-24px_rgba(24,24,27,0.18)] overflow-hidden">
          <div className="p-8 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center mx-auto shadow-md">
              <Package size={24} />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2
                className="text-xl sm:text-2xl font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                No products listed yet
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 leading-relaxed">
                Add your first village grocery item manually, or load our curated starter catalog with ready-to-sell items and studio photos.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={openAdd}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#151412] text-white px-5 py-3 rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors cursor-pointer"
              >
                <Plus size={16} />
                <span>Add Your First Product</span>
              </button>
              <button
                type="button"
                onClick={handleLoadStarterProducts}
                disabled={loadingStarter}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#faf9f6] border-[1.5px] border-stone-300 text-stone-900 px-5 py-3 rounded-xl text-sm font-semibold hover:border-stone-900 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Package size={16} />
                <span>{loadingStarter ? "Loading Catalog..." : "Load Starter Catalog"}</span>
              </button>
            </div>
          </div>

          <div className="px-6 py-4 bg-[#faf9f6] border-t border-stone-200/85 grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
            {[
              { title: "Fresh Produce", note: "Vegetables, leafy greens & seasonal fruits" },
              { title: "Grains & Pulses", note: "Sona Masoori rice, dals & whole flours" },
              { title: "Dairy & Daily Needs", note: "Farm milk, spices & kitchen essentials" },
            ].map((item) => (
              <div
                key={item.title}
                className="px-4 py-3 rounded-2xl bg-white border border-stone-200/90"
              >
                <p className="text-xs font-semibold text-stone-900">{item.title}</p>
                <p className="text-[11px] text-stone-500 mt-0.5">{item.note}</p>
              </div>
            ))}
          </div>
        </section>
      ) : filteredProducts.length === 0 ? (
        <section className="bg-white rounded-[24px] border-[1.5px] border-stone-300/90 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
            <Search size={20} />
          </div>
          <h3
            className="text-lg font-bold text-stone-900"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            No matching products
          </h3>
          <p className="text-xs sm:text-sm text-stone-500">
            Try clearing your search term or switching the stock and category filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setCategoryFilter("All");
              setStockFilter("all");
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
          {filteredProducts.map((p) => {
            const stockCount = Number(p.inventoryCount ?? 0);
            const isOut = stockCount === 0;
            const isLow = stockCount > 0 && stockCount <= 5;
            const cardBorderClass = isOut
              ? "border-red-300/95 hover:border-red-500"
              : isLow
              ? "border-amber-300/95 hover:border-amber-500"
              : "border-stone-300/95 hover:border-stone-900";
            const stockTextClass = isOut
              ? "text-red-700"
              : isLow
              ? "text-amber-700"
              : "text-emerald-700";
            const stockLabel = isOut
              ? "Out of Stock"
              : isLow
              ? `Low Stock · ${stockCount} left`
              : `In Stock · ${stockCount} left`;

            return (
              <article
                key={p.id}
                className={cn(
                  "group bg-white rounded-[24px] border-[1.5px] ring-1 ring-stone-900/[0.03] shadow-[0_16px_36px_-24px_rgba(24,24,27,0.22)] hover:shadow-[0_20px_42px_-22px_rgba(24,24,27,0.28)] transition-all duration-200 overflow-hidden flex flex-col",
                  cardBorderClass
                )}
              >
                {/* Framed Product Media */}
                <div className="aspect-[4/3] bg-[#f4f2ec] relative overflow-hidden border-b border-stone-200/90">
                  <ProductImage src={p.imageUrl} alt={p.name} category={p.category} />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 via-black/15 to-transparent" />

                  <div className="absolute top-3 right-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="w-9 h-9 rounded-xl bg-white/95 backdrop-blur-xs border border-stone-300/90 text-stone-800 hover:bg-[#151412] hover:text-white hover:border-[#151412] flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                      aria-label={`Edit ${p.name}`}
                      title="Edit product"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id, p.name)}
                      className="w-9 h-9 rounded-xl bg-white/95 backdrop-blur-xs border border-stone-300/90 text-stone-600 hover:bg-red-600 hover:text-white hover:border-red-600 flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                      aria-label={`Delete ${p.name}`}
                      title="Delete product"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2 text-white">
                    <span className="text-[11px] font-semibold tracking-wide drop-shadow-xs truncate">
                      {p.category || "General"}
                      {p.unit ? ` · ${p.unit}` : ""}
                    </span>
                    <span className="text-[11px] font-mono text-white/90 drop-shadow-xs tabular-nums shrink-0">
                      #{String(p.id).slice(-4).toUpperCase()}
                    </span>
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <h3
                        className="font-bold text-lg text-stone-950 leading-snug capitalize line-clamp-1"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        {p.name}
                      </h3>
                      <div className="text-right shrink-0">
                        <span
                          className="text-xl font-bold text-stone-950 tabular-nums leading-none"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          ₹{Number(p.price || 0).toLocaleString("en-IN")}
                        </span>
                        {p.unit && (
                          <span className="block text-[10px] font-medium text-stone-500 mt-0.5">
                            per {p.unit}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-stone-500 leading-relaxed line-clamp-2 min-h-[2.25rem]">
                      {p.description || "Fresh village grocery essential available for local doorstep delivery."}
                    </p>
                  </div>

                  {/* Stock Health & Live Stepper */}
                  <div className="pt-3.5 border-t border-stone-200/85 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("text-xs font-semibold tabular-nums", stockTextClass)}>
                        {stockLabel}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => adjustStock(p, -1)}
                          disabled={stockCount === 0}
                          className="w-8 h-8 rounded-lg bg-[#faf9f6] border border-stone-300 text-stone-800 hover:bg-[#151412] hover:text-white hover:border-[#151412] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
                          aria-label={`Decrease stock for ${p.name}`}
                          title="Decrease stock by 1"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="min-w-[34px] text-center text-xs font-bold text-stone-900 tabular-nums">
                          {stockCount}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustStock(p, 5)}
                          className="px-2.5 h-8 rounded-lg bg-[#151412] text-white hover:bg-orange-600 text-xs font-semibold tabular-nums transition-colors cursor-pointer"
                          title="Add 5 stock"
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Framed Card Footer Bar */}
                <div className="px-4 py-2.5 bg-[#faf9f6] border-t border-stone-200/90 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white border border-stone-300 text-xs font-semibold text-stone-800 hover:border-stone-900 hover:text-stone-950 transition-colors cursor-pointer"
                  >
                    <Pencil size={13} />
                    <span>Edit Item</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id, p.name)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white border border-stone-200 text-xs font-semibold text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Remove</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 z-[120] overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[28px] border border-stone-300 w-full max-w-lg shadow-2xl my-auto overflow-hidden"
          >
            <div className="px-6 py-5 bg-[#151412] text-white flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold text-amber-300">
                  {editingId ? "Update Catalog Item" : "New Catalog Listing"}
                </p>
                <h2
                  className="text-xl sm:text-2xl font-bold text-white mt-0.5"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {editingId ? "Edit Product" : "Add New Product"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Product Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Sona Masoori Rice"
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm text-stone-900"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Price (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm tabular-nums"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Unit
                  </label>
                  <input
                    type="text"
                    placeholder="1 kg / 500 g"
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm tabular-nums"
                    value={form.inventoryCount}
                    onChange={(e) => setForm({ ...form, inventoryCount: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Category
                </label>
                <select
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-semibold text-stone-700">
                  Product Image (Upload, Choose Preset, or Paste URL)
                </label>

                {/* Direct Device Image Upload + Live Preview */}
                <div className="p-3.5 rounded-2xl bg-[#faf9f6] border-[1.5px] border-stone-300/90 flex items-center gap-3.5">
                  <div className="w-24 aspect-[4/3] rounded-xl border border-stone-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                    {form.imageUrl.trim() && !imagePreviewFailed ? (
                      <img
                        src={form.imageUrl.trim()}
                        alt={form.name || "Product preview"}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={() => setImagePreviewFailed(true)}
                      />
                    ) : (
                      <ImageIcon size={20} className="text-stone-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-semibold text-stone-800 leading-tight">
                      Upload Product Photo
                    </p>
                    <p className="text-[11px] text-stone-500 leading-snug">
                      JPG, PNG, or WebP from your device
                    </p>
                    <input
                      ref={productFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleProductImageUpload}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => productFileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload size={13} />
                        <span>
                          {uploadingImage
                            ? "Uploading..."
                            : form.imageUrl
                            ? "Change Photo"
                            : "Upload Image"}
                        </span>
                      </button>
                      {form.imageUrl && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, imageUrl: "" }))}
                          className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs font-semibold text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                        >
                          <Trash2 size={12} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-stone-500 mb-1.5">
                    Or pick a studio preset
                  </p>
                  <div className="grid grid-cols-4 gap-2 mb-2.5">
                    {PRODUCT_PHOTO_PRESETS.map((preset) => {
                      const selected = form.imageUrl === preset.url;
                      return (
                        <button
                          type="button"
                          key={preset.url}
                          onClick={() => setForm({ ...form, imageUrl: preset.url })}
                          className={cn(
                            "relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all cursor-pointer",
                            selected
                              ? "border-orange-600 ring-2 ring-orange-600/20"
                              : "border-stone-200 hover:border-stone-400"
                          )}
                          title={preset.label}
                        >
                          <img
                            src={preset.url}
                            alt={preset.label}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    placeholder={
                      form.imageUrl.startsWith("data:")
                        ? "Uploaded photo attached (paste a URL here to replace)"
                        : "Or paste custom image URL (https://...)"
                    }
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm"
                    value={form.imageUrl.startsWith("data:") ? "" : form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Description
                </label>
                <textarea
                  placeholder="Fresh farm-sourced quality details..."
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none h-24 text-sm"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 py-3 border-[1.5px] border-stone-300 rounded-xl text-sm font-semibold text-stone-700 hover:border-stone-900 hover:text-stone-950 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadingImage}
                  className="flex-1 py-3 bg-[#151412] text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {editingId ? "Save Changes" : "Add Product"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function Orders() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const focusedOrderId = (searchParams.get("orderId") || "").trim();
  const [orders, setOrders] = useState<any[]>([]);
  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string; utr?: string } | null>(null);
  const [rejectTargetOrder, setRejectTargetOrder] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [processingPaymentId, setProcessingPaymentId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusedOrderId || orders.length === 0) return;
    if (!orders.some((o) => o.id === focusedOrderId)) return;
    setFilter("all");
    setSearchQuery("");
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`shop-order-card-${focusedOrderId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [focusedOrderId, orders.length]);

  useEffect(() => {
    if (!user) {
      setOrders([]);
      return;
    }
    const q = query(collection(db, "orders"), where("shopId", "==", user.uid), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as any))
          .filter((o) => o.shopId === user.uid);
        setOrders(buildOrderQueue(docs, user.uid).orderedForAllTab);
      },
      () => {
        showToast("Could not sync live order queue. Please check your connection.", "error");
      }
    );
  }, [user?.uid]);

  const orderQueue = useMemo(
    () => buildOrderQueue(orders, user?.uid),
    [orders, user?.uid]
  );

  const orderStats = useMemo(() => {
    const total = orderQueue.fifoOrders.length;
    const pending = orderQueue.fifoOrders.filter((o) => o.status === "pending").length;
    const accepted = orderQueue.fifoOrders.filter((o) => o.status === "accepted").length;
    const shipped = orderQueue.fifoOrders.filter((o) => o.status === "shipped").length;
    const delivered = orderQueue.fifoOrders.filter((o) => o.status === "delivered").length;
    const cancelled = orderQueue.fifoOrders.filter(
      (o) => o.status === "cancelled" || o.status === "rejected"
    ).length;
    const activeTransit = accepted + shipped;
    return {
      total,
      pending,
      accepted,
      shipped,
      delivered,
      cancelled,
      activeTransit,
      activeQueue: orderQueue.activeOrders.length,
    };
  }, [orderQueue]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const baseList =
      filter === "all"
        ? orderQueue.orderedForAllTab
        : filter === "cancelled"
        ? orderQueue.historyOrders.filter(
            (o) => o.status === "cancelled" || o.status === "rejected"
          )
        : filter === "delivered"
        ? orderQueue.historyOrders.filter((o) => o.status === "delivered")
        : orderQueue.activeOrders.filter((o) => o.status === filter);

    if (!q) return baseList;
    return baseList.filter((o) => {
      const shortId = String(o.id || "").slice(-6).toLowerCase();
      const pos = orderQueue.queuePositionMap.get(String(o.id));
      const posText = pos ? `position #${pos} #${pos}` : "";
      const itemsText = Array.isArray(o.items)
        ? o.items.map((i: any) => i.name || "").join(" ").toLowerCase()
        : "";
      return (
        shortId.includes(q) ||
        posText.includes(q) ||
        String(o.customerName || "").toLowerCase().includes(q) ||
        String(o.customerPhone || "").toLowerCase().includes(q) ||
        String(o.address || "").toLowerCase().includes(q) ||
        String(o.transactionId || "").toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [orderQueue, filter, searchQuery]);

  const updateStatus = async (order: any, status: string) => {
    const updates: any = { status, updatedAt: serverTimestamp() };
    if (status === "delivered" && (order.paymentMethod === "cod" || order.paymentMethod === "wallet")) {
      updates.paymentStatus = "verified";
    }
    await updateDoc(doc(db, "orders", order.id), updates);
    triggerOrderPushEvent(user, "order_status_changed", order.id);

    await sendNotification({
      userId: order.customerId,
      title: `Order #${order.id.slice(-6)} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      message: `Your order of ₹${order.totalAmount} is now ${status}.`,
      type: "order",
      orderId: order.id,
    });
    showToast(`Order marked as ${status}`);

    // Automatically trigger two-sided referral rewards ONLY on verified delivered status (idempotent)
    if (status === "delivered" && user && !order.referralProcessed) {
      const refRes = await processReferralRewardOnDelivery({
        orderId: order.id,
        actorUser: user,
        actorRole: "shopkeeper",
      });
      if (refRes.rewarded) {
        showToast(refRes.message, "success");
      }
    }

    // Safely refund Smart Wallet portion if shopkeeper rejects an order paid via wallet
    if ((status === "rejected" || status === "cancelled") && user && Number(order.walletAmountUsed || 0) > 0) {
      const refundRes = await refundWalletForOrder({
        order,
        reason: `Order #${order.id.slice(-6).toUpperCase()} marked ${status} by shopkeeper`,
        actorUser: user,
        actorRole: "shopkeeper",
      });
      if (refundRes.refunded) {
        showToast(`₹${refundRes.amount} refunded back to customer's Smart Wallet.`, "success");
      }
    }
  };

  const syncLinkedPaymentDocs = async (
    orderId: string,
    updates: Record<string, any>
  ) => {
    if (!user) return;
    try {
      const pSnap = await getDocs(
        query(
          collection(db, "payments"),
          where("orderId", "==", orderId),
          where("shopId", "==", user.uid),
          limit(10)
        )
      );
      await Promise.all(
        pSnap.docs.map((pDoc) =>
          updateDoc(doc(db, "payments", pDoc.id), {
            ...updates,
            updatedAt: serverTimestamp(),
          })
        )
      );
    } catch {
      // Order update already succeeded; keep UI responsive
    }
  };

  const verifyPayment = async (order: any) => {
    setProcessingPaymentId(order.id);
    try {
      await updateDoc(doc(db, "orders", order.id), {
        paymentStatus: "verified",
        paymentVerificationStage: "verified",
        paymentRejectionReason: "",
        updatedAt: serverTimestamp(),
      });
      await syncLinkedPaymentDocs(order.id, {
        status: "verified",
        paymentVerificationStage: "verified",
        paymentRejectionReason: "",
      });
      triggerOrderPushEvent(user, "payment_verified", order.id);
      await sendNotification({
        userId: order.customerId,
        title: "Payment Verified",
        message: `Shopkeeper verified your payment of ₹${order.totalAmount} for Order #${order.id.slice(-6).toUpperCase()}.`,
        type: "payment",
        orderId: order.id,
      });
      if (order.status === "delivered" && user && !order.referralProcessed) {
        const refRes = await processReferralRewardOnDelivery({
          orderId: order.id,
          actorUser: user,
          actorRole: "shopkeeper",
        });
        if (refRes.rewarded) {
          showToast(refRes.message, "success");
        }
      }
      showToast("Payment verified!");
    } catch {
      showToast("Could not verify payment. Please try again.", "error");
    } finally {
      setProcessingPaymentId(null);
    }
  };

  const handleRejectPayment = async () => {
    if (!rejectTargetOrder) return;
    const cleanReason =
      rejectReason.trim() ||
      "Payment proof could not be verified. Please upload a valid payment screenshot or choose another payment method.";
    const order = rejectTargetOrder;
    setProcessingPaymentId(order.id);
    try {
      await updateDoc(doc(db, "orders", order.id), {
        paymentStatus: "failed",
        paymentVerificationStage: "rejected",
        paymentRejectionReason: cleanReason.slice(0, 380),
        updatedAt: serverTimestamp(),
      });
      await syncLinkedPaymentDocs(order.id, {
        status: "failed",
        paymentVerificationStage: "rejected",
        paymentRejectionReason: cleanReason.slice(0, 380),
      });
      triggerOrderPushEvent(user, "payment_rejected", order.id);
      await sendNotification({
        userId: order.customerId,
        title: "Payment Rejected — Action Needed",
        message: `Payment for Order #${order.id.slice(-6).toUpperCase()} was rejected. Reason: ${cleanReason.slice(0, 220)}. Please retry payment or switch payment method from My Orders.`,
        type: "payment",
        orderId: order.id,
      });
      setRejectTargetOrder(null);
      setRejectReason("");
      showToast("Payment rejected and customer notified.");
    } catch {
      showToast("Could not reject payment. Please try again.", "error");
    } finally {
      setProcessingPaymentId(null);
    }
  };

  const formatOrderTime = (ts: any) => {
    const secs = ts?.seconds;
    if (!secs) return "Just now";
    return new Date(secs * 1000).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const statusTabs = [
    { id: "all", label: "All", count: orderStats.total },
    { id: "pending", label: "Pending", count: orderStats.pending },
    { id: "accepted", label: "Accepted", count: orderStats.accepted },
    { id: "shipped", label: "Shipped", count: orderStats.shipped },
    { id: "delivered", label: "Delivered", count: orderStats.delivered },
    { id: "cancelled", label: "Cancelled", count: orderStats.cancelled },
  ];

  const getStageIndex = (status: string) => {
    if (status === "pending") return 0;
    if (status === "accepted") return 1;
    if (status === "shipped") return 2;
    if (status === "delivered") return 3;
    return -1;
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Order Fulfillment Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
          style={{
            background: "var(--vm-glow-accent)",
          }}
        />
        <div className="relative space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-400">
            <span className="text-amber-300 font-semibold">Order Fulfillment</span>
            <span aria-hidden="true">·</span>
            <span>FIFO Live Queue</span>
            {orderStats.activeQueue > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-200 tabular-nums">
                  {orderStats.activeQueue} in queue
                </span>
              </>
            )}
          </div>
          <h1
            className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight text-balance"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Customer Orders
          </h1>
          <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed">
            Accept incoming village orders, dispatch deliveries step by step, and verify customer UPI references.
          </p>
        </div>

        {/* Live Fulfillment Metrics Row */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <p className="text-[11px] font-medium text-stone-400">Total Orders</p>
            <p
              className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {orderStats.total}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">Awaiting Action</p>
            <p
              className={cn(
                "text-xl sm:text-2xl font-bold tabular-nums mt-0.5",
                orderStats.pending > 0 ? "text-amber-300" : "text-stone-300"
              )}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {orderStats.pending}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">In Progress</p>
            <p
              className="text-xl sm:text-2xl font-bold text-orange-300 tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {orderStats.activeTransit}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">Delivered</p>
            <p
              className="text-xl sm:text-2xl font-bold text-emerald-300 tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {orderStats.delivered}
            </p>
          </div>
        </div>
      </section>

      {/* Search & Unclipped Status Filters */}
      <section className="bg-white rounded-[22px] border-[1.5px] border-stone-200/95 p-3.5 sm:p-4 shadow-[0_12px_28px_-22px_rgba(24,24,27,0.16)] space-y-3">
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order #, customer name, phone, item, or UPI ref..."
            className="w-full pl-9 pr-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm text-stone-900 transition-colors"
          />
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {statusTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "px-2.5 py-2 rounded-xl text-xs font-semibold transition-all border whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer",
                  active
                    ? "bg-[#151412] text-white border-[#151412] shadow-xs"
                    : "bg-[#faf9f6] text-stone-600 border-stone-200/90 hover:border-stone-400 hover:text-stone-950"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    active ? "text-amber-300" : "text-stone-400"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Empty State vs Framed Order Cards */}
      {filtered.length === 0 ? (
        <section className="bg-white rounded-[26px] border-[1.5px] border-stone-300/90 shadow-[0_18px_40px_-24px_rgba(24,24,27,0.18)] p-8 sm:p-12 text-center space-y-3.5">
          <div className="w-14 h-14 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center mx-auto shadow-md">
            <ShoppingBag size={24} />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2
              className="text-xl sm:text-2xl font-bold text-stone-950"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {orders.length === 0 ? "No customer orders yet" : "No orders match this view"}
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 leading-relaxed">
              {orders.length === 0
                ? "When village customers place orders from your store catalog, they will appear here ready to accept and dispatch."
                : "Try switching back to All Orders or clearing your search query to view other customer orders."}
            </p>
          </div>
          {(filter !== "all" || searchQuery.trim() !== "") && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setSearchQuery("");
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] text-white text-xs sm:text-sm font-semibold hover:bg-orange-600 transition-colors cursor-pointer"
              >
                Show All Orders
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-5">
          {filtered.map((o) => {
            const shortId = `#${String(o.id || "").slice(-6).toUpperCase()}`;
            const itemCount = Array.isArray(o.items)
              ? o.items.reduce((sum: number, i: any) => sum + Number(i.quantity || 1), 0)
              : 0;
            const stageIndex = getStageIndex(o.status);
            const isCancelled = o.status === "cancelled" || o.status === "rejected";
            const isDelivered = o.status === "delivered";
            const isPending = o.status === "pending";
            const isPaymentVerified =
              o.paymentStatus === "verified" || o.paymentVerificationStage === "verified";
            const isPaymentRejected =
              o.paymentStatus === "failed" || o.paymentVerificationStage === "rejected";
            const hasQrProofPending =
              o.paymentMethod === "qr" &&
              !isPaymentVerified &&
              !isPaymentRejected &&
              (o.paymentVerificationStage === "pending_verification" ||
                o.paymentStatus === "paid" ||
                Boolean(o.paymentScreenshotUrl || o.transactionId || o.extractedUtr));
            const needsUpiVerify =
              !isPaymentVerified && (o.paymentStatus === "paid" || hasQrProofPending);

            const customerName = (o.customerName || "Village Customer").trim();
            const customerInitial = customerName.charAt(0).toUpperCase() || "C";

            const cardBorderClass = isCancelled
              ? "border-red-300/95 hover:border-red-500"
              : isDelivered
              ? "border-emerald-300/95 hover:border-emerald-600"
              : isPending
              ? "border-amber-300/95 hover:border-amber-500"
              : "border-stone-300/95 hover:border-stone-900";

            const statusColorClass = isDelivered
              ? "text-emerald-700"
              : isCancelled
              ? "text-red-700"
              : isPending
              ? "text-orange-700"
              : "text-amber-700";

            const statusLabel =
              o.status === "pending"
                ? "Order Placed"
                : o.status === "accepted"
                ? "Accepted"
                : o.status === "shipped"
                ? "Out for Delivery"
                : o.status === "delivered"
                ? "Delivered"
                : o.status === "rejected"
                ? "Declined"
                : "Cancelled";

            const paymentStatusColorClass = isPaymentVerified
              ? "text-emerald-700"
              : isPaymentRejected
              ? "text-red-700"
              : hasQrProofPending || o.paymentStatus === "paid"
              ? "text-blue-700"
              : "text-amber-700";

            const paymentStatusLabel = isPaymentVerified
              ? "Verified"
              : isPaymentRejected
              ? "Rejected"
              : hasQrProofPending
              ? "Pending Verify"
              : o.paymentStatus === "paid"
              ? "Paid · Verify"
              : "Pending";

            const paymentMethodName =
              o.paymentMethod === "online"
                ? "Online Payment"
                : o.paymentMethod === "qr"
                ? "Shop UPI QR"
                : o.paymentMethod === "later"
                ? "Pay Later"
                : "Cash on Delivery";

            const hasActionButtons =
              o.status === "pending" ||
              o.status === "accepted" ||
              o.status === "shipped" ||
              needsUpiVerify;

            const isFocusedOrder = Boolean(focusedOrderId && o.id === focusedOrderId);
            const queuePosition = orderQueue.queuePositionMap.get(String(o.id)) ?? null;
            const isNextInQueue = Boolean(
              queuePosition === 1 && orderQueue.nextOrderId === String(o.id)
            );

            return (
              <article
                id={`shop-order-card-${o.id}`}
                key={o.id}
                className={cn(
                  "bg-white rounded-[26px] border-[1.5px] ring-1 ring-stone-900/[0.04] shadow-[0_18px_40px_-24px_rgba(21,20,18,0.28)] hover:shadow-[0_22px_46px_-22px_rgba(21,20,18,0.34)] transition-all duration-200 overflow-hidden",
                  isFocusedOrder
                    ? "border-orange-500 ring-2 ring-orange-500/45"
                    : isNextInQueue
                    ? "border-orange-500/90 ring-2 ring-amber-300/35"
                    : cardBorderClass
                )}
              >
                {/* Obsidian Executive Card Header */}
                <div className="px-5 py-4 bg-[#151412] text-white flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-white/10 ring-1 ring-amber-300/30 text-amber-300 flex items-center justify-center font-bold text-base shrink-0">
                      {customerInitial}
                    </div>
                    <div className="min-w-0">
                      {queuePosition !== null && (
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-[0.08em] tabular-nums",
                              isNextInQueue
                                ? "bg-amber-300 text-[#151412]"
                                : "bg-white/12 text-amber-200 ring-1 ring-white/15"
                            )}
                          >
                            <ListOrdered size={11} className="shrink-0" />
                            <span>POSITION #{queuePosition}</span>
                          </span>
                          {isNextInQueue && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-[0.08em] bg-orange-600 text-white">
                              Next in Queue
                            </span>
                          )}
                        </div>
                      )}
                      <h3
                        className="text-base sm:text-lg font-bold text-white capitalize truncate leading-tight"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        {customerName}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-stone-300/90 mt-1">
                        <span className="font-mono font-bold text-amber-300 tracking-tight">
                          {shortId}
                        </span>
                        <span className="text-white/25" aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatOrderTime(o.createdAt)}</span>
                        <span className="text-white/25" aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {itemCount} {itemCount === 1 ? "item" : "items"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-2">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-400">
                      {o.paymentStatus === "verified" || o.paymentStatus === "paid"
                        ? "Amount Paid"
                        : "Order Total"}
                    </p>
                    <p
                      className="text-2xl sm:text-[26px] font-bold text-white tabular-nums leading-none mt-1"
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      ₹{Number(o.totalAmount || 0).toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>

                {/* Highlighted 3-Column Key Info Strip: Order ID | Payment Status | Delivery Status */}
                <div className="grid grid-cols-3 divide-x divide-stone-200/85 border-b border-stone-200/90 bg-[#faf9f6] text-left">
                  <div className="px-3.5 sm:px-5 py-3">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500">
                      Order ID
                    </p>
                    <p className="text-xs sm:text-sm font-mono font-bold text-stone-950 mt-0.5 truncate">
                      {shortId}
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      {stageIndex >= 0 ? `Stage ${stageIndex + 1} of 4` : "Order Closed"}
                    </p>
                  </div>

                  <div className="px-3.5 sm:px-5 py-3">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500">
                      Payment Status
                    </p>
                    <p
                      className={cn(
                        "text-xs sm:text-sm font-bold mt-0.5 inline-flex items-center gap-1 max-w-full",
                        paymentStatusColorClass
                      )}
                    >
                      {o.paymentStatus === "verified" ? (
                        <CheckCircle2 size={13} className="shrink-0" />
                      ) : o.paymentStatus === "paid" ? (
                        <ShieldCheck size={13} className="shrink-0" />
                      ) : (
                        <Clock size={13} className="shrink-0" />
                      )}
                      <span className="truncate">{paymentStatusLabel}</span>
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      {paymentMethodName}
                    </p>
                  </div>

                  <div className="px-3.5 sm:px-5 py-3">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500">
                      Delivery Status
                    </p>
                    <p
                      className={cn(
                        "text-xs sm:text-sm font-bold mt-0.5 inline-flex items-center gap-1 max-w-full",
                        statusColorClass
                      )}
                    >
                      {isDelivered ? (
                        <CheckCircle2 size={13} className="shrink-0" />
                      ) : o.status === "shipped" ? (
                        <Truck size={13} className="shrink-0" />
                      ) : isCancelled ? (
                        <X size={13} className="shrink-0" />
                      ) : (
                        <Clock size={13} className="shrink-0" />
                      )}
                      <span className="truncate">{statusLabel}</span>
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      {isPending
                        ? "Needs review"
                        : o.status === "accepted"
                        ? "Packing order"
                        : o.status === "shipped"
                        ? "On the way"
                        : isDelivered
                        ? "Completed"
                        : "Cancelled"}
                    </p>
                  </div>
                </div>

                {/* Main Card Body */}
                <div className="p-5 space-y-4 bg-white">
                  {/* Itemized Basket Ledger */}
                  <div className="divide-y divide-stone-100">
                    {(o.items || []).map((item: any, idx: number) => {
                      const qty = Number(item.quantity || 1);
                      const unitPrice = Number(item.price || 0);
                      const lineTotal = unitPrice * qty;
                      return (
                        <div
                          key={`${o.id}-item-${idx}`}
                          className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {item.imageUrl ? (
                              <div className="w-12 h-12 rounded-xl border border-stone-200 bg-[#f4f2ec] overflow-hidden shrink-0">
                                <ProductImage
                                  src={item.imageUrl}
                                  alt={item.name || "Ordered product"}
                                  category={item.category}
                                />
                              </div>
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-[#faf9f6] border border-stone-200/90 text-stone-900 flex items-center justify-center font-mono font-bold text-xs tabular-nums shrink-0">
                                {qty}×
                              </div>
                            )}
                            <div className="min-w-0">
                              {item.isCombo && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 mb-0.5 rounded-full bg-orange-600 text-white text-[10px] font-bold">
                                  COMBO · {item.discountPercentage || 0}% OFF
                                </span>
                              )}
                              <p
                                className="font-bold text-sm sm:text-base text-stone-950 capitalize truncate leading-snug"
                                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                              >
                                {item.name}
                              </p>
                              <p className="text-xs text-stone-500 tabular-nums mt-0.5">
                                Qty {qty}
                                {item.price !== undefined
                                  ? ` × ₹${unitPrice.toLocaleString("en-IN")}`
                                  : ""}
                                {item.isCombo && Number(item.originalPrice || 0) > unitPrice && (
                                  <span className="ml-1.5 line-through text-stone-400">
                                    ₹{Number(item.originalPrice).toLocaleString("en-IN")}
                                  </span>
                                )}
                              </p>
                              {item.isCombo && Array.isArray(item.comboItems) && item.comboItems.length > 0 && (
                                <p className="text-[11px] text-stone-500 mt-1 break-words">
                                  Combo items:{" "}
                                  {item.comboItems
                                    .map((ci: any) => `${Number(ci.quantity || 1) * qty}× ${ci.name}`)
                                    .join(", ")}
                                </p>
                              )}
                            </div>
                          </div>

                          {item.price !== undefined && (
                            <span
                              className="text-base sm:text-lg font-bold text-stone-950 tabular-nums shrink-0"
                              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                            >
                              ₹{lineTotal.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Clean Hairline-Separated Delivery & Contact Details */}
                  {(o.address ||
                    o.customerPhone ||
                    o.note ||
                    o.transactionId ||
                    o.extractedUtr ||
                    o.paymentScreenshotUrl ||
                    o.isSuspicious ||
                    o.paymentRejectionReason) && (
                    <div className="pt-3.5 border-t border-stone-200/80 space-y-2.5 text-xs">
                      {o.address && (
                        <div className="flex items-start gap-2.5">
                          <MapPin size={14} className="text-orange-600 shrink-0 mt-0.5" />
                          <p className="text-stone-600 leading-relaxed min-w-0">
                            <span className="font-semibold text-stone-900">Delivering to: </span>
                            <span className="text-stone-700">{o.address}</span>
                          </p>
                        </div>
                      )}

                      {o.customerPhone && (
                        <div className="flex items-center gap-2.5">
                          <Phone size={13} className="text-stone-400 shrink-0" />
                          <p className="text-stone-600">
                            <span className="font-semibold text-stone-900">Contact: </span>
                            <span className="font-medium text-stone-800 tabular-nums">
                              {o.customerPhone}
                            </span>
                          </p>
                        </div>
                      )}

                      {o.note && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/75 border border-amber-200/85 text-amber-950">
                          <span className="font-semibold text-amber-800">Delivery Note: </span>
                          <span>{o.note}</span>
                        </div>
                      )}

                      {o.isSuspicious && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-900 flex items-start gap-2">
                          <AlertTriangle size={15} className="text-red-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="font-bold text-red-800">Suspicious Payment Alert</p>
                            <p className="text-red-700 mt-0.5 leading-snug">
                              {o.suspiciousReason || "Flagged for manual verification before approving."}
                            </p>
                          </div>
                        </div>
                      )}

                      {(o.transactionId || o.extractedUtr || o.paymentScreenshotUrl) && (
                        <div className="p-3.5 rounded-xl bg-blue-50/65 border border-blue-200/85 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-blue-900">
                                  UPI Reference (UTR)
                                </span>
                                {o.ocrPaymentApp && (
                                  <span className="text-[10px] font-semibold text-blue-700 bg-white/80 border border-blue-200 px-1.5 py-0.5 rounded">
                                    {o.ocrPaymentApp}
                                  </span>
                                )}
                              </div>
                              <p className="font-mono font-bold text-blue-950 tabular-nums break-all">
                                {o.transactionId || o.extractedUtr || "Not extracted"}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-700 pt-0.5">
                                <span>
                                  Order:{" "}
                                  <strong className="tabular-nums text-stone-950">
                                    ₹{Number(o.totalAmount || 0).toLocaleString("en-IN")}
                                  </strong>
                                </span>
                                {typeof o.extractedAmount === "number" && (
                                  <span>
                                    Screenshot:{" "}
                                    <strong
                                      className={cn(
                                        "tabular-nums",
                                        o.amountMatchStatus === "matched"
                                          ? "text-emerald-700"
                                          : o.amountMatchStatus === "mismatch"
                                          ? "text-red-700"
                                          : "text-stone-900"
                                      )}
                                    >
                                      ₹{Number(o.extractedAmount).toLocaleString("en-IN")}
                                    </strong>
                                    {o.amountMatchStatus === "matched"
                                      ? " (Matched)"
                                      : o.amountMatchStatus === "mismatch"
                                      ? " (Mismatch)"
                                      : ""}
                                  </span>
                                )}
                              </div>
                            </div>

                            {o.paymentScreenshotUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxImage({
                                    src: o.paymentScreenshotUrl,
                                    title: `Payment Proof · ${shortId}`,
                                    utr: o.transactionId || o.extractedUtr,
                                  })
                                }
                                className="group relative w-16 h-16 rounded-xl overflow-hidden border border-blue-300 bg-white shrink-0 shadow-xs cursor-pointer"
                                title="View full payment screenshot"
                              >
                                <img
                                  src={o.paymentScreenshotUrl}
                                  alt="Customer payment screenshot"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                />
                                <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                  <Eye size={16} />
                                </span>
                              </button>
                            )}
                          </div>

                          {o.paymentScreenshotUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  src: o.paymentScreenshotUrl,
                                  title: `Payment Proof · ${shortId}`,
                                  utr: o.transactionId || o.extractedUtr,
                                })
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 hover:text-blue-950 cursor-pointer"
                            >
                              <Eye size={13} />
                              View Full Payment Screenshot
                            </button>
                          )}
                        </div>
                      )}

                      {isPaymentRejected && o.paymentRejectionReason && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-red-50/80 border border-red-200 text-red-900">
                          <span className="font-semibold text-red-800">Rejection Reason: </span>
                          <span>{o.paymentRejectionReason}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Live Delivery Progress Bar */}
                  {stageIndex >= 0 && (
                    <div className="pt-3.5 border-t border-stone-200/80 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-stone-900">Live Delivery Progress</span>
                        <span className={cn("font-semibold", statusColorClass)}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {["Placed", "Accepted", "Shipped", "Delivered"].map((stepLabel, idx) => {
                          const completed = idx <= stageIndex;
                          return (
                            <div key={stepLabel} className="space-y-1.5">
                              <div
                                className={cn(
                                  "h-1.5 rounded-full transition-colors",
                                  completed
                                    ? isDelivered
                                      ? "bg-emerald-600"
                                      : "bg-orange-600"
                                    : "bg-stone-200"
                                )}
                              />
                              <p
                                className={cn(
                                  "text-[11px] font-semibold truncate",
                                  completed ? "text-stone-900" : "text-stone-400"
                                )}
                              >
                                {stepLabel}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Dedicated Framed Action Button Bar */}
                <div className="px-5 py-4 bg-[#faf9f6] border-t border-stone-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-stone-600 flex items-center gap-1.5">
                    <Clock size={13} className="text-stone-400 shrink-0" />
                    <span>
                      {isPending
                        ? "Confirm order to begin packing"
                        : o.status === "accepted"
                        ? "Ready to mark out for delivery"
                        : o.status === "shipped"
                        ? "Out for village doorstep delivery"
                        : isDelivered
                        ? "Order completed & delivered"
                        : "Order closed"}
                    </span>
                  </div>

                  {hasActionButtons && (
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full sm:w-auto">
                      {o.status === "pending" && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateStatus(o, "rejected")}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-white border-[1.5px] border-red-200 text-red-700 rounded-xl text-xs sm:text-sm font-semibold hover:bg-red-50 hover:border-red-400 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <X size={15} />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => updateStatus(o, "accepted")}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2.5 bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold hover:bg-emerald-800 transition-colors shadow-sm whitespace-nowrap cursor-pointer"
                          >
                            <Check size={15} />
                            <span>Accept Order</span>
                          </button>
                        </>
                      )}

                      {o.status === "accepted" && (
                        <button
                          type="button"
                          onClick={() => updateStatus(o, "shipped")}
                          className={cn(
                            "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2.5 bg-[#151412] text-white rounded-xl text-xs sm:text-sm font-semibold hover:bg-orange-600 transition-colors shadow-sm whitespace-nowrap cursor-pointer",
                            !needsUpiVerify && "col-span-2"
                          )}
                        >
                          <Truck size={15} />
                          <span>Mark Shipped</span>
                        </button>
                      )}

                      {o.status === "shipped" && (
                        <button
                          type="button"
                          onClick={() => updateStatus(o, "delivered")}
                          className={cn(
                            "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2.5 bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold hover:bg-emerald-800 transition-colors shadow-sm whitespace-nowrap cursor-pointer",
                            !needsUpiVerify && "col-span-2"
                          )}
                        >
                          <CheckCircle2 size={15} />
                          <span>Mark Delivered</span>
                        </button>
                      )}

                      {needsUpiVerify && (
                        <>
                          <button
                            type="button"
                            disabled={processingPaymentId === o.id}
                            onClick={() => verifyPayment(o)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors shadow-sm whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <ShieldCheck size={15} />
                            <span>
                              {processingPaymentId === o.id ? "Saving..." : "Approve Payment"}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={processingPaymentId === o.id}
                            onClick={() => {
                              setRejectTargetOrder(o);
                              setRejectReason("");
                            }}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 bg-white border-[1.5px] border-red-200 text-red-700 rounded-xl text-xs sm:text-sm font-semibold hover:bg-red-50 hover:border-red-400 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <XCircle size={15} />
                            <span>Reject Payment</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full-Screen Payment Screenshot Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-xs z-[130] flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl border border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#151412] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{lightboxImage.title}</p>
                {lightboxImage.utr && (
                  <p className="text-xs font-mono text-amber-300 mt-0.5 truncate">
                    UTR: {lightboxImage.utr}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-2 rounded-xl text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close screenshot preview"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 bg-stone-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={lightboxImage.src}
                alt="Customer uploaded payment screenshot"
                className="max-w-full max-h-[68vh] rounded-xl object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* Reject Payment With Reason Modal */}
      {rejectTargetOrder && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[130] flex items-center justify-center p-4"
          onClick={() => setRejectTargetOrder(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 bg-[#151412] text-white flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-amber-300 font-semibold">Payment Verification</p>
                <h3
                  className="text-lg font-bold mt-0.5"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Reject Payment #{String(rejectTargetOrder.id).slice(-6).toUpperCase()}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRejectTargetOrder(null)}
                className="p-2 rounded-xl text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close reject modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-stone-600 leading-relaxed">
                Select or enter a clear reason for rejecting this payment. The customer will be notified and allowed to re-upload proof or switch payment method.
              </p>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "Payment not received in shop bank account",
                  "Screenshot amount does not match order total",
                  "UTR reference is invalid or unclear",
                  "Duplicate or reused payment screenshot",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors text-left cursor-pointer",
                      rejectReason === preset
                        ? "bg-red-50 border-red-400 text-red-800"
                        : "bg-stone-50 border-stone-200 text-stone-700 hover:border-stone-400"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1.5">
                  Rejection Reason
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Explain why the payment proof is being rejected..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:border-red-500 text-xs outline-none resize-none"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectTargetOrder(null)}
                  className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={processingPaymentId === rejectTargetOrder.id}
                  onClick={handleRejectPayment}
                  className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {processingPaymentId === rejectTargetOrder.id
                    ? "Rejecting..."
                    : "Confirm Rejection"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const SHOP_CATEGORIES = [
  "General Store",
  "Vegetables & Fruits",
  "Grains & Kirana",
  "Dairy & Bakery",
  "Spices & Organic",
  "Village Supermart",
];

function compressShopUploadImage(
  file: File,
  options: { maxWidth: number; maxHeight: number; preserveSharpness?: boolean }
): Promise<string> {
  const allowed = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  const maxRawBytes = 10 * 1024 * 1024;
  const maxDataUrlChars = 138000;

  return new Promise((resolve, reject) => {
    if (!allowed.has(file.type)) {
      reject(new Error("Please upload a JPG, PNG, or WebP image."));
      return;
    }
    if (file.size > maxRawBytes) {
      reject(new Error("Image is too large. Please select a file under 10 MB."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        try {
          const scale = Math.min(
            1,
            options.maxWidth / img.width,
            options.maxHeight / img.height
          );
          const targetW = Math.max(1, Math.round(img.width * scale));
          const targetH = Math.max(1, Math.round(img.height * scale));

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("Browser could not process this image."));
            return;
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, targetW, targetH);

          let dataUrl = options.preserveSharpness
            ? canvas.toDataURL("image/png")
            : canvas.toDataURL("image/jpeg", 0.85);

          if (dataUrl.length > maxDataUrlChars) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          }
          if (dataUrl.length > maxDataUrlChars) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.68);
          }
          if (dataUrl.length > maxDataUrlChars) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.54);
          }
          if (dataUrl.length > maxDataUrlChars) {
            reject(new Error("Image is still too large after compression. Try a smaller photo."));
            return;
          }

          resolve(dataUrl);
        } catch {
          reject(new Error("Failed to optimize the uploaded image."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function Profile() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [shop, setShop] = useState<any>(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    address: "",
    phone: "",
    category: "General Store",
    logoUrl: "",
    upiId: "",
    upiQrUrl: "",
  });
  const [saving, setSaving] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [qrPreviewFailed, setQrPreviewFailed] = useState(false);
  const [coverPreviewFailed, setCoverPreviewFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const qrFileInputRef = React.useRef<HTMLInputElement>(null);
  const coverFileInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQrPreviewFailed(false);
  }, [form.upiQrUrl]);

  useEffect(() => {
    setCoverPreviewFailed(false);
  }, [form.logoUrl]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, "shops", user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setShop(data);
          setForm({
            name: data.name || "",
            description: data.description || "",
            address: data.address || "",
            phone: data.phone || "",
            category: data.category || "General Store",
            logoUrl: data.logoUrl || "",
            upiId: data.upiId || "",
            upiQrUrl: data.upiQrUrl || "",
          });
        } else {
          setShop({ isApproved: false, name: `${user.email?.split("@")[0] || "My"}'s Shop` });
        }
        setLoaded(true);
      },
      () => {
        setShop({ isApproved: false, name: `${user.email?.split("@")[0] || "My"}'s Shop` });
        setLoaded(true);
      }
    );
  }, [user]);

  const handleQrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingQr(true);
    try {
      const dataUrl = await compressShopUploadImage(file, {
        maxWidth: 460,
        maxHeight: 460,
        preserveSharpness: true,
      });
      setForm((prev) => ({ ...prev, upiQrUrl: dataUrl }));
      showToast("UPI QR image ready — tap Save Shop Details to publish");
    } catch (err: any) {
      showToast(err?.message || "Could not upload UPI QR image", "error");
    } finally {
      setUploadingQr(false);
    }
  };

  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingCover(true);
    try {
      const dataUrl = await compressShopUploadImage(file, {
        maxWidth: 720,
        maxHeight: 480,
      });
      setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      showToast("Shop cover photo ready — tap Save Shop Details to publish");
    } catch (err: any) {
      showToast(err?.message || "Could not upload cover photo", "error");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, "shops", user.uid),
        {
          ownerUid: user.uid,
          isApproved: Boolean(shop?.isApproved),
          name: form.name.trim().slice(0, 120),
          description: form.description.trim().slice(0, 600),
          address: form.address.trim().slice(0, 300),
          phone: form.phone.trim().slice(0, 24),
          category: (form.category || "General Store").trim().slice(0, 80),
          upiId: form.upiId.trim().slice(0, 120),
          upiQrUrl: form.upiQrUrl.trim().slice(0, 150000),
          logoUrl: form.logoUrl.trim().slice(0, 150000),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await sendNotification({
        userId: user.uid,
        title: "Shop Profile Updated",
        message: `${form.name.trim() || "Your shop"} storefront details${
          form.upiId.trim() || form.upiQrUrl.trim() ? " and UPI payment setup" : ""
        } have been saved.`,
        type: "shop",
      });
      showToast("Shop profile saved!");
    } catch {
      showToast("Could not update shop profile", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!loaded && !shop) {
    return (
      <div className="py-12 text-center text-sm text-stone-500">
        Loading shop profile...
      </div>
    );
  }

  const hasCoverPreview = Boolean(form.logoUrl.trim()) && !coverPreviewFailed;
  const hasQrPreview = Boolean(form.upiQrUrl.trim()) && !qrPreviewFailed;
  const isUpiReady = Boolean(form.upiId.trim() || form.upiQrUrl.trim());

  return (
    <div className="max-w-4xl space-y-6">
      {/* Obsidian Storefront Profile Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.65)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
          style={{
            background: "var(--vm-glow-accent)",
          }}
        />
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white/10 border border-white/15 overflow-hidden flex items-center justify-center shrink-0">
              {hasCoverPreview ? (
                <img
                  src={form.logoUrl.trim()}
                  alt={form.name || "Shop cover"}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={() => setCoverPreviewFailed(true)}
                />
              ) : (
                <Store size={24} className="text-amber-300" />
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-400">
                <span>Storefront Profile</span>
                <span aria-hidden="true">·</span>
                <span
                  className={cn(
                    "font-semibold",
                    shop?.isApproved ? "text-emerald-300" : "text-amber-300"
                  )}
                >
                  {shop?.isApproved ? "Verified Store" : "Awaiting Admin Approval"}
                </span>
              </div>
              <h1
                className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight truncate"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {form.name.trim() || "Shop Profile"}
              </h1>
              <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed max-w-xl">
                Configure your storefront details, cover photo, and direct UPI QR code for village orders.
              </p>
            </div>
          </div>
        </div>

        {/* Storefront Readiness Summary */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-3 gap-4 sm:gap-6">
          <div>
            <p className="text-[11px] font-medium text-stone-400">Approval</p>
            <p
              className={cn(
                "text-sm sm:text-base font-bold mt-0.5 truncate",
                shop?.isApproved ? "text-emerald-300" : "text-amber-300"
              )}
            >
              {shop?.isApproved ? "Verified" : "Pending Review"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">UPI Checkout</p>
            <p
              className={cn(
                "text-sm sm:text-base font-bold mt-0.5 truncate",
                isUpiReady ? "text-emerald-300" : "text-stone-300"
              )}
            >
              {isUpiReady ? "Ready" : "Not Configured"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-400">Cover Photo</p>
            <p
              className={cn(
                "text-sm sm:text-base font-bold mt-0.5 truncate",
                hasCoverPreview ? "text-emerald-300" : "text-stone-300"
              )}
            >
              {hasCoverPreview ? "Active" : "Default"}
            </p>
          </div>
        </div>
      </section>

      <form onSubmit={handleUpdate} className="space-y-6">
        {/* Section 1: Store Identity & Contact */}
        <section className="bg-white rounded-[24px] border-[1.5px] border-stone-300/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.18)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-200/90 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
              <Store size={16} />
            </div>
            <div>
              <h2
                className="text-base sm:text-lg font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Storefront Details
              </h2>
              <p className="text-[11px] text-stone-500">
                Displayed to village customers when browsing your shop
              </p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Shop Name
                </label>
                <input
                  type="text"
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm text-stone-900 transition-colors"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Sri Lakshmi Village Mart"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Contact Phone
                </label>
                <input
                  type="tel"
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm text-stone-900 tabular-nums transition-colors"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Store Category
                </label>
                <select
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm text-stone-900 transition-colors"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {SHOP_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Village Address / Landmark
                </label>
                <input
                  type="text"
                  className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm text-stone-900 transition-colors"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Main Bazaar Road, Near Bus Stand"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-stone-700">
                  Shop Description
                </label>
                <span className="text-[11px] text-stone-400 tabular-nums">
                  {form.description.length}/600
                </span>
              </div>
              <textarea
                maxLength={600}
                className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none h-24 text-sm text-stone-900 transition-colors"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Fresh groceries, grains, and daily village essentials delivered to your doorstep."
              />
            </div>
          </div>
        </section>

        {/* Section 2: UPI Payment & QR Code Upload */}
        <section className="bg-white rounded-[24px] border-[1.5px] border-stone-300/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.18)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-200/90 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <QrCode size={17} />
            </div>
            <div>
              <h2
                className="text-base sm:text-lg font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                UPI Payment &amp; QR Code
              </h2>
              <p className="text-[11px] text-stone-500">
                Upload your PhonePe, GPay, or Paytm QR code or paste an image URL
              </p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                UPI ID (VPA)
              </label>
              <input
                type="text"
                className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-sm font-mono text-stone-900 transition-colors"
                value={form.upiId}
                onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                placeholder="myshop@upi"
              />
            </div>

            <div className="pt-4 border-t border-stone-200/85 grid grid-cols-1 sm:grid-cols-[176px_1fr] gap-5 items-start">
              {/* Live QR Preview Box */}
              <div className="mx-auto sm:mx-0 w-44 h-44 rounded-2xl border-[1.5px] border-stone-300 bg-[#faf9f6] overflow-hidden flex flex-col items-center justify-center p-2.5 text-center">
                {hasQrPreview ? (
                  <img
                    src={form.upiQrUrl.trim()}
                    alt="Shop UPI QR Code"
                    className="w-full h-full object-contain rounded-lg bg-white"
                    referrerPolicy="no-referrer"
                    onError={() => setQrPreviewFailed(true)}
                  />
                ) : (
                  <div className="space-y-1.5 text-stone-400 px-2">
                    <QrCode size={32} className="mx-auto text-stone-400" />
                    <p className="text-[11px] font-semibold text-stone-600">No QR uploaded</p>
                    <p className="text-[10px] text-stone-400 leading-snug">
                      Customers scan this at checkout
                    </p>
                  </div>
                )}
              </div>

              {/* Upload Controls & URL Input */}
              <div className="space-y-3.5 min-w-0">
                <div>
                  <p className="text-xs font-semibold text-stone-800">Upload UPI QR Image</p>
                  <p className="text-[11px] text-stone-500 mt-0.5 leading-relaxed">
                    Choose a clear screenshot or photo of your merchant QR code (PNG, JPG, or WebP).
                  </p>
                </div>

                <input
                  ref={qrFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleQrFileChange}
                  className="hidden"
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={uploadingQr}
                    onClick={() => qrFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload size={14} />
                    <span>
                      {uploadingQr
                        ? "Processing QR..."
                        : form.upiQrUrl
                        ? "Change QR Image"
                        : "Upload UPI QR"}
                    </span>
                  </button>

                  {form.upiQrUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, upiQrUrl: "" }))}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border-[1.5px] border-stone-300 text-xs font-semibold text-stone-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1.5">
                    Or Paste UPI QR Image URL
                  </label>
                  <input
                    type="text"
                    className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm text-stone-900 transition-colors"
                    value={form.upiQrUrl.startsWith("data:") ? "" : form.upiQrUrl}
                    onChange={(e) => setForm({ ...form, upiQrUrl: e.target.value })}
                    placeholder={
                      form.upiQrUrl.startsWith("data:")
                        ? "Uploaded QR image attached (paste a URL here to replace)"
                        : "https://example.com/my-upi-qr.png"
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Shop Cover Photo Upload */}
        <section className="bg-white rounded-[24px] border-[1.5px] border-stone-300/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.18)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-200/90 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <ImageIcon size={17} />
            </div>
            <div>
              <h2
                className="text-base sm:text-lg font-bold text-stone-950"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Shop Cover Photo
              </h2>
              <p className="text-[11px] text-stone-500">
                Optional banner photo shown on your store card in the village marketplace
              </p>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Live Storefront Cover Preview */}
            <div className="relative aspect-[16/7] sm:aspect-[16/6] rounded-2xl border-[1.5px] border-stone-300 bg-[#f4f2ec] overflow-hidden flex items-center justify-center">
              {hasCoverPreview ? (
                <>
                  <img
                    src={form.logoUrl.trim()}
                    alt={form.name || "Shop cover photo preview"}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={() => setCoverPreviewFailed(true)}
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 text-white">
                    <p
                      className="text-base sm:text-lg font-bold leading-tight truncate drop-shadow-xs"
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      {form.name.trim() || "Your Shop Name"}
                    </p>
                    <p className="text-[11px] text-white/85 truncate mt-0.5">
                      {form.address.trim() || form.category || "Village Marketplace"}
                    </p>
                  </div>
                </>
              ) : (
                <div className="text-center space-y-1.5 px-4">
                  <div className="w-11 h-11 rounded-2xl bg-white border border-stone-200 text-stone-400 flex items-center justify-center mx-auto">
                    <ImageIcon size={20} />
                  </div>
                  <p className="text-xs font-semibold text-stone-700">No cover photo uploaded yet</p>
                  <p className="text-[11px] text-stone-500">
                    Upload a storefront photo to make your shop stand out to customers
                  </p>
                </div>
              )}
            </div>

            <input
              ref={coverFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleCoverFileChange}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload size={14} />
                <span>
                  {uploadingCover
                    ? "Processing Photo..."
                    : form.logoUrl
                    ? "Change Cover Photo"
                    : "Upload Cover Photo"}
                </span>
              </button>

              {form.logoUrl && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, logoUrl: "" }))}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border-[1.5px] border-stone-300 text-xs font-semibold text-stone-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-stone-600 mb-1.5">
                Or Paste Shop Cover Photo URL (optional)
              </label>
              <input
                type="text"
                className="w-full px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-300 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm text-stone-900 transition-colors"
                value={form.logoUrl.startsWith("data:") ? "" : form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                placeholder={
                  form.logoUrl.startsWith("data:")
                    ? "Uploaded cover photo attached (paste a URL here to replace)"
                    : "https://example.com/shop-front.jpg"
                }
              />
            </div>
          </div>
        </section>

        {/* Dedicated Save Bar */}
        <section className="bg-[#faf9f6] rounded-[22px] border-[1.5px] border-stone-300/90 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs sm:text-sm font-semibold text-stone-900">
              Publish Storefront Updates
            </p>
            <p className="text-[11px] text-stone-500">
              Saved details, UPI QR code, and cover photo update immediately for customers.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving || uploadingQr || uploadingCover}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 bg-[#151412] text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 size={16} />
            <span>{saving ? "Saving Details..." : "Save Shop Details"}</span>
          </button>
        </section>
      </form>
    </div>
  );
}
