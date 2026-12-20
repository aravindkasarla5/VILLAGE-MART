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
import { unregisterCurrentDevicePush } from "../lib/pushNotificationService";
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
} from "lucide-react";

export default function Navbar() {
  const { user, profile, role } = useAuth();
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

  // Close drawer on route change
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Close drawer on Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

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

  const drawerLinks = !user
    ? [
        { label: "Home", to: "/", icon: Home },
        { label: "Sign In", to: "/login", icon: LogIn },
        { label: "Create Account", to: "/signup", icon: UserPlus },
      ]
    : role === "customer"
    ? [
        { label: "Shop Market", to: "/customer", icon: Home },
        { label: "Combo Offers", to: "/customer/combos", icon: Layers },
        { label: "Saved Items", to: "/customer/saved", icon: Heart },
        { label: "Shopping Cart", to: "/customer/cart", icon: ShoppingCart, badge: cartCount },
        { label: "My Orders", to: "/customer/orders", icon: ClipboardList },
        { label: "Refer & Earn", to: "/customer/referrals", icon: Gift },
        { label: "Smart Wallet", to: "/customer/wallet", icon: Wallet },
        { label: "Memberships", to: "/customer/memberships", icon: Award },
        { label: "My Digital Katha", to: "/customer/katha", icon: BookOpenCheck },
        { label: "Payment History", to: "/customer/payments", icon: CreditCard },
        { label: "Notifications", to: "/customer/notifications", icon: Bell, badge: unreadCount },
        { label: "My Profile", to: "/customer/profile", icon: User },
      ]
    : role === "shopkeeper"
    ? [
        { label: "Overview", to: "/shopkeeper", icon: LayoutDashboard },
        { label: "Products", to: "/shopkeeper/products", icon: Package },
        { label: "Combo Offers", to: "/shopkeeper/combos", icon: Layers },
        { label: "Customer Orders", to: "/shopkeeper/orders", icon: ShoppingBag },
        { label: "Memberships", to: "/shopkeeper/memberships", icon: Award },
        { label: "Digital Katha", to: "/shopkeeper/katha", icon: BookOpenCheck },
        { label: "Payments", to: "/shopkeeper/payments", icon: CreditCard },
        { label: "Referrals", to: "/shopkeeper/referrals", icon: Gift },
        { label: "Shop Profile", to: "/shopkeeper/profile", icon: Settings },
        { label: "Notifications", to: "/shopkeeper/notifications", icon: Bell, badge: unreadCount },
      ]
    : [
        { label: "Users", to: "/admin", icon: Users },
        { label: "Shop Approvals", to: "/admin/shops", icon: ShieldCheck },
        { label: "Categories", to: "/admin/categories", icon: Tags },
        { label: "Memberships", to: "/admin/memberships", icon: Award },
        { label: "Digital Katha", to: "/admin/katha", icon: BookOpenCheck },
        { label: "Payments", to: "/admin/payments", icon: CreditCard },
        { label: "Wallets & Referrals", to: "/admin/wallets", icon: Wallet },
        { label: "Analytics", to: "/admin/analytics", icon: BarChart3 },
        { label: "Notifications", to: "/admin/notifications", icon: Bell, badge: unreadCount },
      ];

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
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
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
                aria-label="Notifications"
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
                  aria-label="Shopping Cart"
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
              <span>Sign In</span>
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
              transition={{ duration: 0.18 }}
              onClick={() => setMenuOpen(false)}
              className="fixed inset-0 bg-[#151412]/55 backdrop-blur-xs z-[60]"
            />

            {/* Sidebar Drawer */}
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="fixed top-0 left-0 bottom-0 w-[304px] sm:w-[320px] max-w-[86vw] bg-[#faf9f6] border-r border-stone-300/90 rounded-r-[28px] z-[70] flex flex-col shadow-[0_28px_70px_-14px_rgba(21,20,18,0.48)] overflow-hidden"
              aria-label="Side navigation menu"
            >
              {/* Obsidian Brand & Account Canopy */}
              <div className="relative bg-[#151412] text-white px-5 pt-5 pb-5 shrink-0 overflow-hidden">
                <div
                  className="pointer-events-none absolute -top-16 -right-14 w-48 h-48 rounded-full bg-amber-400/15 blur-3xl"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute -bottom-20 -left-12 w-44 h-44 rounded-full bg-orange-600/15 blur-3xl"
                  aria-hidden="true"
                />

                {/* Top Brand + Close Row */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                  <Link
                    to="/"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 whitespace-nowrap group"
                  >
                    <div className="w-9 h-9 bg-orange-600 rounded-xl flex items-center justify-center text-white shadow-sm group-hover:scale-[1.03] transition-transform">
                      <Store size={18} />
                    </div>
                    <div>
                      <span
                        className="block text-lg font-bold tracking-tight text-white leading-none"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        VillageMart
                      </span>
                      <span className="block text-[11px] text-amber-300/90 mt-0.5">
                        Local Marketplace
                      </span>
                    </div>
                  </Link>

                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-stone-200 hover:text-white flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                    aria-label="Close navigation menu"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Signed-In User Card or Guest Welcome */}
                {user ? (
                  <Link
                    to={
                      role === "shopkeeper"
                        ? "/shopkeeper/profile"
                        : role === "admin"
                        ? "/admin"
                        : "/customer/profile"
                    }
                    onClick={() => setMenuOpen(false)}
                    className="relative z-10 mt-5 pt-4 border-t border-white/12 flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        src={profile?.photoUrl}
                        alt={profile?.name || "Profile photo"}
                        iconSize={19}
                        className="w-12 h-12 rounded-2xl bg-white/12 text-amber-300 ring-2 ring-amber-300/40 shrink-0"
                      />
                      <div className="min-w-0">
                        <p
                          className="font-bold text-base text-white capitalize truncate leading-tight group-hover:text-amber-200 transition-colors"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          {profile?.name || user.email?.split("@")[0]}
                        </p>
                        <p className="text-xs font-medium text-amber-300/95 truncate mt-0.5">
                          {role === "admin"
                            ? "Super Admin"
                            : role === "shopkeeper"
                            ? "Shopkeeper Account"
                            : "Customer Account"}
                        </p>
                        {user.email && (
                          <p className="text-[11px] text-stone-400 truncate mt-0.5">
                            {user.email}
                          </p>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      size={16}
                      className="text-stone-400 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all shrink-0"
                    />
                  </Link>
                ) : (
                  <div className="relative z-10 mt-5 pt-4 border-t border-white/12">
                    <p
                      className="text-base font-bold text-white leading-snug"
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      Welcome to VillageMart
                    </p>
                    <p className="text-xs text-stone-300 mt-1 leading-relaxed">
                      Sign in to shop fresh village groceries or manage your local storefront.
                    </p>
                  </div>
                )}
              </div>

              {/* Section Kicker */}
              <div className="px-5 pt-4 pb-2 flex items-center justify-between text-xs text-stone-500">
                <span className="font-semibold text-stone-700">Menu</span>
                <span>
                  {!user
                    ? "Quick Access"
                    : role === "shopkeeper"
                    ? "Store Workspace"
                    : role === "admin"
                    ? "Platform Console"
                    : "Customer Space"}
                </span>
              </div>

              {/* Navigation Links */}
              <nav className="flex-1 overflow-y-auto px-3.5 pb-4 space-y-1.5">
                {drawerLinks.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMenuOpen(false)}
                      className={`group flex items-center justify-between gap-3 px-3 py-2.5 min-h-[50px] rounded-2xl border text-sm font-semibold transition-all duration-150 ${
                        active
                          ? "bg-[#151412] border-[#151412] text-white shadow-[0_12px_24px_-12px_rgba(21,20,18,0.65)]"
                          : "bg-transparent border-transparent text-stone-800 hover:bg-white hover:border-stone-200/95 hover:shadow-[0_8px_18px_-12px_rgba(21,20,18,0.18)]"
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            active
                              ? "bg-white/12 text-amber-300"
                              : "bg-white border border-stone-200/90 text-stone-600 group-hover:border-orange-200 group-hover:text-orange-600"
                          }`}
                        >
                          <Icon size={17} />
                        </span>
                        <span className="truncate whitespace-nowrap">{item.label}</span>
                      </span>

                      <span className="flex items-center gap-1.5 shrink-0">
                        {item.badge ? (
                          <span
                            className={`min-w-[22px] h-5.5 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center tabular-nums ${
                              active
                                ? "bg-amber-300 text-[#151412]"
                                : "bg-orange-600 text-white"
                            }`}
                          >
                            {item.badge}
                          </span>
                        ) : (
                          <ChevronRight
                            size={15}
                            className={`transition-transform duration-150 ${
                              active
                                ? "text-amber-300"
                                : "text-stone-300 group-hover:text-stone-500 group-hover:translate-x-0.5"
                            }`}
                          />
                        )}
                      </span>
                    </Link>
                  );
                })}
              </nav>

              {/* Drawer Footer */}
              {user ? (
                <div className="p-4 border-t border-stone-200/90 bg-white shrink-0">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full min-h-[46px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border border-red-200/90 bg-red-50/55 hover:bg-red-600 hover:border-red-600 text-red-700 hover:text-white text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                  >
                    <span className="flex items-center gap-2.5 whitespace-nowrap">
                      <LogOut size={17} />
                      <span>Sign Out</span>
                    </span>
                    <ChevronRight size={15} className="opacity-75" />
                  </button>
                </div>
              ) : (
                <div className="px-5 py-4 border-t border-stone-200/90 bg-white shrink-0 text-xs text-stone-500 flex items-center justify-between">
                  <span className="font-medium text-stone-700">VillageMart</span>
                  <span>Fresh Local Delivery</span>
                </div>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
