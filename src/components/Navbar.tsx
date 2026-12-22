import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { collection, query, where, onSnapshot, limit, doc } from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { useAuth } from "../lib/AuthContext";
import { auth, db } from "../lib/firebase";
import {
  LocalNotifMeta,
  NOTIFICATIONS_UPDATED_EVENT,
  readLocalNotifMeta,
} from "../lib/notificationMeta";
import UserAvatar from "./UserAvatar";
import { unregisterCurrentDevicePush, usePWAInstall } from "../lib/pushNotificationService";
import { getShopAvailabilitySummary } from "../lib/shopAvailabilityService";
import { useI18n } from "../i18n/I18nContext";
import { LANGUAGE_OPTIONS } from "../i18n/types";
import { useTheme } from "../theme/ThemeContext";
import { useToast } from "../lib/ToastContext";
import {
  Menu,
  X,
  Store,
  ShoppingCart,
  Bell,
  LogOut,
  User,
  Home,
  Heart,
  ClipboardList,
  LayoutDashboard,
  Package,
  ShoppingBag,
  Settings,
  Users,
  ShieldCheck,
  Tags,
  BarChart3,
  LogIn,
  UserPlus,
  CreditCard,
  ChevronRight,
  Gift,
  Wallet,
  Layers,
  Award,
  BookOpenCheck,
  Headphones,
  Download,
  CheckCircle2,
  Share,
  PlusSquare,
  MoreVertical,
  Globe,
  Palette,
} from "lucide-react";

export default function Navbar() {
  const { user, profile, role } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const { themeId, themes, setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const [storedNotifs, setStoredNotifs] = useState<any[]>([]);
  const [derivedOrders, setDerivedOrders] = useState<any[]>([]);
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [myShop, setMyShop] = useState<any>(null);
  const [allShops, setAllShops] = useState<any[]>([]);
  const [localMeta, setLocalMeta] = useState<LocalNotifMeta>({ readIds: [], dismissedIds: [] });
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  // Close drawer and install guide on route change
  useEffect(() => {
    setMenuOpen(false);
    setInstallGuideOpen(false);
  }, [location.pathname]);

  // Close drawer or install guide on Escape
  useEffect(() => {
    if (!menuOpen && !installGuideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setInstallGuideOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, installGuideOpen]);

  const handleInstallAppClick = async () => {
    if (isInstalled) return;
    if (canInstall) {
      const accepted = await promptInstall();
      if (accepted) {
        setJustInstalled(true);
        setMenuOpen(false);
      }
      return;
    }
    setMenuOpen(false);
    setInstallGuideOpen(true);
  };

  useEffect(() => {
    const syncCart = () => {
      try {
        const items = JSON.parse(localStorage.getItem("cart") || "[]");
        const count = items.reduce((sum: number, item: any) => sum + (item.quantity || 1), 0);
        setCartCount(count);
      } catch {
        setCartCount(0);
      }
    };
    syncCart();
    window.addEventListener("storage", syncCart);
    window.addEventListener("cart-updated", syncCart);
    return () => {
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("cart-updated", syncCart);
    };
  }, [location.pathname]);

  // Sync local read/dismissed notification state
  useEffect(() => {
    if (!user) {
      setLocalMeta({ readIds: [], dismissedIds: [] });
      return;
    }
    const syncMeta = () => setLocalMeta(readLocalNotifMeta(user.uid));
    syncMeta();
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, syncMeta);
    window.addEventListener("storage", syncMeta);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, syncMeta);
      window.removeEventListener("storage", syncMeta);
    };
  }, [user?.uid]);

  // Subscribe to Firestore notifications for signed-in user
  useEffect(() => {
    if (!user) {
      setStoredNotifs([]);
      return;
    }
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      limit(150)
    );
    return onSnapshot(
      q,
      (snap) => setStoredNotifs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setStoredNotifs([])
    );
  }, [user?.uid]);

  // Subscribe to live operational feeds so the Bell badge always matches NotificationsView
  useEffect(() => {
    if (!user || !role) {
      setDerivedOrders([]);
      setShopProducts([]);
      setMyShop(null);
      setAllShops([]);
      return;
    }

    const unsubs: Array<() => void> = [];

    const ordersQuery =
      role === "admin"
        ? query(collection(db, "orders"), limit(60))
        : query(
            collection(db, "orders"),
            where(role === "shopkeeper" ? "shopId" : "customerId", "==", user.uid),
            limit(60)
          );
    unsubs.push(
      onSnapshot(
        ordersQuery,
        (snap) => setDerivedOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setDerivedOrders([])
      )
    );

    if (role === "shopkeeper") {
      unsubs.push(
        onSnapshot(
          query(collection(db, "products"), where("shopId", "==", user.uid), limit(100)),
          (snap) => setShopProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          () => setShopProducts([])
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, "shops", user.uid),
          (snap) => setMyShop(snap.exists() ? { id: snap.id, ...snap.data() } : null),
          () => setMyShop(null)
        )
      );
    } else {
      setShopProducts([]);
      setMyShop(null);
    }

    if (role === "admin") {
      unsubs.push(
        onSnapshot(
          query(collection(db, "shops"), limit(60)),
          (snap) => setAllShops(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
          () => setAllShops([])
        )
      );
    } else {
      setAllShops([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user?.uid, role]);

  const unreadCount = useMemo(() => {
    if (!user) return 0;
    const storedUnread = storedNotifs.filter((n) => n.isRead !== true).length;
    const coveredOrderIds = new Set(
      storedNotifs.map((n) => n.orderId).filter(Boolean) as string[]
    );
    const derivedIds: string[] = [];

    derivedOrders
      .filter((o) => !coveredOrderIds.has(o.id))
      .forEach((o) => derivedIds.push(`order_activity_${o.id}`));

    if (role === "shopkeeper") {
      if (myShop && !myShop.isApproved) {
        derivedIds.push(`shop_pending_approval_${myShop.id}`);
      }
      if (myShop && !myShop.upiId && !myShop.upiQrUrl) {
        derivedIds.push(`shop_setup_upi_${myShop.id}`);
      }
      shopProducts
        .filter((p) => Number(p.inventoryCount ?? 0) <= 5)
        .slice(0, 8)
        .forEach((p) => {
          const count = Number(p.inventoryCount ?? 0);
          derivedIds.push(`low_stock_${p.id}_${count === 0 ? "out" : "low"}`);
        });
    }

    if (role === "admin") {
      allShops
        .filter((s) => !s.isApproved)
        .forEach((s) => derivedIds.push(`admin_shop_approval_${s.id}`));
    }

    const derivedUnread = derivedIds.filter(
      (id) => !localMeta.dismissedIds.includes(id) && !localMeta.readIds.includes(id)
    ).length;

    return storedUnread + derivedUnread;
  }, [user, role, storedNotifs, derivedOrders, shopProducts, myShop, allShops, localMeta]);

  // Reflect live unread alert count in the browser tab title so new alerts are noticeable across tabs
  useEffect(() => {
    const baseTitle = document.title.replace(/^\(\d+\+?\)\s*/, "");
    if (unreadCount > 0) {
      document.title = `(${unreadCount > 99 ? "99+" : unreadCount}) ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }
  }, [unreadCount]);

  const handleLogout = async () => {
    setMenuOpen(false);
    try {
      await unregisterCurrentDevicePush(user);
    } catch {
      // Never block sign-out
    }
    await auth.signOut();
    navigate("/");
  };

  type DrawerItem = {
    label: string;
    to: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    badge?: number;
  };
  type DrawerSection = {
    title: string;
    items: DrawerItem[];
  };

  const drawerSections: DrawerSection[] = !user
    ? [
        {
          title: t("nav.section.quickAccess"),
          items: [
            { label: t("nav.home"), to: "/", icon: Home },
            { label: t("nav.signIn"), to: "/login", icon: LogIn },
            { label: t("nav.createAccount"), to: "/signup", icon: UserPlus },
          ],
        },
      ]
    : role === "customer"
    ? [
        {
          title: t("nav.section.shopExplore"),
          items: [
            { label: t("nav.shopMarket"), to: "/customer", icon: Home },
            { label: t("nav.comboOffers"), to: "/customer/combos", icon: Layers },
            { label: t("nav.savedItems"), to: "/customer/saved", icon: Heart },
            { label: t("nav.shoppingCart"), to: "/customer/cart", icon: ShoppingCart, badge: cartCount },
          ],
        },
        {
          title: t("nav.section.ordersAccount"),
          items: [
            { label: t("nav.myOrders"), to: "/customer/orders", icon: ClipboardList },
            { label: t("nav.myDigitalKatha"), to: "/customer/katha", icon: BookOpenCheck },
            { label: t("nav.paymentHistory"), to: "/customer/payments", icon: CreditCard },
            { label: t("nav.memberships"), to: "/customer/memberships", icon: Award },
            { label: t("nav.referEarn"), to: "/customer/referrals", icon: Gift },
          ],
        },
        {
          title: t("nav.section.helpProfile"),
          items: [
            { label: t("nav.customerSupport"), to: "/customer/support", icon: Headphones },
            { label: t("nav.notifications"), to: "/customer/notifications", icon: Bell, badge: unreadCount },
            { label: t("nav.myProfile"), to: "/customer/profile", icon: User },
          ],
        },
      ]
    : role === "shopkeeper"
    ? [
        {
          title: t("nav.section.storefront"),
          items: [
            { label: t("nav.overview"), to: "/shopkeeper", icon: LayoutDashboard },
            { label: t("nav.products"), to: "/shopkeeper/products", icon: Package },
            { label: t("nav.comboOffers"), to: "/shopkeeper/combos", icon: Layers },
            { label: t("nav.customerOrders"), to: "/shopkeeper/orders", icon: ShoppingBag },
          ],
        },
        {
          title: t("nav.section.businessFinance"),
          items: [
            { label: t("nav.digitalKatha"), to: "/shopkeeper/katha", icon: BookOpenCheck },
            { label: t("nav.payments"), to: "/shopkeeper/payments", icon: CreditCard },
            { label: t("nav.memberships"), to: "/shopkeeper/memberships", icon: Award },
            { label: t("nav.referrals"), to: "/shopkeeper/referrals", icon: Gift },
          ],
        },
        {
          title: t("nav.section.manageSupport"),
          items: [
            { label: t("nav.customerSupport"), to: "/shopkeeper/support", icon: Headphones },
            { label: t("nav.notifications"), to: "/shopkeeper/notifications", icon: Bell, badge: unreadCount },
            { label: t("nav.shopProfile"), to: "/shopkeeper/profile", icon: Settings },
          ],
        },
      ]
    : [
        {
          title: t("nav.section.management"),
          items: [
            { label: t("nav.users"), to: "/admin", icon: Users },
            { label: t("nav.shopApprovals"), to: "/admin/shops", icon: ShieldCheck },
            { label: t("nav.categories"), to: "/admin/categories", icon: Tags },
            { label: t("nav.memberships"), to: "/admin/memberships", icon: Award },
          ],
        },
        {
          title: t("nav.section.financeReports"),
          items: [
            { label: t("nav.digitalKatha"), to: "/admin/katha", icon: BookOpenCheck },
            { label: t("nav.payments"), to: "/admin/payments", icon: CreditCard },
            { label: t("nav.walletsReferrals"), to: "/admin/wallets", icon: Wallet },
            { label: t("nav.analytics"), to: "/admin/analytics", icon: BarChart3 },
          ],
        },
        {
          title: t("nav.section.system"),
          items: [
            { label: t("nav.customerSupport"), to: "/admin/support", icon: Headphones },
            { label: t("nav.notifications"), to: "/admin/notifications", icon: Bell, badge: unreadCount },
          ],
        },
      ];

  const myShopSummary = role === "shopkeeper" && myShop ? getShopAvailabilitySummary(myShop) : null;
  const pendingApprovalsCount = useMemo(
    () => (role === "admin" ? allShops.filter((s) => !s.isApproved).length : 0),
    [role, allShops]
  );

  const notificationsPath = user ? `/${role || "customer"}/notifications` : "/login";
  const cartPath = user
    ? role === "shopkeeper"
      ? "/shopkeeper/orders"
      : role === "admin"
      ? "/admin/analytics"
      : "/customer/cart"
    : "/login";

  return (
    <>
      <header className="bg-white/95 backdrop-blur border-b border-zinc-200/80 px-4 md:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-50">
        {/* Left: Side Menu Toggle + Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="w-10 h-10 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-800 flex items-center justify-center transition-colors shrink-0"
            aria-label={menuOpen ? t("nav.closeMenu") : t("nav.openMenu")}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

          <Link
            to="/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
            onClick={() => setMenuOpen(false)}
          >
            <div className="w-9 h-9 bg-orange-600 rounded-xl flex items-center justify-center text-white shrink-0">
              <Store size={19} />
            </div>
            <span
              className="text-xl font-bold tracking-tight text-zinc-900"
              style={{ fontFamily: "var(--font-display)" }}
            >
              VillageMart
            </span>
          </Link>
        </div>

        {/* Right: Bell + Cart when logged in; Sign In when logged out */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <>
              <Link
                to={notificationsPath}
                className="relative w-10 h-10 rounded-xl hover:bg-zinc-100 text-zinc-800 hover:text-orange-600 flex items-center justify-center transition-colors"
                aria-label={t("nav.notifications")}
              >
                <Bell size={20} />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 bg-zinc-900 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </Link>

              {role === "customer" && (
                <Link
                  to={cartPath}
                  className="relative w-10 h-10 rounded-xl hover:bg-zinc-100 text-zinc-800 hover:text-orange-600 flex items-center justify-center transition-colors"
                  aria-label={t("nav.shoppingCart")}
                >
                  <ShoppingCart size={20} />
                  {cartCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 bg-orange-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                      {cartCount}
                    </span>
                  )}
                </Link>
              )}
            </>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn size={14} />
              <span>{t("nav.signIn")}</span>
            </Link>
          )}
        </div>
      </header>

      {/* Slide-Over Side Navigation Bar */}
      <AnimatePresence>
        {menuOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMenuOpen(false)}
              className="fixed inset-0 bg-[#151412]/60 backdrop-blur-sm z-[60]"
            />

            {/* Sidebar Drawer */}
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="fixed top-0 left-0 bottom-0 w-[308px] sm:w-[330px] max-w-[88vw] bg-[#faf9f6] border-r border-stone-300/80 rounded-r-[28px] z-[70] flex flex-col shadow-[0_32px_80px_-18px_rgba(21,20,18,0.58)] overflow-hidden"
              aria-label={t("nav.openMenu")}
            >
              {/* Obsidian Brand & Account Canopy */}
              <div className="relative bg-[#151412] text-white px-5 pt-5 pb-4 shrink-0 overflow-hidden">
                <div
                  className="pointer-events-none absolute -top-16 -right-14 w-48 h-48 rounded-full bg-amber-400/16 blur-3xl"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute -bottom-20 -left-14 w-44 h-44 rounded-full bg-orange-600/18 blur-3xl"
                  aria-hidden="true"
                />

                {/* Top Brand + Close Row */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                  <Link
                    to="/"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 whitespace-nowrap group"
                  >
                    <div className="w-9 h-9 bg-gradient-to-br from-orange-500 to-orange-700 rounded-xl flex items-center justify-center text-white shadow-md shadow-orange-600/30 ring-1 ring-white/20 group-hover:scale-[1.04] transition-transform">
                      <Store size={18} />
                    </div>
                    <div>
                      <span
                        className="block text-[17px] font-bold tracking-tight text-white leading-none"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        VillageMart
                      </span>
                      <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-300/90 mt-0.5">
                        {!user
                          ? t("nav.localMarketplace")
                          : role === "shopkeeper"
                          ? t("nav.storeWorkspace")
                          : role === "admin"
                          ? t("nav.platformConsole")
                          : t("nav.customerSpace")}
                      </span>
                    </div>
                  </Link>

                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/20 border border-white/15 text-stone-200 hover:text-white flex items-center justify-center transition-all hover:rotate-90 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                    aria-label={t("nav.closeMenu")}
                  >
                    <X size={17} />
                  </button>
                </div>

                {/* Signed-In Glass Identity Card or Guest Welcome */}
                {user ? (
                  <div className="relative z-10 mt-4 space-y-2.5">
                    <Link
                      to={
                        role === "shopkeeper"
                          ? "/shopkeeper/profile"
                          : role === "admin"
                          ? "/admin"
                          : "/customer/profile"
                      }
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/12 p-3 transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          src={profile?.photoUrl}
                          alt={profile?.name || "Profile photo"}
                          iconSize={19}
                          className="w-11 h-11 rounded-xl bg-white/10 text-amber-300 ring-2 ring-amber-300/40 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <p
                              className="font-bold text-[15px] text-white capitalize truncate leading-tight group-hover:text-amber-200 transition-colors"
                              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                            >
                              {role === "shopkeeper" && myShop?.name
                                ? myShop.name
                                : profile?.name || user.email?.split("@")[0]}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                            {myShopSummary ? (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                                  myShopSummary.isClosed ? "text-rose-300" : "text-emerald-300"
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    myShopSummary.isClosed ? "bg-rose-400" : "bg-emerald-400"
                                  }`}
                                />
                                <span>{myShopSummary.isClosed ? t("nav.shopClosed") : t("nav.shopOpen")}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-amber-300 truncate">
                                {role === "admin"
                                  ? t("nav.superAdmin")
                                  : role === "shopkeeper"
                                  ? t("nav.shopOwner")
                                  : t("nav.customerAccount")}
                              </span>
                            )}
                          </div>
                          {user.email && (
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {user.email}
                            </p>
                          )}
                        </div>
                      </div>
                      <ChevronRight
                        size={15}
                        className="text-zinc-500 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all shrink-0"
                      />
                    </Link>

                    {/* Live Quick-Access Stat Tiles */}
                    <div className="grid grid-cols-2 gap-2">
                      {role === "customer" ? (
                        <Link
                          to="/customer/cart"
                          onClick={() => setMenuOpen(false)}
                          className="rounded-xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 px-3 py-2 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              {t("nav.cart")}
                            </p>
                            <p className="text-xs font-bold text-white tabular-nums mt-0.5 truncate">
                              {cartCount} {cartCount === 1 ? t("common.item") : t("common.items")}
                            </p>
                          </div>
                          <ShoppingCart size={15} className="text-amber-300 shrink-0" />
                        </Link>
                      ) : role === "shopkeeper" ? (
                        <Link
                          to="/shopkeeper/products"
                          onClick={() => setMenuOpen(false)}
                          className="rounded-xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 px-3 py-2 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              {t("nav.catalog")}
                            </p>
                            <p className="text-xs font-bold text-white tabular-nums mt-0.5 truncate">
                              {shopProducts.length}{" "}
                              {shopProducts.length === 1 ? t("common.item") : t("common.items")}
                            </p>
                          </div>
                          <Package size={15} className="text-amber-300 shrink-0" />
                        </Link>
                      ) : (
                        <Link
                          to="/admin/shops"
                          onClick={() => setMenuOpen(false)}
                          className="rounded-xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 px-3 py-2 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              {t("nav.pending")}
                            </p>
                            <p className="text-xs font-bold text-white tabular-nums mt-0.5 truncate">
                              {pendingApprovalsCount} {t("common.shops")}
                            </p>
                          </div>
                          <ShieldCheck size={15} className="text-amber-300 shrink-0" />
                        </Link>
                      )}

                      <Link
                        to={notificationsPath}
                        onClick={() => setMenuOpen(false)}
                        className="rounded-xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 px-3 py-2 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            {t("nav.alerts")}
                          </p>
                          <p
                            className={`text-xs font-bold tabular-nums mt-0.5 truncate ${
                              unreadCount > 0 ? "text-amber-300" : "text-white"
                            }`}
                          >
                            {unreadCount} {t("common.unread")}
                          </p>
                        </div>
                        <Bell
                          size={15}
                          className={`shrink-0 ${
                            unreadCount > 0 ? "text-orange-400" : "text-zinc-400"
                          }`}
                        />
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="relative z-10 mt-4 pt-4 border-t border-white/12">
                    <p
                      className="text-base font-bold text-white leading-snug"
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      {t("nav.welcomeTitle")}
                    </p>
                    <p className="text-xs text-stone-300 mt-1 leading-relaxed">
                      {t("nav.welcomeDesc")}
                    </p>
                  </div>
                )}

                {/* Subtle Amber Bottom Accent Hairline */}
                <div
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400/55 to-transparent"
                />
              </div>

              {/* Grouped Navigation List */}
              <nav className="flex-1 overflow-y-auto px-3.5 py-4 space-y-5">
                {drawerSections.map((section) => (
                  <div key={section.title} className="space-y-1">
                    <div className="px-2.5 pb-1 flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 whitespace-nowrap">
                        {section.title}
                      </span>
                      <span aria-hidden="true" className="h-px flex-1 bg-stone-200/80" />
                    </div>

                    <div className="space-y-0.5">
                      {section.items.map((item) => {
                        const Icon = item.icon;
                        const active = location.pathname === item.to;
                        return (
                          <Link
                            key={item.to}
                            to={item.to}
                            onClick={() => setMenuOpen(false)}
                            className={`relative group flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[42px] rounded-xl text-[13.5px] font-semibold transition-all duration-150 ${
                              active
                                ? "bg-[#151412] text-white shadow-[0_10px_22px_-12px_rgba(21,20,18,0.65)]"
                                : "text-stone-700 hover:bg-stone-200/55 hover:text-stone-950"
                            }`}
                          >
                            {active && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-amber-300"
                              />
                            )}

                            <span className="flex items-center gap-3 min-w-0 pl-0.5">
                              <span
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                  active
                                    ? "bg-white/[0.11] text-amber-300"
                                    : "bg-white border border-stone-200/85 text-stone-500 group-hover:border-orange-200 group-hover:bg-orange-50 group-hover:text-orange-600"
                                }`}
                              >
                                <Icon size={16} />
                              </span>
                              <span className="truncate whitespace-nowrap">{item.label}</span>
                            </span>

                            <span className="flex items-center shrink-0 pr-0.5">
                              {item.badge ? (
                                <span
                                  className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
                                    active
                                      ? "bg-amber-300 text-[#151412]"
                                      : "bg-orange-600 text-white"
                                  }`}
                                >
                                  {item.badge > 99 ? "99+" : item.badge}
                                </span>
                              ) : (
                                <ChevronRight
                                  size={14}
                                  className={`transition-all duration-150 ${
                                    active
                                      ? "text-amber-300 opacity-100"
                                      : "text-stone-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0"
                                  }`}
                                />
                              )}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Language Settings inside existing Side Navigation Menu */}
                <div className="space-y-1.5">
                  <div className="px-2.5 pb-1 flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 whitespace-nowrap">
                      {t("lang.sectionTitle")}
                    </span>
                    <span aria-hidden="true" className="h-px flex-1 bg-stone-200/80" />
                  </div>

                  <div className="rounded-2xl border border-stone-200/90 bg-white p-2.5 space-y-2.5 shadow-[0_6px_18px_-14px_rgba(21,20,18,0.22)]">
                    <div className="flex items-center gap-2.5 px-0.5">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-orange-50 border border-orange-200/75 text-orange-600">
                        <Globe size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-stone-900 leading-tight truncate">
                          {t("lang.sectionTitle")}
                        </p>
                        <p className="text-[11px] text-stone-500 leading-tight truncate mt-0.5">
                          {t("lang.subtitle")}
                        </p>
                      </div>
                    </div>

                    <div
                      role="group"
                      aria-label={t("lang.sectionTitle")}
                      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#faf9f6] border border-stone-200/80"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => {
                        const isActive = language === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              if (language === opt.code) return;
                              setLanguage(opt.code);
                              showToast(
                                t("lang.changed", { language: opt.nativeLabel }),
                                "success"
                              );
                            }}
                            className={`relative min-h-[38px] px-1.5 py-1.5 rounded-lg text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                              isActive
                                ? "text-white"
                                : "text-stone-600 hover:text-stone-950 hover:bg-stone-200/45"
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="vm-drawer-lang-pill"
                                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                                className="absolute inset-0 rounded-lg bg-[#151412] shadow-sm"
                                aria-hidden="true"
                              />
                            )}
                            <span className="relative z-10 block truncate">{opt.nativeLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Appearance & Themes inside existing Side Navigation Menu */}
                <div className="space-y-1.5">
                  <div className="px-2.5 pb-1 flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 whitespace-nowrap">
                      {t("theme.sectionTitle")}
                    </span>
                    <span aria-hidden="true" className="h-px flex-1 bg-stone-200/80" />
                  </div>

                  <div className="rounded-2xl border border-stone-200/90 bg-white p-2.5 space-y-2.5 shadow-[0_6px_18px_-14px_rgba(21,20,18,0.22)]">
                    <div className="flex items-center gap-2.5 px-0.5">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-orange-50 border border-orange-200/75 text-orange-600">
                        <Palette size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-stone-900 leading-tight truncate">
                          {t("theme.sectionTitle")}
                        </p>
                        <p className="text-[11px] text-stone-500 leading-tight truncate mt-0.5">
                          {t("theme.subtitle")}
                        </p>
                      </div>
                    </div>

                    <div
                      role="group"
                      aria-label={t("theme.sectionTitle")}
                      className="grid grid-cols-1 gap-1.5"
                    >
                      {themes.map((opt) => {
                        const isActive = themeId === opt.id;
                        const optName = t(opt.nameKey);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              if (themeId === opt.id) return;
                              setTheme(opt.id);
                              showToast(
                                t("theme.changed", { theme: optName }),
                                "success"
                              );
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                              isActive
                                ? "bg-[#faf9f6] border-[#151412] ring-1 ring-[#151412]/10 shadow-sm"
                                : "bg-white border-stone-200/85 hover:bg-[#faf9f6] hover:border-stone-300"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[12.5px] font-semibold text-stone-900 truncate">
                                  {optName}
                                </span>
                                {isActive && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-[0.06em] px-1.5 py-0.5 rounded-md bg-[#151412] text-amber-300 shrink-0">
                                    <CheckCircle2 size={10} />
                                    {t("theme.active")}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-stone-500 leading-snug truncate mt-0.5">
                                {t(opt.descKey)}
                              </p>
                            </div>

                            <span
                              className="flex items-center shrink-0 -space-x-1.5"
                              aria-label={opt.swatches.map((s) => s.label).join(", ")}
                            >
                              {opt.swatches.map((swatch) => (
                                <span
                                  key={swatch.hex}
                                  title={`${swatch.label} (${swatch.hex})`}
                                  className="w-5 h-5 rounded-full border-2 border-white shadow-sm"
                                  style={{ backgroundColor: swatch.hex }}
                                />
                              ))}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {(!isInstalled || justInstalled) && (
                  <div className="space-y-1">
                    <div className="px-2.5 pb-1 flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 whitespace-nowrap">
                        {t("nav.section.app")}
                      </span>
                      <span aria-hidden="true" className="h-px flex-1 bg-stone-200/80" />
                    </div>

                    <div className="space-y-0.5">
                      {isInstalled ? (
                        <div
                          className="flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[42px] rounded-xl text-[13.5px] font-semibold text-emerald-700 bg-emerald-50/70 border border-emerald-200/70"
                          aria-live="polite"
                        >
                          <span className="flex items-center gap-3 min-w-0 pl-0.5">
                            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-white border border-emerald-200 text-emerald-600">
                              <CheckCircle2 size={16} />
                            </span>
                            <span className="truncate whitespace-nowrap">{t("nav.appInstalled")}</span>
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleInstallAppClick}
                          className="w-full relative group flex items-center justify-between gap-2.5 px-2.5 py-2 min-h-[42px] rounded-xl text-[13.5px] font-semibold transition-all duration-150 text-stone-700 hover:bg-stone-200/55 hover:text-stone-950 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                        >
                          <span className="flex items-center gap-3 min-w-0 pl-0.5">
                            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors bg-white border border-stone-200/85 text-stone-500 group-hover:border-orange-200 group-hover:bg-orange-50 group-hover:text-orange-600">
                              <Download size={16} />
                            </span>
                            <span className="truncate whitespace-nowrap">{t("nav.installApp")}</span>
                          </span>
                          <span className="flex items-center shrink-0 pr-0.5">
                            <ChevronRight
                              size={14}
                              className="transition-all duration-150 text-stone-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0"
                            />
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </nav>

              {/* Sleek Sticky Drawer Footer */}
              {user ? (
                <div className="px-4 py-3 border-t border-stone-200/90 bg-white/90 backdrop-blur-xs shrink-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-stone-800 truncate">VillageMart</p>
                    <p className="text-[10px] text-stone-400 truncate">
                      {role === "shopkeeper"
                        ? t("nav.merchantPortal")
                        : role === "admin"
                        ? t("nav.adminConsole")
                        : t("nav.freshLocalMarket")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-[#faf9f6] hover:bg-rose-600 hover:border-rose-600 text-stone-700 hover:text-white text-xs font-semibold transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
                  >
                    <LogOut size={14} />
                    <span>{t("nav.signOut")}</span>
                  </button>
                </div>
              ) : (
                <div className="px-5 py-3.5 border-t border-stone-200/90 bg-white shrink-0 text-xs text-stone-500 flex items-center justify-between">
                  <span className="font-semibold text-stone-800">VillageMart</span>
                  <span>{t("nav.freshLocalDelivery")}</span>
                </div>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Lightweight PWA Install Instructions Modal (iOS / Unsupported Browsers) */}
      <AnimatePresence>
        {installGuideOpen && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vm-install-guide-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setInstallGuideOpen(false)}
              className="fixed inset-0 bg-[#151412]/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-sm rounded-2xl bg-[#faf9f6] border border-stone-200 shadow-2xl overflow-hidden"
            >
              <div className="bg-[#151412] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-orange-600 flex items-center justify-center text-white shrink-0">
                    <Download size={16} />
                  </div>
                  <h2
                    id="vm-install-guide-title"
                    className="text-base font-bold truncate"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    {t("nav.installTitle")}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setInstallGuideOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-stone-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
                  aria-label={t("common.close")}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="px-5 py-4 space-y-3 text-[13.5px] text-stone-700 leading-relaxed">
                {isIOS ? (
                  <>
                    <p className="text-stone-600">
                      {t("nav.installSubtitle")}
                    </p>
                    <ol className="space-y-2.5">
                      <li className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          1
                        </span>
                        <span className="flex flex-wrap items-center gap-1">
                          {t("nav.installIos1")}
                          <Share size={14} className="inline text-stone-500" />
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          2
                        </span>
                        <span className="flex flex-wrap items-center gap-1">
                          {t("nav.installIos2")}
                          <PlusSquare size={14} className="inline text-stone-500" />
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          3
                        </span>
                        <span>{t("nav.installIos3")}</span>
                      </li>
                    </ol>
                  </>
                ) : (
                  <>
                    <p className="text-stone-600">
                      {t("nav.installSubtitle")}
                    </p>
                    <ul className="space-y-2.5">
                      <li className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          1
                        </span>
                        <span className="flex flex-wrap items-center gap-1">
                          {t("nav.installOther1")}
                          <MoreVertical size={14} className="inline text-stone-500" />
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          2
                        </span>
                        <span>{t("nav.installOther2")}</span>
                      </li>
                    </ul>
                  </>
                )}
              </div>

              <div className="px-5 py-3 border-t border-stone-200/80 bg-white flex justify-end">
                <button
                  type="button"
                  onClick={() => setInstallGuideOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                >
                  {t("nav.installGotIt")}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
