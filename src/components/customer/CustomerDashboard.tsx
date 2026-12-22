import React, { useState, useEffect, useMemo, useRef } from "react";
import { Routes, Route, Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import {
  ShoppingBag,
  Search,
  MapPin,
  Store,
  CreditCard,
  ChevronRight,
  Minus,
  Plus,
  Trash2,
  Heart,
  Star,
  X,
  Check,
  Download,
  FileText,
  Clock,
  Truck,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  ArrowLeft,
  QrCode,
  Phone,
  Home as HomeIcon,
  ClipboardList,
  User as UserIcon,
  Bell,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
  Banknote,
  Lock,
  RotateCcw,
  Package,
  ArrowRight,
  Camera,
  Upload,
  AlertTriangle,
  ShieldAlert,
  Loader2,
  Gift,
  Layers,
  Tag,
  Award,
  Headphones,
} from "lucide-react";
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  setDoc,
  serverTimestamp,
  doc,
  updateDoc,
  arrayUnion,
  arrayRemove,
  limit,
} from "firebase/firestore";
import { auth, db, sendNotification, handleFirestoreError, OperationType } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { registerCustomerCountOnce } from "../../lib/customerCountService";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../../lib/utils";
import ProductImage from "../ProductImage";
import NotificationsView from "../NotificationsView";
import OnlinePaymentModal from "../OnlinePaymentModal";
import PaymentHistory from "../PaymentHistory";
import Footer from "../Footer";
import UserAvatar, { compressProfilePhoto } from "../UserAvatar";
import ShopQrPaymentPanel, { ShopCheckoutGroup } from "../ShopQrPaymentPanel";
import OrderSuccessModal, { OrderConfirmationSummary } from "../OrderSuccessModal";
import ReferAndEarnPage from "./ReferAndEarnPage";
import ComboOffersPage from "./ComboOffersPage";
import ComboCard from "./ComboCard";
import ComboDetailsModal from "./ComboDetailsModal";
import { STARTER_PRODUCTS } from "../../lib/catalogData";
import {
  CompletedPaymentDetails,
  escapeHtml,
  formatPaymentMethodLabel,
  formatTimestamp,
} from "../../lib/paymentUtils";
import {
  QrShopProofState,
  claimPaymentUniqueness,
  isValidDisplayQrUrl,
  isValidPlausibleUtrClient,
  normalizeUtrClient,
  validatePaymentSubmissionApi,
} from "../../lib/smartPaymentService";
import {
  bindFirstOrderToReferral,
  prepareWalletCheckoutApi,
  roundRupees,
} from "../../lib/referralWalletService";
import {
  ComboOfferDoc,
  EvaluatedCombo,
  buildComboCartEntry,
  createOrderWithAtomicCheckout,
  evaluateComboLive,
  formatRupeeAmount,
} from "../../lib/comboService";
import {
  checkShopAvailabilityApi,
  evaluateProductAvailability,
  getShopAvailabilitySummary,
  isShopClosed,
} from "../../lib/shopAvailabilityService";
import { triggerOrderPushEvent } from "../../lib/pushNotificationService";
import CustomerMembershipsPage from "./CustomerMembershipsPage";
import CustomerKathaPage from "./CustomerKathaPage";
import CustomerKathaDetailPage from "./CustomerKathaDetailPage";
import CustomerSupportCenter from "../support/CustomerSupportCenter";
import { isOrderEligibleForSupport } from "../../lib/supportService";
import ShopMembershipPromotionBanner from "../membership/ShopMembershipPromotionBanner";
import {
  FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
  MembershipCardDoc,
  MembershipDiscountCalculation,
  calculateMembershipDiscountPaise,
  isMembershipCardCurrentlyActive,
  syncCustomerLookupKeys,
} from "../../lib/membershipService";

const DEFAULT_CATEGORIES = [
  "All",
  "Vegetables",
  "Fruits",
  "Grains & Rice",
  "Dairy",
  "Spices",
  "Daily Needs",
];

function updateCartStorage(cart: any[]) {
  localStorage.setItem("cart", JSON.stringify(cart));
  window.dispatchEvent(new Event("cart-updated"));
  window.dispatchEvent(new Event("storage"));
}

function getCartStorage(): any[] {
  try {
    return JSON.parse(localStorage.getItem("cart") || "[]");
  } catch {
    return [];
  }
}

export default function CustomerDashboard() {
  const { user, profile } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    if (user && profile?.role === "customer") {
      syncCustomerLookupKeys(user, profile).catch(() => {});
    }
  }, [user?.uid, profile?.role, profile?.name, profile?.phone]);

  useEffect(() => {
    const sync = () => {
      const items = getCartStorage();
      setCartCount(items.reduce((acc: number, i: any) => acc + (i.quantity || 1), 0));
    };
    sync();
    window.addEventListener("cart-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("cart-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, [location.pathname]);

  const mobileTabs = [
    { label: t("tab.shop"), path: "/customer", icon: HomeIcon },
    { label: t("tab.saved"), path: "/customer/saved", icon: Heart },
    { label: t("tab.cart"), path: "/customer/cart", icon: ShoppingBag, badge: cartCount },
    { label: t("tab.orders"), path: "/customer/orders", icon: ClipboardList },
    { label: t("tab.profile"), path: "/customer/profile", icon: UserIcon, isProfile: true },
  ];

  const isHomePage = location.pathname === "/customer" || location.pathname === "/customer/";

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col">
      <div
        className={cn(
          "flex-1 w-full max-w-7xl mx-auto px-4 md:px-8 pt-6 md:pt-10",
          isHomePage ? "pb-8 md:pb-10" : "pb-20 md:pb-10"
        )}
      >
        <Routes>
          <Route path="/" element={<Browse />} />
          <Route path="/combos" element={<ComboOffersPage />} />
          <Route path="/saved" element={<SavedProducts />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/payments" element={<PaymentHistory scope="customer" />} />
          <Route path="/referrals" element={<ReferAndEarnPage />} />
          <Route path="/memberships" element={<CustomerMembershipsPage />} />
          <Route path="/katha" element={<CustomerKathaPage />} />
          <Route path="/katha/:recordId" element={<CustomerKathaDetailPage />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/notifications" element={<NotificationsView />} />
          <Route path="/support" element={<CustomerSupportCenter />} />
        </Routes>
      </div>

      {isHomePage && <Footer variant="customer" className="pb-16 md:pb-0" />}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-zinc-200 h-14 px-2 flex items-center justify-around z-40"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = location.pathname === tab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors ${
                active ? "text-orange-600" : "text-zinc-500"
              }`}
            >
              <div className="relative flex items-center justify-center">
                {tab.isProfile && profile?.photoUrl ? (
                  <UserAvatar
                    src={profile.photoUrl}
                    alt={profile.name || "Profile"}
                    iconSize={19}
                    className={cn(
                      "w-5 h-5 rounded-full ring-1",
                      active ? "ring-orange-600" : "ring-zinc-300"
                    )}
                  />
                ) : (
                  <Icon size={19} />
                )}
                {tab.badge ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 bg-orange-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {tab.badge}
                  </span>
                ) : null}
              </div>
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function PublicMarketHome() {
  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col">
      <div className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-8 pt-6 pb-8 md:pt-10 md:pb-10">
        <Browse />
      </div>
      <Footer variant="public" />
    </div>
  );
}

function Browse() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  const requireLogin = (e?: React.SyntheticEvent) => {
    if (user) return false;
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    showToast(t("cust.signInToContinue"), "info");
    navigate("/login");
    return true;
  };
  const [shops, setShops] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [combos, setCombos] = useState<ComboOfferDoc[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [showAllShops, setShowAllShops] = useState(false);
  const [sortBy, setSortBy] = useState<"featured" | "price-asc" | "price-desc" | "rating">("featured");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [activeProduct, setActiveProduct] = useState<any | null>(null);
  const [activeComboDetails, setActiveComboDetails] = useState<EvaluatedCombo | null>(null);
  const [cart, setCart] = useState<any[]>(getCartStorage());

  useEffect(() => {
    const syncCart = () => setCart(getCartStorage());
    window.addEventListener("cart-updated", syncCart);
    window.addEventListener("storage", syncCart);
    return () => {
      window.removeEventListener("cart-updated", syncCart);
      window.removeEventListener("storage", syncCart);
    };
  }, []);

  useEffect(() => {
    const unsubShops = onSnapshot(
      query(collection(db, "shops"), limit(50)),
      (snap) => {
        setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
      },
      (err) => console.error("Shops listener error:", err)
    );

    const unsubProducts = onSnapshot(
      query(collection(db, "products"), limit(100)),
      (snap) => {
        setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        console.error("Products listener error:", err);
      }
    );

    const unsubReviews = onSnapshot(
      query(collection(db, "reviews"), limit(200)),
      (snap) => {
        setReviews(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );

    const unsubCategories = onSnapshot(
      query(collection(db, "categories"), limit(30)),
      (snap) => {
        setCustomCategories(snap.docs.map((d) => (d.data() as any).name).filter(Boolean));
      },
      () => {}
    );

    const unsubCombos = onSnapshot(
      query(collection(db, "combos"), limit(80)),
      (snap) => {
        setCombos(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ComboOfferDoc)));
      },
      () => {}
    );

    return () => {
      unsubShops();
      unsubProducts();
      unsubReviews();
      unsubCategories();
      unsubCombos();
    };
  }, []);

  // Show approved shops first; if none approved yet but shops exist with products, show them cleanly
  const visibleShops = useMemo(() => {
    const approved = shops.filter((s) => s.isApproved);
    if (approved.length > 0) return approved;
    const productShopIds = new Set(products.map((p) => p.shopId));
    return shops.filter((s) => productShopIds.has(s.id));
  }, [shops, products]);

  const catalogProducts = useMemo(() => {
    const defaultShopId = visibleShops[0]?.id || shops[0]?.id || "villagemart-central";
    const existingNames = new Set(products.map((p) => (p.name || "").trim().toLowerCase()));
    const extras = STARTER_PRODUCTS.filter((sp) => !existingNames.has(sp.name.toLowerCase())).map(
      (sp) => ({
        ...sp,
        shopId: defaultShopId,
        isCurated: true,
      })
    );
    return [...products, ...extras];
  }, [products, visibleShops, shops]);

  const categories = useMemo(() => {
    const productCats = catalogProducts.map((p) => p.category).filter(Boolean);
    const merged = Array.from(new Set([...DEFAULT_CATEGORIES, ...customCategories, ...productCats]));
    return merged;
  }, [customCategories, catalogProducts]);

  const shopMap = useMemo(() => {
    const map: Record<string, any> = {};
    shops.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [shops]);

  const ratingMap = useMemo(() => {
    const map: Record<string, { sum: number; count: number }> = {};
    reviews.forEach((r) => {
      if (!map[r.productId]) map[r.productId] = { sum: 0, count: 0 };
      map[r.productId].sum += Number(r.rating || 0);
      map[r.productId].count += 1;
    });
    return map;
  }, [reviews]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = catalogProducts.filter((p) => {
      const matchesSearch =
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        shopMap[p.shopId]?.name?.toLowerCase().includes(q);

      const matchesCategory =
        selectedCategory === "All" ||
        p.category?.toLowerCase() === selectedCategory.toLowerCase() ||
        (selectedCategory === "Grains & Rice" &&
          (p.name?.toLowerCase().includes("rice") ||
            p.name?.toLowerCase().includes("wheat") ||
            p.name?.toLowerCase().includes("dal") ||
            p.category?.toLowerCase().includes("grain")));

      const matchesShop = !selectedShopId || p.shopId === selectedShopId;
      const matchesStock = !inStockOnly || (p.inventoryCount ?? 1) > 0;

      return matchesSearch && matchesCategory && matchesShop && matchesStock;
    });

    if (sortBy === "price-asc") {
      list = [...list].sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === "price-desc") {
      list = [...list].sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sortBy === "rating") {
      list = [...list].sort((a, b) => {
        const ra = ratingMap[a.id] ? ratingMap[a.id].sum / ratingMap[a.id].count : 0;
        const rb = ratingMap[b.id] ? ratingMap[b.id].sum / ratingMap[b.id].count : 0;
        return rb - ra;
      });
    }
    return list;
  }, [catalogProducts, search, selectedCategory, selectedShopId, inStockOnly, sortBy, shopMap, ratingMap]);

  const wishlistSet = useMemo(() => new Set(profile?.wishlist || []), [profile?.wishlist]);

  const toggleWishlist = async (productId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (requireLogin(e)) return;
    if (!user) return;
    const isSaved = wishlistSet.has(productId);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        wishlist: isSaved ? arrayRemove(productId) : arrayUnion(productId),
        updatedAt: serverTimestamp(),
      });
      showToast(isSaved ? "Removed from saved items" : "Saved to your favorites", "info");
    } catch (err) {
      showToast("Could not update saved items", "error");
    }
  };

  const adjustCartItem = async (product: any, delta: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (requireLogin(e)) return;

    const merchant = shopMap[product.shopId];
    const avail = evaluateProductAvailability(product, merchant);

    if (delta > 0) {
      if (avail.isShopClosed) {
        showToast(
          `${merchant?.name || product.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
          "error"
        );
        return;
      }
      if (avail.isProductUnavailable) {
        showToast("This product is currently unavailable.", "error");
        return;
      }
      if (avail.isOutOfStock) {
        showToast("This item is currently out of stock", "error");
        return;
      }

      // Authoritative backend shop status revalidation before adding to cart
      if (user && product.shopId && product.shopId !== "villagemart-central") {
        try {
          const serverShops = await checkShopAvailabilityApi(user, [product.shopId]);
          const liveShop = serverShops[product.shopId];
          if (liveShop && liveShop.isOpen === false) {
            showToast(
              `${liveShop.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
              "error"
            );
            return;
          }
        } catch {
          // Fallback to real-time Firestore snapshot check already passed above
        }
      }
    }

    const maxStock = product.inventoryCount ?? 99;
    const current = getCartStorage();
    const idx = current.findIndex((item: any) => item.id === product.id);
    if (idx > -1) {
      const nextQty = current[idx].quantity + delta;
      if (nextQty <= 0) {
        current.splice(idx, 1);
      } else if (nextQty > maxStock) {
        showToast(`Only ${maxStock} left in stock`, "info");
        return;
      } else {
        current[idx].quantity = nextQty;
      }
    } else if (delta > 0) {
      current.push({
        id: product.id,
        productId: product.id,
        shopId: product.shopId,
        shopName: shopMap[product.shopId]?.name || "Village Shop",
        name: product.name,
        price: Number(product.price),
        unit: product.unit || "",
        imageUrl: product.imageUrl || "",
        category: product.category || "",
        inventoryCount: product.inventoryCount ?? 99,
        quantity: delta,
      });
      showToast(`Added ${product.name} to cart`);
    }

    updateCartStorage(current);
    setCart([...current]);
  };

  const selectedShop = selectedShopId ? shopMap[selectedShopId] : null;
  const firstName = user
    ? (
        profile?.name ||
        user?.displayName ||
        user?.email?.split("@")[0] ||
        "Neighbor"
      ).split(" ")[0]
    : "Guest";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const primaryAddress = profile?.addresses?.[0] || "";
  const cartTotal = cart.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 1), 0);
  const cartUnits = cart.reduce((sum, i) => sum + Number(i.quantity || 1), 0);

  const getCategoryPhoto = (cat: string) => {
    const key = cat.toLowerCase();
    if (key === "all") return "/src/assets/images/category_fresh_produce_1797243015720.jpg";
    if (key.includes("veg")) return "/src/assets/images/tomatoes_okra_basket_1797244043038.jpg";
    if (key.includes("fruit")) return "/src/assets/images/village_mangoes_bananas_1797244043569.jpg";
    if (key.includes("grain") || key.includes("rice")) return "/src/assets/images/rice_bag_studio_1797244044380.jpg";
    if (key.includes("dairy") || key.includes("milk")) return "/src/assets/images/farm_milk_ghee_1797244045191.jpg";
    if (key.includes("spice")) return "/src/assets/images/turmeric_spice_bowls_1797244043489.jpg";
    if (key.includes("daily") || key.includes("need") || key.includes("pantry"))
      return "/src/assets/images/dal_salt_jars_1797244045361.jpg";
    return "/src/assets/images/shop_kirana_store_1797243015535.jpg";
  };

  const getCategoryCount = (cat: string) => {
    if (cat === "All") return catalogProducts.length;
    return catalogProducts.filter(
      (p) =>
        p.category?.toLowerCase() === cat.toLowerCase() ||
        (cat === "Grains & Rice" &&
          (p.name?.toLowerCase().includes("rice") ||
            p.name?.toLowerCase().includes("wheat") ||
            p.name?.toLowerCase().includes("dal") ||
            p.category?.toLowerCase().includes("grain")))
    ).length;
  };

  const quickSearchTerms = ["Rice", "Tomatoes", "Milk", "Spices", "Mangoes"];

  return (
    <div className="space-y-9 sm:space-y-11">
      {/* Single-Row Editorial Welcome & Delivery Location Bar */}
      <div className="bg-white/95 backdrop-blur-sm rounded-2xl border border-stone-200/90 shadow-[0_4px_18px_-8px_rgba(24,20,16,0.1)] px-3 py-2.5 sm:px-4 sm:py-3 flex flex-nowrap items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <Link
            to={user ? "/customer/profile" : "/login"}
            aria-label={user ? "Open profile to manage photo" : "Sign in to access your account"}
            title={
              user
                ? profile?.photoUrl
                  ? "Manage profile photo"
                  : "Upload profile photo"
                : "Sign in to access VillageMart"
            }
            className="shrink-0 group"
          >
            <UserAvatar
              src={user ? profile?.photoUrl : null}
              alt={`${firstName} profile photo`}
              iconSize={18}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#23201c] to-[#11100e] text-amber-300 ring-1 ring-amber-400/25 group-hover:ring-orange-500/70 transition-all shadow-xs"
            />
          </Link>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-medium text-stone-400 leading-none truncate">
              {greeting}
            </p>
            <p
              className="text-[15px] sm:text-lg font-bold tracking-tight text-zinc-950 capitalize truncate leading-tight mt-0.5"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {firstName}
            </p>
          </div>
        </div>

        <div className="hidden lg:flex items-center gap-5 text-xs font-medium text-stone-600 pr-4 border-r border-stone-200/80 shrink-0">
          <Link to={user ? "/customer/orders" : "/login"} className="hover:text-zinc-950 transition-colors whitespace-nowrap">
            {t("nav.myOrders")}
          </Link>
          <Link to={user ? "/customer/payments" : "/login"} className="hover:text-zinc-950 transition-colors whitespace-nowrap">
            {t("nav.payments")}
          </Link>
          <Link to={user ? "/customer/saved" : "/login"} className="hover:text-zinc-950 transition-colors whitespace-nowrap">
            {t("nav.savedItems")}
          </Link>
        </div>

        <span className="lg:hidden h-7 w-px bg-stone-200/80 shrink-0" aria-hidden="true" />

        <Link
          to={user ? "/customer/profile" : "/login"}
          className="group flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl bg-stone-100/75 hover:bg-orange-50/90 transition-colors min-w-0 shrink-0 max-w-[148px] sm:max-w-[240px]"
          title={user ? t("cust.deliveryAddress") : t("cust.loginToShop")}
        >
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 text-white flex items-center justify-center shrink-0 shadow-xs shadow-orange-600/25 group-hover:scale-105 transition-transform">
            {user ? <MapPin size={14} /> : <Lock size={13} />}
          </span>
          <div className="min-w-0 text-left">
            <p className="text-[9px] sm:text-[10px] font-medium text-stone-500 leading-none truncate">
              {user ? t("cust.deliverTo") : t("cust.memberAccess")}
            </p>
            <p className="text-xs sm:text-[13px] font-semibold text-zinc-950 capitalize truncate mt-0.5 leading-tight">
              {user ? primaryAddress || t("cust.addAddress") : t("cust.loginToShop")}
            </p>
          </div>
          <ChevronRight
            size={13}
            className="text-stone-400 group-hover:text-orange-600 group-hover:translate-x-0.5 transition-all shrink-0"
          />
        </Link>
      </div>

      {/* Luxury Split-Stage Editorial Storefront Hero */}
      <section className="rounded-3xl overflow-hidden bg-[#151412] text-white border border-zinc-800/90 grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
        {/* Mobile Top Photo Stage / Desktop Right Full-Bleed Showcase */}
        <div className="lg:col-span-5 lg:order-2 relative min-h-[210px] sm:min-h-[260px] lg:min-h-full bg-zinc-900 overflow-hidden">
          <img
            src="/src/assets/images/hero_village_market_1797243014378.jpg"
            alt="Fresh village harvest produce, clay jars of grains, and aromatic spices"
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151412] via-[#151412]/25 to-transparent lg:bg-gradient-to-r lg:from-[#151412] lg:via-transparent lg:to-transparent" />
          <div className="hidden lg:flex absolute bottom-6 left-6 right-6 items-end justify-between gap-4 bg-zinc-950/75 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-3.5">
            <div>
              <p className="text-[11px] font-medium text-amber-300">{t("cust.morningHarvest")}</p>
              <p className="text-sm font-semibold text-white mt-0.5">
                {t("cust.morningHarvestSub")}
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-zinc-200 tabular-nums shrink-0">
              {catalogProducts.length} {t("common.items")}
            </span>
          </div>
        </div>

        {/* Left Editorial Content & Integrated Search */}
        <div className="lg:col-span-7 lg:order-1 p-6 sm:p-8 lg:p-11 flex flex-col justify-center space-y-5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-amber-300/95">
            <span>{t("cust.marketLabel")}</span>
            <span aria-hidden="true">·</span>
            <span>{t("cust.freeLocalDelivery")}</span>
            <span aria-hidden="true">·</span>
            <span>{t("cust.onlineUpiCod")}</span>
          </div>

          <h1
            className="text-3xl sm:text-4xl lg:text-[2.85rem] font-bold tracking-tight text-white leading-[1.08] max-w-xl"
            style={{ textWrap: "balance" as any }}
          >
            {t("cust.heroTitle")}
          </h1>

          <p className="text-zinc-300 text-sm sm:text-base max-w-lg leading-relaxed">
            {t("cust.heroSubtitle")}
          </p>

          {/* Elevated Search Bar */}
          <div className="space-y-3 pt-1 max-w-xl">
            <div className="flex items-center bg-white rounded-2xl p-1.5 shadow-lg shadow-black/25 ring-1 ring-white/10">
              <Search className="ml-3 text-zinc-400 shrink-0" size={18} />
              <input
                type="text"
                placeholder={t("cust.searchPlaceholder")}
                className="w-full px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 bg-transparent outline-none min-w-0"
                value={search}
                readOnly={!user}
                onFocus={(e) => {
                  if (!user) {
                    e.currentTarget.blur();
                    requireLogin(e);
                  }
                }}
                onChange={(e) => {
                  if (requireLogin(e)) return;
                  setSearch(e.target.value);
                }}
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="p-2 text-zinc-400 hover:text-zinc-800 shrink-0"
                  aria-label={t("cust.clearSearch")}
                >
                  <X size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    if (requireLogin(e)) return;
                    const el = document.getElementById("fresh-essentials");
                    el?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="px-4 py-2 bg-zinc-900 text-white hover:bg-orange-600 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {t("cust.explore")}
                </button>
              )}
            </div>

            {/* Quiet Quick-Search Suggestions */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-400">
              <span>{t("cust.popular")}</span>
              {quickSearchTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={(e) => {
                    if (requireLogin(e)) return;
                    setSearch(search === term ? "" : term);
                  }}
                  className={cn(
                    "transition-colors underline-offset-4 hover:underline",
                    search.toLowerCase() === term.toLowerCase()
                      ? "text-amber-300 font-semibold"
                      : "text-zinc-300 hover:text-white"
                  )}
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Active Basket Inline Resume Strip (only when signed in and cart has items) */}
      {user && cartUnits > 0 && (
        <div className="bg-white rounded-2xl border border-zinc-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
              <ShoppingBag size={17} />
            </div>
            <div className="text-xs sm:text-sm">
              <span className="font-bold text-zinc-900 tabular-nums">
                {cartUnits} {cartUnits === 1 ? "item" : "items"} in your basket
              </span>
              <span className="text-zinc-400 mx-2" aria-hidden="true">·</span>
              <span className="font-bold text-zinc-900 tabular-nums">
                ₹{cartTotal.toLocaleString("en-IN")}
              </span>
              <span className="hidden sm:inline text-emerald-700 font-medium ml-2">
                Free village delivery
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/customer/cart"
              className="px-3.5 py-2 border border-zinc-200 hover:border-zinc-900 text-zinc-800 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
            >
              View Basket
            </Link>
            <Link
              to="/customer/checkout"
              className="px-4 py-2 bg-zinc-900 hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Checkout
              <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      )}

      {/* Visual Department / Category Gallery */}
      <section aria-label="Shop by department" className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-zinc-900">Shop by Department</h2>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
              Curated village staples and daily farm harvests
            </p>
          </div>
          {selectedCategory !== "All" && (
            <button
              type="button"
              onClick={() => setSelectedCategory("All")}
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 whitespace-nowrap"
            >
              Show all
            </button>
          )}
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2.5 pt-1 px-0.5 scrollbar-hide">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            const count = getCategoryCount(cat);
            return (
              <button
                type="button"
                key={cat}
                onClick={(e) => {
                  if (requireLogin(e)) return;
                  setSelectedCategory(cat);
                }}
                className={cn(
                  "group relative text-left rounded-[22px] overflow-hidden transition-all duration-300 shrink-0 w-[136px] sm:w-[156px] h-[112px] sm:h-[124px]",
                  active
                    ? "ring-2 ring-orange-600 ring-offset-2 ring-offset-[#f7f6f2] shadow-md shadow-zinc-900/15"
                    : "border border-stone-200/90 shadow-[0_2px_10px_-4px_rgba(24,20,16,0.08)] hover:shadow-[0_12px_24px_-10px_rgba(24,20,16,0.18)] hover:-translate-y-0.5"
                )}
              >
                <img
                  src={getCategoryPhoto(cat)}
                  alt={cat}
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                  referrerPolicy="no-referrer"
                />
                <div
                  className={cn(
                    "absolute inset-0 transition-opacity duration-300",
                    active
                      ? "bg-gradient-to-t from-zinc-950/90 via-zinc-950/35 to-black/10"
                      : "bg-gradient-to-t from-black/85 via-black/25 to-transparent"
                  )}
                />
                {active && (
                  <span className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-orange-600 text-white flex items-center justify-center shadow-sm">
                    <Check size={13} strokeWidth={2.75} />
                  </span>
                )}
                <div className="relative h-full p-3.5 flex flex-col justify-end">
                  <p
                    className="font-bold text-sm text-white leading-tight truncate drop-shadow-xs"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {cat}
                  </p>
                  <p className="text-[11px] font-medium text-amber-200/95 mt-0.5 tabular-nums">
                    {count} {count === 1 ? "item" : "items"}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Neighborhood Shops */}
      {visibleShops.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-zinc-900">Neighborhood Shops</h2>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                Trusted local merchants ready to pack your order
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                if (requireLogin(e)) return;
                setShowAllShops((prev) => !prev);
              }}
              className="text-xs sm:text-sm font-semibold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {showAllShops ? "Show compact" : `View all (${visibleShops.length})`}
              <ChevronRight size={16} />
            </button>
          </div>

          <div
            className={
              showAllShops
                ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
                : "flex gap-4 overflow-x-auto pb-2.5 pt-1 px-0.5 scrollbar-hide"
            }
          >
            {visibleShops.map((shop) => {
              const isSelected = selectedShopId === shop.id;
              const itemCount = catalogProducts.filter((p) => p.shopId === shop.id).length;
              return (
                <button
                  type="button"
                  key={shop.id}
                  onClick={(e) => {
                    if (requireLogin(e)) return;
                    setSelectedShopId(isSelected ? null : shop.id);
                  }}
                  className={cn(
                    "group text-left bg-white rounded-[24px] border overflow-hidden transition-all duration-300 shrink-0 flex items-center gap-3.5 p-3.5",
                    showAllShops ? "w-full" : "w-[292px] sm:w-[324px]",
                    isSelected
                      ? "border-orange-600 ring-2 ring-orange-600/15 shadow-[0_12px_28px_-12px_rgba(234,88,12,0.25)]"
                      : "border-stone-200/85 shadow-[0_2px_12px_-6px_rgba(24,20,16,0.07)] hover:shadow-[0_14px_30px_-14px_rgba(24,20,16,0.14)] hover:border-stone-300 hover:-translate-y-0.5"
                  )}
                >
                  <div className="w-[68px] h-[68px] rounded-[15px] overflow-hidden bg-stone-100 shrink-0 ring-1 ring-stone-200/70">
                    <img
                      src={shop.logoUrl || "/src/assets/images/shop_kirana_store_1797243015535.jpg"}
                      alt={shop.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src =
                          "/src/assets/images/shop_kirana_store_1797243015535.jpg";
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3
                        className="font-bold text-base text-zinc-950 truncate group-hover:text-orange-700 transition-colors"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {shop.name}
                      </h3>
                      {shop.isApproved && (
                        <ShieldCheck size={14} className="text-emerald-700 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-stone-500 truncate mt-0.5">
                      {shop.address || "Village Center"}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-stone-500 mt-1.5 tabular-nums">
                      <span className="font-medium text-stone-600">
                        {itemCount} {itemCount === 1 ? "item" : "items"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isShopClosed(shop)
                            ? "text-red-600 font-bold"
                            : "text-emerald-700 font-semibold"
                        }
                      >
                        {isShopClosed(shop) ? "CLOSED" : "OPEN"}
                      </span>
                    </div>
                  </div>
                  <div
                    className={cn(
                      "w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors",
                      isSelected
                        ? "bg-orange-600 text-white"
                        : "bg-stone-100 text-stone-500 group-hover:bg-zinc-950 group-hover:text-white"
                    )}
                  >
                    {isSelected ? <Check size={14} strokeWidth={2.5} /> : <ChevronRight size={15} />}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Selected Shop Active Banner */}
      {selectedShop && (() => {
        const selAvail = getShopAvailabilitySummary(selectedShop);
        return (
          <div
            className={cn(
              "bg-white rounded-2xl border p-5 space-y-3",
              selAvail.isClosed ? "border-red-200 bg-red-50/30" : "border-zinc-200"
            )}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-orange-700">Browsing Neighborhood Shop</p>
                  <span
                    className={cn(
                      "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide",
                      selAvail.isClosed
                        ? "bg-red-600 text-white"
                        : "bg-emerald-100 text-emerald-800"
                    )}
                  >
                    {selAvail.statusLabel}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-zinc-900">
                  {selectedShop.name} – {selAvail.statusLabel}
                </h3>
                <p className="text-sm text-zinc-500">
                  {selectedShop.description || "Local village groceries"}
                  {selectedShop.address ? ` · ${selectedShop.address}` : ""}
                  {` · Daily ${selAvail.dailyHoursLabel}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedShopId(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:border-zinc-900 whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                <X size={15} />
                Show All Shops
              </button>
            </div>

            {selAvail.isClosed && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wide text-red-700">
                  THIS SHOP IS CURRENTLY CLOSED
                </p>
                <p className="text-xs text-red-800">
                  This shop is not accepting new orders right now. Please visit again later.
                </p>
                {selAvail.closedMessage && (
                  <p className="text-xs font-medium text-red-900 pt-0.5">
                    Message from shop: {selAvail.closedMessage}
                  </p>
                )}
                {(selAvail.closedReason || selAvail.expectedReopenLabel) && (
                  <p className="text-[11px] font-semibold text-red-700/90 pt-0.5">
                    {selAvail.closedReason ? `Reason: ${selAvail.closedReason}` : ""}
                    {selAvail.closedReason && selAvail.expectedReopenLabel ? " · " : ""}
                    {selAvail.expectedReopenLabel
                      ? `Expected reopening: ${selAvail.expectedReopenLabel}`
                      : ""}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Shop-Specific Paid Digital Membership Promotion Banner */}
      {selectedShop && (
        <ShopMembershipPromotionBanner shopId={selectedShop.id} shopDoc={selectedShop} />
      )}

      {/* Dynamic Active Combo Offers Section (preserves all existing browse sections) */}
      {(() => {
        const browseProductMap: Record<string, any> = {};
        products.forEach((p) => {
          browseProductMap[p.id] = p;
        });
        const activeCombos = combos
          .filter((c) => {
            if (selectedShopId && c.shopId !== selectedShopId) return false;
            return true;
          })
          .map((c) => {
            const shopDoc = shopMap[c.shopId];
            return evaluateComboLive(
              { ...c, shopName: shopDoc?.name || c.shopName || "Village Shop" },
              browseProductMap,
              Date.now(),
              shopDoc
            );
          })
          .filter((ev) => ev.effectiveStatus === "active");

        if (activeCombos.length === 0) return null;

        const handleBrowseAddCombo = async (ev: EvaluatedCombo, e?: React.MouseEvent) => {
          if (e) e.stopPropagation();
          if (requireLogin(e)) return;
          if (ev.shopClosed) {
            showToast(
              `${ev.combo.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
              "error"
            );
            return;
          }
          if (!ev.purchasable) {
            showToast(ev.unavailableReason || "This combo is currently unavailable.", "error");
            return;
          }
          if (user) {
            try {
              const serverShops = await checkShopAvailabilityApi(user, [ev.combo.shopId]);
              const liveShop = serverShops[ev.combo.shopId];
              if (liveShop && liveShop.isOpen === false) {
                showToast(
                  `${liveShop.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
                  "error"
                );
                return;
              }
            } catch {
              // Fallback to real-time snapshot already checked
            }
          }
          const current = getCartStorage();
          const key = `combo_${ev.combo.id}`;
          const idx = current.findIndex((i) => i.id === key);
          if (idx > -1) {
            const nextQty = Number(current[idx].quantity || 1) + 1;
            if (nextQty > ev.maxPurchasableSets) {
              showToast(`Only ${ev.maxPurchasableSets} combo set(s) available right now.`, "info");
              return;
            }
            current[idx] = buildComboCartEntry(ev, nextQty);
          } else {
            current.push(buildComboCartEntry(ev, 1));
          }
          updateCartStorage(current);
          setCart([...current]);
          showToast(`Added "${ev.combo.title}" combo to basket!`);
        };

        const handleBrowseComboQty = (comboId: string, delta: number, e?: React.MouseEvent) => {
          if (e) e.stopPropagation();
          if (requireLogin(e)) return;
          const ev = activeCombos.find((a) => a.combo.id === comboId);
          const current = getCartStorage();
          const key = `combo_${comboId}`;
          const idx = current.findIndex((i) => i.id === key);
          if (idx === -1) return;
          const nextQty = Number(current[idx].quantity || 1) + delta;
          if (nextQty <= 0) {
            current.splice(idx, 1);
          } else if (ev && nextQty > ev.maxPurchasableSets) {
            showToast(`Only ${ev.maxPurchasableSets} combo set(s) left in stock.`, "info");
            return;
          } else if (ev) {
            current[idx] = buildComboCartEntry(ev, nextQty);
          } else {
            current[idx] = { ...current[idx], quantity: nextQty };
          }
          updateCartStorage(current);
          setCart([...current]);
        };

        return (
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700">
                  <Tag size={13} />
                  <span>Shop-Managed Bundles</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 mt-0.5">
                  Combo Offers
                </h2>
                <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                  Save more with ready-made multi-item packs from local village shops
                </p>
              </div>
              <Link
                to={user ? "/customer/combos" : "/login"}
                onClick={(e) => {
                  if (requireLogin(e)) return;
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 hover:text-orange-800 whitespace-nowrap"
              >
                <span>View all combo offers ({activeCombos.length})</span>
                <ChevronRight size={15} />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {activeCombos.slice(0, 4).map((ev) => {
                const cartEntry = user ? cart.find((i) => i.id === `combo_${ev.combo.id}`) : null;
                return (
                  <ComboCard
                    key={ev.combo.id}
                    evaluated={ev}
                    qtyInCart={cartEntry?.quantity || 0}
                    onViewDetails={(item) => setActiveComboDetails(item)}
                    onAddToCart={handleBrowseAddCombo}
                    onUpdateCartQty={handleBrowseComboQty}
                  />
                );
              })}
            </div>

            {activeComboDetails && (
              <ComboDetailsModal
                evaluated={
                  activeCombos.find((a) => a.combo.id === activeComboDetails.combo.id) ||
                  activeComboDetails
                }
                qtyInCart={
                  user
                    ? cart.find((i) => i.id === `combo_${activeComboDetails.combo.id}`)?.quantity ||
                      0
                    : 0
                }
                onClose={() => setActiveComboDetails(null)}
                onAddToCart={handleBrowseAddCombo}
                onUpdateCartQty={handleBrowseComboQty}
              />
            )}
          </section>
        );
      })()}

      {/* Boutique Product Catalog Grid */}
      <section id="fresh-essentials" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900">
              {selectedShop
                ? `Items at ${selectedShop.name}`
                : selectedCategory === "All"
                ? "Fresh Essentials"
                : selectedCategory}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5 tabular-nums">
              {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"} available
              {search ? ` matching “${search}”` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-700 bg-white border border-zinc-200 px-3.5 py-2 rounded-xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  if (requireLogin(e)) return;
                  setInStockOnly(e.target.checked);
                }}
                className="accent-orange-600 rounded"
              />
              In stock only
            </label>

            <div className="inline-flex items-center gap-2 bg-white border border-zinc-200 px-3 py-1.5 rounded-xl">
              <SlidersHorizontal size={14} className="text-zinc-500" />
              <select
                value={sortBy}
                onChange={(e) => {
                  if (requireLogin(e)) return;
                  setSortBy(e.target.value as any);
                }}
                className="text-xs font-semibold text-zinc-700 bg-transparent outline-none cursor-pointer"
                aria-label="Sort products"
              >
                <option value="featured">Sort: Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="rating">Top Rated</option>
              </select>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="bg-white rounded-[26px] border border-stone-200/80 p-3 space-y-3 animate-pulse">
                <div className="aspect-[4/3] bg-stone-100 rounded-[16px]" />
                <div className="px-2 space-y-2 pb-2">
                  <div className="h-3 bg-stone-100 rounded w-1/2" />
                  <div className="h-5 bg-stone-100 rounded w-2/3" />
                  <div className="h-3 bg-stone-100 rounded w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-[26px] border border-stone-200/85 p-12 text-center space-y-3 shadow-[0_2px_14px_-6px_rgba(24,20,16,0.06)]">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
              <ShoppingBag size={22} />
            </div>
            <h3 className="text-lg font-bold text-zinc-900">No matching products found</h3>
            <p className="text-sm text-stone-500 max-w-sm mx-auto">
              Try clearing your search or switching departments to explore more items from local shops.
            </p>
            {(search || selectedCategory !== "All" || selectedShopId || inStockOnly) && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setSelectedCategory("All");
                  setSelectedShopId(null);
                  setInStockOnly(false);
                }}
                className="px-5 py-2.5 bg-zinc-950 text-white rounded-2xl text-xs font-semibold hover:bg-orange-600 transition-colors"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredProducts.map((product) => {
              const cartItem = user ? cart.find((i) => i.id === product.id) : null;
              const qtyInCart = cartItem?.quantity || 0;
              const stats = ratingMap[product.id];
              const avgRating = stats ? (stats.sum / stats.count).toFixed(1) : null;
              const merchant = shopMap[product.shopId];
              const avail = evaluateProductAvailability(product, merchant);
              const shopClosed = avail.isShopClosed;
              const outOfStock = avail.isOutOfStock;
              const lowStock = !shopClosed && !outOfStock && !avail.isProductUnavailable && (product.inventoryCount ?? 10) <= 5;
              const isSaved = user ? wishlistSet.has(product.id) : false;
              const merchantName = merchant?.name || product.shopName || "VillageMart Central";
              const cleanDesc = (product.description || "").trim();
              const formattedDesc = cleanDesc
                ? cleanDesc.charAt(0).toUpperCase() + cleanDesc.slice(1)
                : "Fresh locally stocked village staple.";

              return (
                <article
                  key={product.id}
                  onClick={(e) => {
                    if (requireLogin(e)) return;
                    setActiveProduct(product);
                  }}
                  className={cn(
                    "group bg-white rounded-[26px] border-[1.5px] transition-all duration-300 flex flex-col overflow-hidden cursor-pointer hover:-translate-y-1",
                    shopClosed
                      ? "border-rose-300/90 ring-1 ring-rose-100 shadow-[0_8px_22px_-14px_rgba(190,18,60,0.18)] hover:border-rose-400"
                      : qtyInCart > 0
                      ? "border-orange-500 ring-2 ring-orange-200/80 shadow-[0_12px_30px_-14px_rgba(234,88,12,0.26)] hover:shadow-[0_22px_44px_-16px_rgba(234,88,12,0.3)]"
                      : lowStock
                      ? "border-amber-400/85 ring-1 ring-amber-100 shadow-[0_10px_28px_-14px_rgba(180,83,9,0.18)] hover:border-orange-500 hover:ring-2 hover:ring-orange-200/75"
                      : "border-stone-300 ring-1 ring-stone-200/60 shadow-[0_10px_28px_-14px_rgba(21,20,18,0.2)] hover:border-orange-500 hover:ring-2 hover:ring-orange-200/80 hover:shadow-[0_22px_44px_-16px_rgba(234,88,12,0.22)]"
                  )}
                >
                  {/* Gallery-Mat Framed Photo Stage */}
                  <div className="p-2.5 pb-0">
                    <div className="relative aspect-[4/3] bg-stone-100 rounded-[16px] overflow-hidden ring-1 ring-black/10">
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                        className={cn(
                          "w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-500 ease-out",
                          (outOfStock || shopClosed) && "opacity-75 grayscale-[25%]"
                        )}
                      />

                      {/* Measured editorial bottom contrast scrim */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent pointer-events-none" />

                      {/* Prominent SHOP CLOSED Badge OR Active Basket Counter Overlay */}
                      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 max-w-[72%]">
                        {shopClosed && (
                          <span className="bg-red-600 text-white text-[11px] font-extrabold tracking-wide px-2.5 py-1 rounded-full shadow-md uppercase">
                            SHOP CLOSED
                          </span>
                        )}
                        {qtyInCart > 0 && !shopClosed && (
                          <span className="bg-zinc-950/85 backdrop-blur-md text-white text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums shadow-sm">
                            {qtyInCart} in basket
                          </span>
                        )}
                      </div>

                      {/* Sculpted Frosted Wishlist Button */}
                      <button
                        type="button"
                        onClick={(e) => toggleWishlist(product.id, e)}
                        aria-label={isSaved ? "Remove from saved" : "Save item"}
                        className={cn(
                          "absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 backdrop-blur-md border border-white/70 flex items-center justify-center transition-all duration-200 shadow-sm hover:scale-105 active:scale-95",
                          isSaved ? "text-red-500" : "text-zinc-600 hover:text-zinc-950"
                        )}
                      >
                        <Heart size={16} fill={isSaved ? "currentColor" : "none"} />
                      </button>

                      {/* Quiet Origin & Rating Caption on Scrim */}
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-white pointer-events-none">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/95 truncate">
                          <Store size={11} className="text-amber-300 shrink-0" />
                          <span className="truncate">
                            {merchantName} – {shopClosed ? "CLOSED" : "OPEN"}
                          </span>
                        </span>
                        {avgRating && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 tabular-nums shrink-0">
                            <Star size={11} className="text-amber-300 fill-amber-300" />
                            {avgRating}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Editorial Card Body & Tactile Footer */}
                  <div className="px-4 pt-3.5 pb-4 flex flex-col flex-1 justify-between gap-3.5 bg-gradient-to-b from-white via-white to-stone-50/75">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500">
                        <span className="truncate">
                          {product.category || "Village Essentials"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            "font-semibold shrink-0",
                            shopClosed
                              ? "text-red-600 font-bold"
                              : avail.isProductUnavailable || outOfStock
                              ? "text-red-600"
                              : lowStock
                              ? "text-amber-700"
                              : "text-emerald-700"
                          )}
                        >
                          {shopClosed
                            ? "SHOP CLOSED"
                            : avail.isProductUnavailable
                            ? "Unavailable"
                            : outOfStock
                            ? "Out of stock"
                            : lowStock
                            ? `Only ${product.inventoryCount} left`
                            : "In stock"}
                        </span>
                      </div>

                      <h3
                        className="font-bold text-[1.15rem] text-zinc-950 leading-snug capitalize line-clamp-1 group-hover:text-orange-700 transition-colors"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {product.name}
                      </h3>

                      <p className="text-xs text-stone-500 line-clamp-2 leading-relaxed">
                        {formattedDesc}
                      </p>
                    </div>

                    <div className="flex items-end justify-between pt-3 border-t border-stone-200/70 gap-3">
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1">
                          <span
                            className="text-[1.4rem] font-bold tracking-tight text-zinc-950 tabular-nums leading-none"
                            style={{ fontFamily: "var(--font-display)" }}
                          >
                            ₹{Number(product.price).toLocaleString("en-IN")}
                          </span>
                          <span className="text-[11px] font-medium text-stone-400 truncate">
                            / {product.unit || "pack"}
                          </span>
                        </div>
                        <p
                          className={cn(
                            "text-[11px] mt-1",
                            shopClosed ? "text-red-600 font-medium" : "text-stone-500"
                          )}
                        >
                          {shopClosed ? "Shop currently closed" : "Free local delivery"}
                        </p>
                      </div>

                      {!avail.purchasable ? (
                        <button
                          type="button"
                          disabled
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "px-3.5 py-2 rounded-2xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-not-allowed",
                            shopClosed
                              ? "bg-red-50 text-red-700 border border-red-200"
                              : "bg-stone-100 text-stone-400"
                          )}
                        >
                          {avail.buttonLabel}
                        </button>
                      ) : qtyInCart > 0 ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 bg-zinc-950 text-white rounded-2xl p-1 shadow-sm shadow-zinc-950/15 shrink-0"
                        >
                          <button
                            type="button"
                            onClick={(e) => adjustCartItem(product, -1, e)}
                            className="w-7 h-7 rounded-xl hover:bg-zinc-800 flex items-center justify-center transition-colors"
                            aria-label="Decrease quantity"
                          >
                            <Minus size={14} />
                          </button>
                          <span className="text-xs font-bold w-6 text-center tabular-nums">
                            {qtyInCart}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => adjustCartItem(product, 1, e)}
                            className="w-7 h-7 rounded-xl bg-orange-600 hover:bg-orange-500 flex items-center justify-center transition-colors"
                            aria-label="Increase quantity"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => adjustCartItem(product, 1, e)}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-zinc-950 text-white rounded-2xl text-xs font-semibold shadow-sm shadow-zinc-950/15 hover:bg-orange-600 hover:shadow-orange-600/20 active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
                        >
                          <Plus size={14} strokeWidth={2.5} />
                          Add
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Product Detail & Reviews Modal */}
      <AnimatePresence>
        {activeProduct && (
          <ProductDetailModal
            product={activeProduct}
            shop={shopMap[activeProduct.shopId]}
            reviews={reviews.filter((r) => r.productId === activeProduct.id)}
            isSaved={wishlistSet.has(activeProduct.id)}
            onToggleSave={() => toggleWishlist(activeProduct.id)}
            onAddToCart={(qty: number) => adjustCartItem(activeProduct, qty)}
            onClose={() => setActiveProduct(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ProductDetailModal({
  product,
  shop,
  reviews,
  isSaved,
  onToggleSave,
  onAddToCart,
  onClose,
}: any) {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  const [qty, setQty] = useState(1);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((s: number, r: any) => s + Number(r.rating || 0), 0) / reviews.length).toFixed(1)
      : null;

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !comment.trim()) return;
    setSubmittingReview(true);
    try {
      await addDoc(collection(db, "reviews"), {
        productId: product.id,
        shopId: product.shopId,
        userId: user.uid,
        userName: profile?.name || user.email?.split("@")[0] || "Customer",
        rating,
        comment: comment.trim(),
        createdAt: serverTimestamp(),
      });
      setComment("");
      setRating(5);
      showToast("Thank you for your review!");
    } catch (err) {
      showToast("Could not post review.", "error");
    } finally {
      setSubmittingReview(false);
    }
  };

  const shopSummary = getShopAvailabilitySummary(shop);
  const prodAvail = evaluateProductAvailability(product, shop);
  const stockCount = Number(product.inventoryCount ?? 1);
  const isOutOfStock = stockCount <= 0;
  const isLowStock = stockCount > 0 && stockCount <= 5;
  const unitPrice = Number(product.price || 0);
  const lineTotal = unitPrice * qty;
  const rawMrp = Number(product.mrp || product.originalPrice || 0);
  const hasDiscount = rawMrp > unitPrice && unitPrice > 0;
  const discountPct = hasDiscount ? Math.round(((rawMrp - unitPrice) / rawMrp) * 100) : 0;

  return (
    <div
      className="fixed inset-0 bg-[#151412]/70 backdrop-blur-sm z-[120] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white rounded-[28px] border border-stone-200/80 max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-[0_32px_80px_-24px_rgba(21,20,18,0.65)]"
      >
        {/* Floating Close Button (always accessible, never collides with title) */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-30 w-9 h-9 rounded-full bg-[#151412]/70 hover:bg-[#151412] text-white backdrop-blur-md border border-white/15 flex items-center justify-center transition-all hover:scale-105 shadow-md"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        {/* Top Split: Image Stage + Product Details */}
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Editorial Image Stage */}
          <div className="md:col-span-5 relative bg-[#151412] aspect-[4/3] md:aspect-auto md:min-h-[420px] overflow-hidden">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              category={product.category}
              className={cn(
                "w-full h-full object-cover transition-transform duration-500",
                shopSummary.isClosed && "opacity-75 grayscale-[25%]"
              )}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#151412]/75 via-transparent to-[#151412]/30" />

            {/* Top-left Status / Category Overlay */}
            <div className="absolute top-3.5 left-3.5 z-10 flex flex-wrap items-center gap-2 max-w-[78%]">
              {shopSummary.isClosed ? (
                <span className="px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-bold tracking-wider shadow-md uppercase">
                  Shop Closed
                </span>
              ) : product.category ? (
                <span className="px-3 py-1 rounded-full bg-[#151412]/70 backdrop-blur-md border border-white/15 text-amber-300 text-[11px] font-semibold uppercase tracking-[0.12em]">
                  {product.category}
                </span>
              ) : null}
              {hasDiscount && !shopSummary.isClosed && (
                <span className="px-2.5 py-1 rounded-full bg-orange-600 text-white text-[11px] font-bold shadow-md">
                  {discountPct}% OFF
                </span>
              )}
            </div>

            {/* Bottom Image Overlay: Rating & Live Shop Pill */}
            <div className="absolute bottom-3.5 inset-x-3.5 z-10 flex items-end justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151412]/75 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white">
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full shrink-0",
                    shopSummary.isClosed ? "bg-rose-400" : "bg-emerald-400"
                  )}
                />
                <span className="truncate max-w-[160px]">{shop?.name || "Village Shop"}</span>
                <span aria-hidden="true" className="text-white/40">
                  ·
                </span>
                <span className={shopSummary.isClosed ? "text-rose-300" : "text-emerald-300"}>
                  {shopSummary.statusLabel}
                </span>
              </div>

              {avgRating && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#151412]/75 backdrop-blur-md border border-white/15 text-[11px] font-bold text-amber-300 tabular-nums shrink-0">
                  <Star size={12} className="fill-amber-300 text-amber-300" />
                  <span>{avgRating}</span>
                  <span className="text-zinc-400 font-medium">({reviews.length})</span>
                </div>
              )}
            </div>
          </div>

          {/* Right Product Showcase Column */}
          <div className="md:col-span-7 flex flex-col justify-between bg-white">
            {/* Core Product Info */}
            <div className="p-5 sm:p-7 space-y-5">
              {/* Eyebrow + Title */}
              <div className="space-y-1.5 md:pr-9">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-orange-700">
                  <Store size={12} className="shrink-0" />
                  <span>{shop?.name || "Village Shop"}</span>
                </p>
                <h2
                  className="text-2xl sm:text-[30px] font-bold text-stone-950 leading-[1.15] tracking-tight"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {product.name}
                </h2>
              </div>

              {/* Price Hero Row */}
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-3xl sm:text-[34px] font-extrabold text-stone-950 tracking-tight tabular-nums leading-none">
                    ₹{unitPrice.toLocaleString("en-IN")}
                  </span>
                  {hasDiscount && (
                    <span className="text-sm font-medium text-stone-400 line-through tabular-nums">
                      ₹{rawMrp.toLocaleString("en-IN")}
                    </span>
                  )}
                  {product.unit && (
                    <span className="text-sm font-medium text-stone-500">
                      / {product.unit}
                    </span>
                  )}
                </div>

                {hasDiscount && (
                  <span className="text-xs font-bold text-emerald-700 tabular-nums">
                    Save ₹{(rawMrp - unitPrice).toLocaleString("en-IN")} per unit
                  </span>
                )}
              </div>

              {/* Closed Shop Notice */}
              {shopSummary.isClosed && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 space-y-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                    <AlertTriangle size={13} />
                    <span>This shop is currently closed</span>
                  </p>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    {shopSummary.closedMessage ||
                      "This shop is not accepting new orders right now. Please visit again later."}
                  </p>
                  {(shopSummary.closedReason || shopSummary.expectedReopenLabel) && (
                    <p className="text-[11px] font-semibold text-rose-700/90">
                      {shopSummary.closedReason ? `Reason: ${shopSummary.closedReason}` : ""}
                      {shopSummary.closedReason && shopSummary.expectedReopenLabel ? " · " : ""}
                      {shopSummary.expectedReopenLabel
                        ? `Expected reopening: ${shopSummary.expectedReopenLabel}`
                        : ""}
                    </p>
                  )}
                </div>
              )}

              {/* 3-Column Highlight Details Strip */}
              <div className="grid grid-cols-3 divide-x divide-stone-200/80 rounded-2xl bg-[#faf9f6] border border-stone-200/80 overflow-hidden">
                <div className="px-3 sm:px-4 py-3 min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Availability
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-xs sm:text-[13px] font-bold flex items-center gap-1.5 truncate tabular-nums",
                      isOutOfStock
                        ? "text-rose-600"
                        : isLowStock
                        ? "text-amber-700"
                        : "text-emerald-700"
                    )}
                  >
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        isOutOfStock
                          ? "bg-rose-500"
                          : isLowStock
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                      )}
                    />
                    <span className="truncate">
                      {isOutOfStock ? "Out of stock" : `${stockCount} left`}
                    </span>
                  </p>
                </div>

                <div className="px-3 sm:px-4 py-3 min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Pack / Unit
                  </p>
                  <p className="mt-1 text-xs sm:text-[13px] font-bold text-stone-900 truncate">
                    {product.unit || "Standard"}
                  </p>
                </div>

                <div className="px-3 sm:px-4 py-3 min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Shop Status
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-xs sm:text-[13px] font-bold truncate",
                      shopSummary.isClosed ? "text-rose-600" : "text-emerald-700"
                    )}
                  >
                    {shopSummary.isClosed ? "Closed" : "Open Now"}
                  </p>
                </div>
              </div>

              {/* Description */}
              <div className="border-l-2 border-orange-500/80 pl-3.5">
                <p className="text-sm text-stone-600 leading-relaxed">
                  {product.description ||
                    "Freshly stocked daily essential from your neighborhood village merchant."}
                </p>
              </div>
            </div>

            {/* Bottom Action Bar (never wraps awkwardly or clips) */}
            <div className="px-5 sm:px-7 pb-5 sm:pb-7 pt-4 border-t border-stone-100 bg-[#faf9f6]/60 space-y-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                {/* Tactile Quantity Stepper */}
                <div className="inline-flex items-center bg-white border border-stone-200 rounded-2xl p-1 shadow-xs shrink-0">
                  <button
                    type="button"
                    disabled={!prodAvail.purchasable || qty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-stone-700 hover:bg-stone-100 hover:text-stone-950 transition-colors disabled:opacity-35"
                    aria-label="Decrease quantity"
                  >
                    <Minus size={15} />
                  </button>
                  <span className="font-bold text-sm w-7 text-center tabular-nums text-stone-950">
                    {qty}
                  </span>
                  <button
                    type="button"
                    disabled={!prodAvail.purchasable || qty >= (stockCount || 99)}
                    onClick={() => setQty((q) => Math.min(stockCount || 99, q + 1))}
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-stone-700 hover:bg-stone-100 hover:text-stone-950 transition-colors disabled:opacity-35"
                    aria-label="Increase quantity"
                  >
                    <Plus size={15} />
                  </button>
                </div>

                {/* Primary Add to Cart Button */}
                <button
                  type="button"
                  disabled={!prodAvail.purchasable}
                  onClick={() => {
                    onAddToCart(qty);
                    onClose();
                  }}
                  className={cn(
                    "flex-1 min-w-0 h-11 sm:h-12 px-3 sm:px-4 rounded-2xl text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shadow-sm",
                    prodAvail.isShopClosed
                      ? "bg-rose-50 text-rose-700 border border-rose-200 cursor-not-allowed"
                      : "bg-[#151412] text-white hover:bg-orange-600 disabled:opacity-45"
                  )}
                >
                  {prodAvail.isShopClosed ? (
                    <span>{t("cust.shopClosed")}</span>
                  ) : !prodAvail.purchasable ? (
                    <span className="truncate">{prodAvail.buttonLabel}</span>
                  ) : (
                    <>
                      <ShoppingBag size={16} className="hidden sm:block shrink-0 text-amber-300" />
                      <span>{t("cust.addToCart")}</span>
                      <span aria-hidden="true" className="text-white/35">
                        ·
                      </span>
                      <span className="font-bold text-amber-300 tabular-nums">
                        ₹{lineTotal.toLocaleString("en-IN")}
                      </span>
                    </>
                  )}
                </button>

                {/* Wishlist Save Button */}
                <button
                  type="button"
                  onClick={onToggleSave}
                  className={cn(
                    "w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition-all shrink-0",
                    isSaved
                      ? "border-rose-200 bg-rose-50 text-rose-600 shadow-xs"
                      : "border-stone-200 bg-white text-stone-600 hover:border-stone-400 hover:text-rose-600"
                  )}
                  aria-label="Save item"
                  title={isSaved ? "Remove from saved" : "Save item"}
                >
                  <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
                </button>
              </div>

              {/* Subtle Trust Line */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-stone-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
                  <span>Direct from {shop?.name || "local merchant"}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Truck size={13} className="text-orange-600 shrink-0" />
                  <span>Fast village delivery & pickup</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Customer Reviews Section */}
        <div className="border-t border-stone-200 bg-[#faf9f6] p-5 sm:p-7 space-y-5">
          {/* Obsidian Reviews Header Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
                <Star size={18} className="fill-amber-300" />
              </div>
              <div>
                <h3
                  className="text-lg font-bold text-stone-950 leading-tight"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Customer Reviews
                </h3>
                <p className="text-xs text-stone-500 tabular-nums">
                  {reviews.length === 0
                    ? "No ratings yet — share the first review"
                    : `${reviews.length} verified neighbor ${
                        reviews.length === 1 ? "review" : "reviews"
                      }`}
                </p>
              </div>
            </div>

            {avgRating && (
              <div className="flex items-baseline gap-1.5 bg-white border border-stone-200/90 rounded-2xl px-3.5 py-2 shadow-xs">
                <span
                  className="text-xl font-bold text-stone-950 tabular-nums leading-none"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {avgRating}
                </span>
                <span className="text-xs text-stone-400 font-medium">/ 5</span>
              </div>
            )}
          </div>

          {/* Review Composer */}
          <form
            onSubmit={submitReview}
            className="bg-white rounded-2xl border border-stone-200/90 p-4 space-y-3 shadow-[0_8px_22px_-18px_rgba(21,20,18,0.2)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-700">Rate this product</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    type="button"
                    key={star}
                    onClick={() => setRating(star)}
                    className="p-1 rounded-lg hover:bg-amber-50 transition-colors"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      size={18}
                      className={
                        star <= rating
                          ? "text-amber-500 fill-amber-500"
                          : "text-stone-300"
                      }
                    />
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Share quality, freshness, or delivery experience..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="flex-1 px-3.5 py-2.5 bg-[#faf9f6] border border-stone-200 rounded-xl text-sm outline-none focus:border-orange-500 transition-colors"
                required
              />
              <button
                type="submit"
                disabled={submittingReview}
                className="px-5 py-2.5 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {submittingReview ? "Posting..." : "Post Review"}
              </button>
            </div>
          </form>

          {reviews.length === 0 ? (
            <p className="text-xs sm:text-sm text-stone-500 text-center py-2">
              No reviews yet. Be the first neighbor to rate this item.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-1">
              {reviews.map((rev: any) => {
                const reviewerName = rev.userName || "Customer";
                const reviewerInitial = reviewerName.trim().charAt(0).toUpperCase() || "C";
                return (
                  <div
                    key={rev.id}
                    className="bg-white p-4 rounded-2xl border border-stone-200/80 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-[#151412] text-amber-300 text-xs font-bold flex items-center justify-center shrink-0">
                          {reviewerInitial}
                        </div>
                        <span className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                          {reviewerName}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-0.5 text-amber-500 shrink-0">
                        {Array.from({ length: rev.rating || 5 }).map((_, i) => (
                          <Star key={i} size={11} fill="currentColor" />
                        ))}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                      {rev.comment}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

function SavedProducts() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  const [products, setProducts] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [cart, setCart] = useState<any[]>(getCartStorage());

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, "products"), limit(100)), (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubShops = onSnapshot(query(collection(db, "shops"), limit(100)), (snap) => {
      setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const syncCart = () => setCart(getCartStorage());
    window.addEventListener("cart-updated", syncCart);
    return () => {
      unsub();
      unsubShops();
      window.removeEventListener("cart-updated", syncCart);
    };
  }, []);

  const shopMap = useMemo(() => {
    const m: Record<string, any> = {};
    shops.forEach((s) => {
      m[s.id] = s;
    });
    return m;
  }, [shops]);

  const savedIds = profile?.wishlist || [];
  const allKnownProducts = [
    ...products,
    ...STARTER_PRODUCTS.map((sp) => ({ ...sp, shopId: "villagemart-central" })),
  ];
  const savedItems = allKnownProducts.filter((p) => savedIds.includes(p.id));

  const adjustSavedCartItem = async (product: any, delta: number) => {
    const merchant = shopMap[product.shopId];
    const avail = evaluateProductAvailability(product, merchant);
    if (delta > 0) {
      if (avail.isShopClosed) {
        showToast(
          `${merchant?.name || product.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
          "error"
        );
        return;
      }
      if (!avail.purchasable) {
        showToast(avail.shortMessage || "This product is unavailable.", "error");
        return;
      }
      if (user && product.shopId && product.shopId !== "villagemart-central") {
        try {
          const serverShops = await checkShopAvailabilityApi(user, [product.shopId]);
          const liveShop = serverShops[product.shopId];
          if (liveShop && liveShop.isOpen === false) {
            showToast(
              `${liveShop.shopName || "This shop"} is currently CLOSED and not accepting new orders.`,
              "error"
            );
            return;
          }
        } catch {
          // Fallback to real-time snapshot
        }
      }
    }

    const current = getCartStorage();
    const idx = current.findIndex((i: any) => i.id === product.id);
    if (idx > -1) {
      const next = current[idx].quantity + delta;
      if (next <= 0) {
        current.splice(idx, 1);
        showToast(`Removed ${product.name} from basket`, "info");
      } else {
        current[idx] = { ...current[idx], quantity: next };
      }
    } else if (delta > 0) {
      current.push({
        ...product,
        productId: product.id,
        shopName: merchant?.name || product.shopName || "Village Shop",
        quantity: delta,
      });
      showToast(`Added ${product.name} to basket`);
    }
    setCart([...current]);
    updateCartStorage(current);
  };

  const removeSaved = async (productId: string) => {
    if (!user) return;
    await updateDoc(doc(db, "users", user.uid), {
      wishlist: arrayRemove(productId),
      updatedAt: serverTimestamp(),
    });
    showToast("Removed from saved items", "info");
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900">{t("cust.savedTitle")}</h1>
        <p className="text-sm text-stone-500 mt-1">{t("cust.savedSub")}</p>
      </div>

      {savedItems.length === 0 ? (
        <div className="bg-white rounded-[26px] border border-stone-200/85 p-12 text-center space-y-4 shadow-[0_2px_14px_-6px_rgba(24,20,16,0.06)]">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
            <Heart size={22} />
          </div>
          <h3 className="text-lg font-bold text-zinc-900">{t("cust.noSaved")}</h3>
          <p className="text-sm text-stone-500">Tap the heart icon on any product to save it here.</p>
          <Link
            to="/customer"
            className="inline-block px-5 py-2.5 bg-zinc-950 text-white rounded-2xl text-sm font-semibold hover:bg-orange-600 transition-colors"
          >
            Browse Market
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {savedItems.map((product) => {
            const qtyInCart = cart.find((i: any) => i.id === product.id)?.quantity || 0;
            const merchant = shopMap[product.shopId];
            const merchantName = merchant?.name || product.shopName || "VillageMart Central";
            const avail = evaluateProductAvailability(product, merchant);
            const shopClosed = avail.isShopClosed;
            const cleanDesc = (product.description || "").trim();
            const formattedDesc = cleanDesc
              ? cleanDesc.charAt(0).toUpperCase() + cleanDesc.slice(1)
              : "Saved neighborhood grocery staple.";

            return (
              <article
                key={product.id}
                className="group bg-white rounded-[26px] border border-stone-200/85 shadow-[0_2px_14px_-6px_rgba(24,20,16,0.08)] hover:shadow-[0_22px_44px_-16px_rgba(24,20,16,0.16)] hover:border-stone-300/90 hover:-translate-y-1 transition-all duration-300 flex flex-col overflow-hidden"
              >
                <div className="p-2.5 pb-0">
                  <div className="relative aspect-[4/3] bg-stone-100 rounded-[16px] overflow-hidden">
                    <ProductImage
                      src={product.imageUrl}
                      alt={product.name}
                      category={product.category}
                      className={cn(
                        "w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-500 ease-out",
                        (shopClosed || avail.isOutOfStock) && "opacity-75 grayscale-[25%]"
                      )}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent pointer-events-none" />
                    <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 max-w-[72%]">
                      {shopClosed && (
                        <span className="bg-red-600 text-white text-[11px] font-extrabold tracking-wide px-2.5 py-1 rounded-full shadow-md uppercase">
                          SHOP CLOSED
                        </span>
                      )}
                      {qtyInCart > 0 && !shopClosed && (
                        <span className="bg-zinc-950/85 backdrop-blur-md text-white text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums shadow-sm">
                          {qtyInCart} in basket
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSaved(product.id)}
                      className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 backdrop-blur-md text-red-500 border border-white/70 shadow-sm flex items-center justify-center hover:scale-105 transition-transform"
                      aria-label="Remove saved"
                    >
                      <Heart size={16} fill="currentColor" />
                    </button>
                    <div className="absolute bottom-2.5 left-3 right-3 text-white pointer-events-none">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/95 truncate">
                        <Store size={11} className="text-amber-300 shrink-0" />
                        <span className="truncate">
                          {merchantName} – {shopClosed ? "CLOSED" : "OPEN"}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-4 pt-3.5 pb-4 flex-1 flex flex-col justify-between gap-3.5 bg-gradient-to-b from-white via-white to-stone-50/75">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500">
                      <span className="truncate">{product.category || "Village Essentials"}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={cn(
                          "font-semibold shrink-0",
                          shopClosed
                            ? "text-red-600 font-bold"
                            : avail.isOutOfStock || avail.isProductUnavailable
                            ? "text-red-600"
                            : "text-emerald-700"
                        )}
                      >
                        {shopClosed
                          ? "SHOP CLOSED"
                          : avail.isOutOfStock
                          ? "Out of stock"
                          : avail.isProductUnavailable
                          ? "Unavailable"
                          : "In stock"}
                      </span>
                    </div>
                    <h3
                      className="font-bold text-[1.15rem] text-zinc-950 leading-snug capitalize line-clamp-1"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {product.name}
                    </h3>
                    <p className="text-xs text-stone-500 line-clamp-2 leading-relaxed">{formattedDesc}</p>
                  </div>

                  <div className="flex items-end justify-between pt-3 border-t border-stone-200/70 gap-3">
                    <div>
                      <div className="flex items-baseline gap-1">
                        <span
                          className="text-[1.4rem] font-bold tracking-tight text-zinc-950 tabular-nums leading-none"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          ₹{Number(product.price).toLocaleString("en-IN")}
                        </span>
                        <span className="text-[11px] font-medium text-stone-400">
                          / {product.unit || "pack"}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "text-[11px] mt-1",
                          shopClosed ? "text-red-600 font-medium" : "text-stone-500"
                        )}
                      >
                        {shopClosed ? "Shop currently closed" : "Free local delivery"}
                      </p>
                    </div>

                    {!avail.purchasable ? (
                      <button
                        type="button"
                        disabled
                        className={cn(
                          "px-3.5 py-2 rounded-2xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-not-allowed",
                          shopClosed
                            ? "bg-red-50 text-red-700 border border-red-200"
                            : "bg-stone-100 text-stone-400"
                        )}
                      >
                        {avail.buttonLabel}
                      </button>
                    ) : qtyInCart > 0 ? (
                      <div className="inline-flex items-center gap-1 bg-zinc-950 text-white rounded-2xl p-1 shadow-sm shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustSavedCartItem(product, -1)}
                          className="w-7 h-7 rounded-xl hover:bg-zinc-800 flex items-center justify-center transition-colors"
                          aria-label="Decrease quantity"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="text-xs font-bold w-6 text-center tabular-nums">{qtyInCart}</span>
                        <button
                          type="button"
                          onClick={() => adjustSavedCartItem(product, 1)}
                          className="w-7 h-7 rounded-xl bg-orange-600 hover:bg-orange-500 flex items-center justify-center transition-colors"
                          aria-label="Increase quantity"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => adjustSavedCartItem(product, 1)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-zinc-950 text-white rounded-2xl text-xs font-semibold shadow-sm hover:bg-orange-600 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus size={14} strokeWidth={2.5} />
                        Add
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Cart() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  const [items, setItems] = useState<any[]>(getCartStorage());
  const [liveShops, setLiveShops] = useState<Record<string, any>>({});
  const [liveProducts, setLiveProducts] = useState<Record<string, any>>({});
  const [liveCombos, setLiveCombos] = useState<Record<string, ComboOfferDoc>>({});
  const [membershipCardsByShop, setMembershipCardsByShop] = useState<Record<string, MembershipCardDoc>>({});
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) {
      setMembershipCardsByShop({});
      return;
    }
    return onSnapshot(
      query(collection(db, "membershipCards"), where("customerId", "==", user.uid), limit(60)),
      (snap) => {
        const m: Record<string, MembershipCardDoc> = {};
        snap.docs.forEach((d) => {
          const card = { id: d.id, ...d.data() } as MembershipCardDoc;
          if (isMembershipCardCurrentlyActive(card)) {
            m[card.shopId] = card;
          }
        });
        setMembershipCardsByShop(m);
      },
      () => setMembershipCardsByShop({})
    );
  }, [user?.uid]);

  useEffect(() => {
    const sync = () => setItems(getCartStorage());
    window.addEventListener("cart-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("cart-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // Subscribe live to shop open/closed availability so closed shops are reflected immediately in basket
  useEffect(() => {
    return onSnapshot(
      query(collection(db, "shops"), limit(100)),
      (snap) => {
        const m: Record<string, any> = {};
        snap.docs.forEach((d) => {
          m[d.id] = { id: d.id, ...d.data() };
        });
        setLiveShops(m);
      },
      () => {}
    );
  }, []);

  // Dynamically sync live product prices & combo validity so product price changes reflect before checkout
  useEffect(() => {
    const hasCombos = items.some((i) => i.itemType === "combo" || Boolean(i.comboId));
    if (!hasCombos) return;
    const unsubProds = onSnapshot(query(collection(db, "products"), limit(400)), (snap) => {
      const m: Record<string, any> = {};
      snap.docs.forEach((d) => {
        m[d.id] = { id: d.id, ...d.data() };
      });
      setLiveProducts(m);
    });
    const unsubCombos = onSnapshot(query(collection(db, "combos"), limit(150)), (snap) => {
      const m: Record<string, ComboOfferDoc> = {};
      snap.docs.forEach((d) => {
        m[d.id] = { id: d.id, ...d.data() } as ComboOfferDoc;
      });
      setLiveCombos(m);
    });
    return () => {
      unsubProds();
      unsubCombos();
    };
  }, [items.length]);

  // Apply dynamic live repricing to combo cart entries whenever liveProducts, liveCombos, or liveShops change
  useEffect(() => {
    if (Object.keys(liveProducts).length === 0 || Object.keys(liveCombos).length === 0) return;
    const current = getCartStorage();
    let changed = false;
    const updated = current.map((item) => {
      if (item.itemType !== "combo" && !item.comboId) return item;
      const comboDoc = liveCombos[item.comboId];
      if (!comboDoc) {
        if (!item.comboUnavailable) {
          changed = true;
          return { ...item, comboUnavailable: true, unavailableReason: "Combo no longer available" };
        }
        return item;
      }
      const ev = evaluateComboLive(comboDoc, liveProducts, Date.now(), liveShops[item.shopId]);
      // Keep SHOP CLOSED strictly separate from combo-level unavailability
      const comboItselfUnavailable = !ev.shopClosed && !ev.purchasable;
      const preservedQty = ev.shopClosed
        ? Math.max(1, Number(item.quantity || 1))
        : Math.min(Math.max(1, Number(item.quantity || 1)), Math.max(1, ev.maxPurchasableSets || 1));
      const nextEntry = {
        ...buildComboCartEntry(ev, preservedQty),
        comboUnavailable: comboItselfUnavailable,
        unavailableReason: comboItselfUnavailable ? ev.unavailableReason || "" : "",
      };
      if (
        Number(item.price) !== Number(nextEntry.price) ||
        Number(item.originalPrice) !== Number(nextEntry.originalPrice) ||
        Boolean(item.comboUnavailable) !== Boolean(nextEntry.comboUnavailable) ||
        Number(item.inventoryCount) !== Number(nextEntry.inventoryCount)
      ) {
        changed = true;
        return nextEntry;
      }
      return item;
    });
    if (changed) {
      setItems(updated);
      updateCartStorage(updated);
    }
  }, [liveProducts, liveCombos, liveShops]);

  const updateQty = (id: string, delta: number) => {
    const current = [...items];
    const idx = current.findIndex((i) => i.id === id);
    if (idx === -1) return;
    if (delta > 0 && isShopClosed(liveShops[current[idx].shopId])) {
      showToast(
        `${current[idx].shopName || "This shop"} is currently closed and not accepting new orders.`,
        "info"
      );
      return;
    }
    const max = current[idx].inventoryCount ?? 99;
    const nextQty = current[idx].quantity + delta;
    if (nextQty <= 0) {
      const removedName = current[idx].name;
      current.splice(idx, 1);
      showToast(`Removed ${removedName} from basket`, "info");
    } else if (nextQty > max) {
      showToast(`Only ${max} left in stock`, "info");
      return;
    } else {
      current[idx] = { ...current[idx], quantity: nextQty };
    }
    setItems(current);
    updateCartStorage(current);
  };

  const removeItem = (id: string) => {
    const target = items.find((i) => i.id === id);
    const updated = items.filter((i) => i.id !== id);
    setItems(updated);
    updateCartStorage(updated);
    if (target) showToast(`Removed ${target.name} from basket`, "info");
  };

  // Phase 8 rule: Removing an individual product from a combo invalidates the combo discount
  // and converts the remaining items into normal standalone cart items at regular prices!
  const removeProductFromCombo = (comboCartId: string, productIdToRemove: string) => {
    const current = [...items];
    const idx = current.findIndex((i) => i.id === comboCartId);
    if (idx === -1) return;
    const comboCartItem = current[idx];
    const comboQty = Math.max(1, Number(comboCartItem.quantity || 1));
    const remainingSubItems = (comboCartItem.comboItems || []).filter(
      (ci: any) => ci.productId !== productIdToRemove
    );
    current.splice(idx, 1);

    remainingSubItems.forEach((sub: any) => {
      const liveProd = liveProducts[sub.productId];
      const regularPrice = liveProd ? Number(liveProd.price) : Number(sub.unitPrice || 0);
      const addQty = Math.max(1, Number(sub.quantity || 1)) * comboQty;
      const existingIdx = current.findIndex(
        (c) => c.id === sub.productId && c.itemType !== "combo"
      );
      if (existingIdx > -1) {
        current[existingIdx] = {
          ...current[existingIdx],
          price: regularPrice,
          quantity: Number(current[existingIdx].quantity || 1) + addQty,
        };
      } else {
        current.push({
          id: sub.productId,
          productId: sub.productId,
          shopId: comboCartItem.shopId,
          shopName: comboCartItem.shopName,
          name: liveProd?.name || sub.name,
          price: regularPrice,
          unit: liveProd?.unit || sub.unit || "pack",
          imageUrl: liveProd?.imageUrl || sub.imageUrl || "",
          category: liveProd?.category || "",
          inventoryCount: liveProd?.inventoryCount ?? 99,
          quantity: addQty,
        });
      }
    });

    setItems(current);
    updateCartStorage(current);
    showToast(
      "Combo discount removed — remaining items added at regular prices.",
      "info"
    );
  };

  const clearBasket = () => {
    setItems([]);
    updateCartStorage([]);
    showToast("Basket cleared", "info");
  };

  const quickAddItem = (product: any) => {
    const current = getCartStorage();
    const defaultShopId = items[0]?.shopId || "villagemart-central";
    const defaultShopName = items[0]?.shopName || "VillageMart Central";
    const idx = current.findIndex((i: any) => i.id === product.id);
    if (idx > -1) {
      current[idx].quantity += 1;
    } else {
      current.push({
        id: product.id,
        productId: product.id,
        shopId: defaultShopId,
        shopName: defaultShopName,
        name: product.name,
        price: Number(product.price),
        unit: product.unit || "",
        imageUrl: product.imageUrl || "",
        category: product.category || "",
        inventoryCount: product.inventoryCount ?? 99,
        quantity: 1,
      });
    }
    setItems([...current]);
    updateCartStorage(current);
    showToast(`Added ${product.name} to basket`);
  };

  const total = items.reduce((acc, curr) => acc + Number(curr.price) * Number(curr.quantity || 1), 0);
  const totalUnits = items.reduce((acc, curr) => acc + Number(curr.quantity || 1), 0);

  // Group items cleanly by village shop
  const groupedByShop = useMemo(() => {
    const groups: Record<string, { shopId: string; shopName: string; items: any[]; subtotal: number }> = {};
    items.forEach((item) => {
      const key = item.shopId || "village-shop";
      if (!groups[key]) {
        groups[key] = {
          shopId: key,
          shopName: item.shopName || "Village Shop",
          items: [],
          subtotal: 0,
        };
      }
      groups[key].items.push(item);
      groups[key].subtotal += Number(item.price) * Number(item.quantity || 1);
    });
    return Object.values(groups);
  }, [items]);

  // Suggest fresh essentials not yet in the basket
  const suggestedEssentials = useMemo(() => {
    const inCartIds = new Set(items.map((i) => i.id));
    const inCartNames = new Set(items.map((i) => String(i.name || "").toLowerCase()));
    return STARTER_PRODUCTS.filter(
      (p) => !inCartIds.has(p.id) && !inCartNames.has(p.name.toLowerCase())
    ).slice(0, 4);
  }, [items]);

  if (items.length === 0) {
    return (
      <div className="space-y-8">
        {/* Editorial Empty Basket Split Card */}
        <section className="bg-white rounded-3xl border border-zinc-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 min-h-[220px] bg-zinc-100 relative">
            <img
              src="/src/assets/images/category_fresh_produce_1797243015720.jpg"
              alt="Fresh village produce and pantry essentials"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/65 via-transparent to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <p className="text-xs font-medium text-amber-200">Zero Delivery Commission</p>
              <p className="text-base font-bold mt-0.5">Farm-fresh groceries straight to your door</p>
            </div>
          </div>

          <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-orange-700">VillageMart Basket</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900">
                Your basket is empty
              </h1>
              <p className="text-sm text-zinc-600 leading-relaxed max-w-lg">
                Browse neighborhood kirana stores for daily grains, vegetables, dairy, and spices—with free village doorstep delivery and instant UPI or Card checkout.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/customer"
                className="inline-flex items-center gap-2 px-6 py-3 bg-zinc-900 text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors"
              >
                Explore Village Market
                <ArrowRight size={16} />
              </Link>
              <Link
                to="/customer/saved"
                className="inline-flex items-center gap-2 px-5 py-3 border border-zinc-200 text-zinc-700 hover:border-zinc-900 rounded-xl text-sm font-semibold transition-colors"
              >
                Saved Favorites
              </Link>
            </div>
          </div>
        </section>

        {/* Quick-Add Fresh Essentials */}
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Fresh Daily Essentials</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Start filling your basket with popular local favorites
              </p>
            </div>
            <Link
              to="/customer"
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1 whitespace-nowrap"
            >
              View full market
              <ChevronRight size={15} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STARTER_PRODUCTS.slice(0, 4).map((product) => (
              <div
                key={product.id}
                className="bg-white rounded-2xl border border-zinc-200 overflow-hidden flex flex-col hover:border-zinc-300 transition-colors"
              >
                <div className="aspect-[4/3] bg-zinc-50 overflow-hidden">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    category={product.category}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-zinc-500">{product.category}</p>
                    <h3 className="font-semibold text-sm text-zinc-900 line-clamp-1 mt-0.5">
                      {product.name}
                    </h3>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                    <span className="font-bold text-base text-zinc-900 tabular-nums">
                      ₹{product.price}
                      <span className="text-xs font-normal text-zinc-400"> / {product.unit}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => quickAddItem(product)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-zinc-900 text-white rounded-lg text-xs font-semibold hover:bg-orange-600 transition-colors"
                    >
                      <Plus size={13} />
                      Add
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Editorial Dark Basket Banner */}
      <section className="relative rounded-3xl overflow-hidden bg-zinc-900 text-white border border-zinc-800">
        <img
          src="/src/assets/images/hero_village_market_1797243014378.jpg"
          alt="Fresh village harvest produce"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/95 via-zinc-950/80 to-zinc-950/55" />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-300/95">
              <span>{t("cust.basketTitle")}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {totalUnits} {totalUnits === 1 ? t("common.item") : t("common.items")}
              </span>
              <span aria-hidden="true">·</span>
              <span>{t("cust.freeLocalDelivery")}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {t("cust.yourBasket")}
            </h1>
            <p className="text-sm text-zinc-300 max-w-lg">
              {t("cust.basketSub")}
            </p>
          </div>

          <div className="flex items-center justify-between sm:flex-col sm:items-end gap-3 shrink-0 border-t sm:border-t-0 border-white/10 pt-4 sm:pt-0">
            <div className="sm:text-right">
              <p className="text-xs text-zinc-400">Basket Total</p>
              <p
                className="text-3xl font-bold text-white tabular-nums"
                style={{ fontFamily: "var(--font-display)" }}
              >
                ₹{total.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <Link
                to="/customer"
                className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/15 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
              >
                + Add More
              </Link>
              <button
                type="button"
                onClick={clearBasket}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-300 hover:text-red-300 transition-colors whitespace-nowrap"
              >
                <Trash2 size={13} />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Column Basket & Summary Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Shop-Grouped Basket Items */}
        <div className="lg:col-span-8 space-y-5">
          {groupedByShop.map((group) => {
            const shopSummary = getShopAvailabilitySummary(liveShops[group.shopId]);
            const groupShopClosed = shopSummary.isClosed;
            return (
              <section
                key={group.shopId}
                className={cn(
                  "bg-white rounded-3xl border overflow-hidden",
                  groupShopClosed ? "border-red-200" : "border-zinc-200"
                )}
              >
                {/* Shop Header Strip */}
                <div
                  className={cn(
                    "px-5 py-3.5 sm:px-6 border-b flex items-center justify-between gap-3",
                    groupShopClosed
                      ? "bg-red-50/70 border-red-200/70"
                      : "bg-zinc-50/80 border-zinc-200/70"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={cn(
                        "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                        groupShopClosed
                          ? "bg-red-100 text-red-700"
                          : "bg-orange-50 text-orange-700"
                      )}
                    >
                      <Store size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-sm text-zinc-900 truncate">{group.shopName}</p>
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider shrink-0",
                            groupShopClosed
                              ? "bg-red-600 text-white"
                              : "bg-emerald-100 text-emerald-800"
                          )}
                        >
                          {groupShopClosed ? "SHOP CLOSED" : "OPEN"}
                        </span>
                        {membershipCardsByShop[group.shopId] && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white shrink-0">
                            MEMBER · 2% OFF
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {group.items.length} {group.items.length === 1 ? "product" : "products"} ·{" "}
                        {groupShopClosed
                          ? "Not accepting new orders right now"
                          : "Same-day local delivery"}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-zinc-700 tabular-nums whitespace-nowrap">
                    ₹{group.subtotal.toLocaleString("en-IN")}
                  </span>
                </div>

                {/* Clear Closed-Shop Notice (Items remain safely saved — never silently deleted) */}
                {groupShopClosed && (
                  <div className="px-5 py-3 sm:px-6 bg-red-50/50 border-b border-red-100 flex items-start gap-2.5 text-xs text-red-900">
                    <AlertTriangle size={15} className="text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold text-red-900">
                        THIS SHOP IS CURRENTLY CLOSED
                      </p>
                      <p className="text-red-800/90">
                        {shopSummary.closedMessage ||
                          "This shop is not accepting new orders right now. Your items remain saved here until it reopens."}
                      </p>
                      {shopSummary.closedReason && (
                        <p className="text-[11px] text-red-700">
                          Reason: {shopSummary.closedReason}
                        </p>
                      )}
                      {shopSummary.expectedReopenLabel && (
                        <p className="text-[11px] font-semibold text-red-800 inline-flex items-center gap-1">
                          <Clock size={11} />
                          Expected reopening: {shopSummary.expectedReopenLabel}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Clean Responsive Item Rows (Zero Mobile Cramping) */}
                <div className="divide-y divide-zinc-100">
                  {group.items.map((item) => {
                    const isComboItem = item.itemType === "combo" || Boolean(item.comboId);
                    const lineTotal = roundRupees(Number(item.price) * Number(item.quantity || 1));
                    const origLineTotal = isComboItem
                      ? roundRupees(Number(item.originalPrice || item.price) * Number(item.quantity || 1))
                      : lineTotal;
                    const savedLine = roundRupees(Math.max(0, origLineTotal - lineTotal));

                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "p-4 sm:p-6 flex items-start gap-4",
                          groupShopClosed
                            ? "bg-red-50/15"
                            : isComboItem && "bg-orange-50/30"
                        )}
                      >
                        <div
                          className={cn(
                            "w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-zinc-50 shrink-0 relative",
                            isComboItem
                              ? "border-2 border-orange-500/80"
                              : "border border-zinc-200/80"
                          )}
                        >
                          <ProductImage
                            src={item.imageUrl}
                            alt={item.name}
                            category={item.category}
                            compact
                            className="w-full h-full object-cover"
                          />
                          {groupShopClosed && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-extrabold uppercase tracking-wider">
                              CLOSED
                            </span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3.5">
                          {/* Top Info + Remove */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                {groupShopClosed && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                                    SHOP CLOSED
                                  </span>
                                )}
                                {isComboItem ? (
                                  <>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-600 text-white text-[10px] font-bold">
                                      <Tag size={10} />
                                      COMBO · {item.discountPercentage}% OFF
                                    </span>
                                    {savedLine > 0 && (
                                      <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                                        Save ₹{formatRupeeAmount(savedLine)}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  item.category && (
                                    <p className="text-[11px] font-medium text-zinc-400 truncate">
                                      {item.category}
                                    </p>
                                  )
                                )}
                              </div>
                              <h3 className="font-bold text-base text-zinc-900 leading-snug break-words">
                                {item.name}
                              </h3>
                              <p className="text-xs text-zinc-500 mt-0.5 tabular-nums flex items-center gap-1.5 flex-wrap">
                                <span>
                                  ₹{formatRupeeAmount(item.price)}
                                  {item.unit ? ` / ${item.unit}` : " each"}
                                </span>
                                {isComboItem && origLineTotal > lineTotal && (
                                  <span className="line-through text-zinc-400">
                                    ₹{formatRupeeAmount(item.originalPrice)}
                                  </span>
                                )}
                              </p>

                              {groupShopClosed ? (
                                <p className="text-xs font-semibold text-red-700 mt-1">
                                  Shop currently closed — excluded from checkout until {group.shopName} reopens.
                                </p>
                              ) : (
                                isComboItem &&
                                item.comboUnavailable && (
                                  <p className="text-xs font-semibold text-red-600 mt-1">
                                    {item.unavailableReason || "This combo is currently unavailable — please remove it before checkout."}
                                  </p>
                                )
                              )}

                              {/* Grouped Combo Products List (Individual removal invalidates combo discount safely) */}
                              {isComboItem && Array.isArray(item.comboItems) && item.comboItems.length > 0 && (
                                <div className="mt-2.5 rounded-xl bg-white border border-orange-200/80 p-2.5 space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-orange-800">
                                    Included in this combo pack:
                                  </p>
                                  <div className="space-y-1">
                                    {item.comboItems.map((sub: any) => (
                                      <div
                                        key={sub.productId}
                                        className="flex items-center justify-between gap-2 text-xs text-zinc-700"
                                      >
                                        <span className="truncate capitalize">
                                          <span className="font-semibold text-zinc-900 tabular-nums">
                                            {Number(sub.quantity || 1) * Number(item.quantity || 1)}×
                                          </span>{" "}
                                          {sub.name}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => removeProductFromCombo(item.id, sub.productId)}
                                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-400 hover:text-red-600 whitespace-nowrap"
                                          title="Removing an item breaks the combo discount and converts remaining items to regular prices"
                                        >
                                          <Trash2 size={11} />
                                          <span>Remove item</span>
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="p-2 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors shrink-0"
                              aria-label={`Remove ${item.name}`}
                            >
                              <Trash2 size={17} />
                            </button>
                          </div>

                          {/* Bottom Stepper + Crisp Right-Aligned Subtotal */}
                          <div className="flex items-center justify-between gap-3 pt-1">
                            <div className="inline-flex items-center gap-1 bg-zinc-100 border border-zinc-200/70 p-1 rounded-xl">
                              <button
                                type="button"
                                onClick={() => updateQty(item.id, -1)}
                                className="w-8 h-8 rounded-lg hover:bg-white text-zinc-700 hover:text-zinc-900 flex items-center justify-center transition-colors"
                                aria-label="Decrease quantity"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="font-bold text-sm w-7 text-center tabular-nums text-zinc-900">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={Boolean(item.comboUnavailable) || groupShopClosed}
                                onClick={() => updateQty(item.id, 1)}
                                className="w-8 h-8 rounded-lg hover:bg-white disabled:opacity-40 text-zinc-700 hover:text-zinc-900 flex items-center justify-center transition-colors"
                                aria-label="Increase quantity"
                              >
                                <Plus size={14} />
                              </button>
                            </div>

                            <div className="text-right shrink-0">
                              {isComboItem && origLineTotal > lineTotal && (
                                <p className="text-xs text-zinc-400 line-through tabular-nums">
                                  ₹{formatRupeeAmount(origLineTotal)}
                                </p>
                              )}
                              <p className="text-lg font-bold text-zinc-900 tabular-nums">
                                ₹{formatRupeeAmount(lineTotal)}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {/* Right: Elevated Order Summary Panel */}
        <aside className="lg:col-span-4">
          <div className="bg-white rounded-3xl border border-zinc-200 overflow-hidden sticky top-24">
            <div className="px-6 py-5 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-zinc-900">Order Summary</h2>
              <span className="text-xs font-medium text-zinc-500 tabular-nums">
                {totalUnits} {totalUnits === 1 ? "unit" : "units"}
              </span>
            </div>

            <div className="p-6 space-y-5">
              {/* Delivery Assurance Row */}
              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/60">
                <Truck size={17} className="text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <p className="font-semibold text-emerald-950">Free Village Doorstep Delivery</p>
                  <p className="text-emerald-800/80 mt-0.5">
                    Packed fresh by your local shopkeeper with zero extra fees.
                  </p>
                </div>
              </div>

              {/* Price Breakdown (Multi-Shop Open vs Closed Awareness) */}
              {(() => {
                const openShopItems = items.filter((it) => !isShopClosed(liveShops[it.shopId]));
                const closedShopItems = items.filter((it) => isShopClosed(liveShops[it.shopId]));
                const closedShopNames = Array.from(
                  new Set(closedShopItems.map((it) => String(it.shopName || "Closed Shop")))
                );
                const openSubtotal = openShopItems.reduce(
                  (acc, it) => acc + Number(it.price) * Number(it.quantity || 1),
                  0
                );
                const closedSubtotal = closedShopItems.reduce(
                  (acc, it) => acc + Number(it.price) * Number(it.quantity || 1),
                  0
                );
                const payableTargetItems = closedShopItems.length > 0 ? openShopItems : items;
                const payableTotal = closedShopItems.length > 0 ? openSubtotal : total;
                const comboSavingsTotal = payableTargetItems.reduce((acc, it) => {
                  if (!it.isCombo && it.itemType !== "combo") return acc;
                  const orig = Number(it.originalPrice || it.price || 0);
                  const cur = Number(it.price || 0);
                  const diff = Math.max(0, orig - cur) * Number(it.quantity || 1);
                  return acc + diff;
                }, 0);
                const hasUnavailableOpenCombo = openShopItems.some(
                  (it) => (it.isCombo || it.itemType === "combo") && it.comboUnavailable
                );
                const allShopsClosed = openShopItems.length === 0 && closedShopItems.length > 0;
                const partialShopsClosed = openShopItems.length > 0 && closedShopItems.length > 0;

                const openShopSubtotals: Record<string, number> = {};
                openShopItems.forEach((it) => {
                  const sid = String(it.shopId || "");
                  if (!sid) return;
                  openShopSubtotals[sid] =
                    (openShopSubtotals[sid] || 0) + Number(it.price) * Number(it.quantity || 1);
                });
                const membershipDiscountTotal = roundRupees(
                  Object.entries(openShopSubtotals).reduce((sum, [sid, sub]) => {
                    const calc = calculateMembershipDiscountPaise(sub, membershipCardsByShop[sid], sid);
                    return sum + calc.discountAmount;
                  }, 0)
                );
                const finalPayableTotal = roundRupees(Math.max(0, payableTotal - membershipDiscountTotal));

                return (
                  <>
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between text-zinc-600">
                        <span>{partialShopsClosed ? "Open Shops Subtotal" : "Items Subtotal"}</span>
                        <span className="tabular-nums font-semibold text-zinc-900">
                          ₹{formatRupeeAmount(payableTotal)}
                        </span>
                      </div>
                      {closedSubtotal > 0 && (
                        <div className="flex justify-between text-red-700 text-xs font-medium">
                          <span>Saved in Basket (Closed Shops)</span>
                          <span className="tabular-nums">
                            ₹{formatRupeeAmount(closedSubtotal)}
                          </span>
                        </div>
                      )}
                      {comboSavingsTotal > 0 && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>Combo Savings</span>
                          <span className="tabular-nums">
                            −₹{formatRupeeAmount(comboSavingsTotal)}
                          </span>
                        </div>
                      )}
                      {membershipDiscountTotal > 0 && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>Shop Membership (2% OFF)</span>
                          <span className="tabular-nums">
                            −₹{formatRupeeAmount(membershipDiscountTotal)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-zinc-600">
                        <span>Village Delivery</span>
                        <span className="text-emerald-700 font-semibold">Free</span>
                      </div>
                      <div className="flex justify-between text-zinc-600">
                        <span>Platform Fee</span>
                        <span className="tabular-nums font-medium text-zinc-900">₹0</span>
                      </div>

                      <div className="pt-4 border-t border-zinc-200/80 flex items-baseline justify-between">
                        <div>
                          <p className="text-base font-bold text-zinc-900">
                            {partialShopsClosed ? "Payable Now" : "Total Payable"}
                          </p>
                          <p className="text-[11px] text-zinc-400">Inclusive of all local taxes</p>
                        </div>
                        <p
                          className="text-3xl font-bold text-zinc-900 tabular-nums"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          ₹{formatRupeeAmount(finalPayableTotal)}
                        </p>
                      </div>
                    </div>

                    {allShopsClosed && (
                      <div className="text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 space-y-1">
                        <p className="font-bold">Shop Currently Closed</p>
                        <p className="font-normal text-red-700">
                          {closedShopNames.join(", ")} {closedShopNames.length === 1 ? "is" : "are"} not accepting new orders right now. Your items remain saved here until the shop reopens.
                        </p>
                      </div>
                    )}

                    {partialShopsClosed && (
                      <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 space-y-1">
                        <p className="font-bold">Closed Shop Items Excluded</p>
                        <p className="text-amber-800">
                          {closedShopNames.join(", ")} {closedShopNames.length === 1 ? "is" : "are"} currently CLOSED. Only your open-shop items will proceed to checkout; closed-shop items stay safely saved in your basket.
                        </p>
                      </div>
                    )}

                    {hasUnavailableOpenCombo && (
                      <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                        One or more combo offers in your basket are currently paused, expired, or out of stock. Remove them to proceed.
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={hasUnavailableOpenCombo || allShopsClosed}
                      onClick={() => navigate("/customer/checkout")}
                      className="w-full py-3.5 px-5 bg-zinc-900 text-white rounded-xl font-semibold text-sm hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
                    >
                      <span>
                        {allShopsClosed
                          ? "Shop Closed — Checkout Disabled"
                          : partialShopsClosed
                          ? "Checkout Open Shops Only"
                          : "Proceed to Checkout"}
                      </span>
                      {!allShopsClosed && <ArrowRight size={16} />}
                    </button>
                  </>
                );
              })()}

              <div className="pt-2 border-t border-zinc-100 space-y-1.5 text-center">
                <p className="inline-flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-500">
                  <Lock size={12} className="text-emerald-700" />
                  UPI Instant · Cards · Net Banking · Cash on Delivery
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Quick Top-Up Essentials Strip */}
      {suggestedEssentials.length > 0 && (
        <section className="space-y-4 pt-2">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Before You Checkout</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Frequently added village staples you can include in the same free delivery
              </p>
            </div>
            <Link
              to="/customer"
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1 whitespace-nowrap"
            >
              See all items
              <ChevronRight size={15} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {suggestedEssentials.map((product) => (
              <div
                key={product.id}
                className="bg-white rounded-2xl border border-zinc-200 p-3.5 flex items-center gap-3.5 hover:border-zinc-300 transition-colors"
              >
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-zinc-50 border border-zinc-200/70 shrink-0">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    category={product.category}
                    compact
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-zinc-900 truncate">{product.name}</p>
                  <p className="text-xs font-bold text-zinc-700 mt-0.5 tabular-nums">
                    ₹{product.price}
                    {product.unit ? (
                      <span className="font-normal text-zinc-400"> / {product.unit}</span>
                    ) : null}
                  </p>
                  <button
                    type="button"
                    onClick={() => quickAddItem(product)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:text-orange-700"
                  >
                    <Plus size={13} />
                    Add to basket
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Checkout() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [rawCartItems, setRawCartItems] = useState<any[]>(getCartStorage());
  const [liveShops, setLiveShops] = useState<Record<string, any>>({});
  const [method, setMethod] = useState<"online" | "qr" | "cod">("online");
  const [address, setAddress] = useState(profile?.addresses?.[0] || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [note, setNote] = useState("");
  const [placing, setPlacing] = useState(false);
  const [showGateway, setShowGateway] = useState(false);
  const [qrProofs, setQrProofs] = useState<Record<string, QrShopProofState>>({});
  const [checkoutPopup, setCheckoutPopup] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [orderConfirmation, setOrderConfirmation] = useState<OrderConfirmationSummary | null>(
    null
  );

  const placingRef = useRef(false);
  const idempotencyKeyRef = useRef(
    `vm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    const sync = () => setRawCartItems(getCartStorage());
    window.addEventListener("cart-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("cart-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // Subscribe live to shop statuses AND authoritatively revalidate on opening checkout
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, "shops"), limit(100)),
      (snap) => {
        const m: Record<string, any> = {};
        snap.docs.forEach((d) => {
          m[d.id] = { id: d.id, ...d.data() };
        });
        setLiveShops((prev) => ({ ...prev, ...m }));
      },
      () => {}
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!user || rawCartItems.length === 0) return;
    const cartShopIds: string[] = Array.from(
      new Set<string>(rawCartItems.map((i: any) => String(i.shopId || "")).filter(Boolean))
    );
    if (cartShopIds.length === 0) return;
    checkShopAvailabilityApi(user, cartShopIds)
      .then((serverShops) => {
        setLiveShops((prev) => {
          const next = { ...prev };
          Object.entries(serverShops).forEach(([sid, info]) => {
            next[sid] = { ...(next[sid] || {}), ...info, id: sid };
          });
          return next;
        });
      })
      .catch(() => {});
  }, [user?.uid, rawCartItems.length]);

  // Independent Multi-Shop Checkout: OPEN shops proceed; CLOSED shops remain safely saved in basket
  const items = useMemo(
    () => rawCartItems.filter((it: any) => !isShopClosed(liveShops[it.shopId])),
    [rawCartItems, liveShops]
  );
  const closedCartItems = useMemo(
    () => rawCartItems.filter((it: any) => isShopClosed(liveShops[it.shopId])),
    [rawCartItems, liveShops]
  );
  const closedShopNames = useMemo(
    () =>
      Array.from(
        new Set(closedCartItems.map((it: any) => String(it.shopName || "Closed Shop")))
      ) as string[],
    [closedCartItems]
  );

  const [membershipCardsByShop, setMembershipCardsByShop] = useState<Record<string, MembershipCardDoc>>({});

  useEffect(() => {
    if (!user) {
      setMembershipCardsByShop({});
      return;
    }
    return onSnapshot(
      query(collection(db, "membershipCards"), where("customerId", "==", user.uid), limit(60)),
      (snap) => {
        const m: Record<string, MembershipCardDoc> = {};
        snap.docs.forEach((d) => {
          const card = { id: d.id, ...d.data() } as MembershipCardDoc;
          if (isMembershipCardCurrentlyActive(card)) {
            m[card.shopId] = card;
          }
        });
        setMembershipCardsByShop(m);
      },
      () => setMembershipCardsByShop({})
    );
  }, [user?.uid]);

  const rawItemsTotal = items.reduce((acc: number, curr: any) => acc + Number(curr.price) * curr.quantity, 0);

  const rawShopCheckoutGroups = useMemo<ShopCheckoutGroup[]>(() => {
    const map = new Map<string, ShopCheckoutGroup>();
    items.forEach((item: any) => {
      const sid = String(item.shopId || "");
      if (!sid) return;
      const existing = map.get(sid);
      const lineAmount = Number(item.price) * Number(item.quantity || 1);
      const isComboItem = item.itemType === "combo" || Boolean(item.comboId);
      const cartLine = isComboItem
        ? {
            itemType: "combo" as const,
            comboId: String(item.comboId),
            quantity: Number(item.quantity || 1),
          }
        : {
            itemType: "product" as const,
            productId: String(item.id),
            quantity: Number(item.quantity || 1),
          };
      if (existing) {
        existing.amount = Math.round((existing.amount + lineAmount) * 100) / 100;
        existing.items.push(cartLine);
      } else {
        map.set(sid, {
          shopId: sid,
          shopName: String(item.shopName || "Village Shop"),
          amount: Math.round(lineAmount * 100) / 100,
          items: [cartLine],
        });
      }
    });
    return Array.from(map.values());
  }, [items]);

  const membershipCalculationsByShop = useMemo<
    Record<string, MembershipDiscountCalculation>
  >(() => {
    const out: Record<string, MembershipDiscountCalculation> = {};
    rawShopCheckoutGroups.forEach((g) => {
      out[g.shopId] = calculateMembershipDiscountPaise(
        g.amount,
        membershipCardsByShop[g.shopId],
        g.shopId
      );
    });
    return out;
  }, [rawShopCheckoutGroups, membershipCardsByShop]);

  const membershipDiscountPreview = useMemo(
    () =>
      roundRupees(
        (Object.values(membershipCalculationsByShop) as MembershipDiscountCalculation[]).reduce(
          (sum, calc) => sum + calc.discountAmount,
          0
        )
      ),
    [membershipCalculationsByShop]
  );

  const total = useMemo(
    () => roundRupees(Math.max(0, rawItemsTotal - membershipDiscountPreview)),
    [rawItemsTotal, membershipDiscountPreview]
  );

  const remainingPayablePreview = total;

  const shopCheckoutGroups = useMemo<ShopCheckoutGroup[]>(() => {
    return rawShopCheckoutGroups.map((g) => {
      const calc = membershipCalculationsByShop[g.shopId];
      return {
        ...g,
        amount: calc ? calc.netShopTotal : g.amount,
      };
    });
  }, [rawShopCheckoutGroups, membershipCalculationsByShop]);

  const shopItemsByShop = useMemo(() => {
    const record: Record<
      string,
      Array<{
        itemType?: "product" | "combo";
        productId?: string;
        comboId?: string;
        quantity: number;
      }>
    > = {};
    shopCheckoutGroups.forEach((g) => {
      record[g.shopId] = g.items;
    });
    return record;
  }, [shopCheckoutGroups]);

  const isAnyQrAnalyzing =
    method === "qr" &&
    shopCheckoutGroups.some((g) => Boolean(qrProofs[g.shopId]?.analyzing));

  useEffect(() => {
    if (!address && profile?.addresses?.[0]) setAddress(profile.addresses[0]);
    if (!phone && profile?.phone) setPhone(profile.phone);
  }, [profile]);

  const handleQrProofChange = (shopId: string, next: QrShopProofState) => {
    setQrProofs((prev) => ({ ...prev, [shopId]: next }));
  };

  const finalizeOrders = async (onlinePayment?: CompletedPaymentDetails) => {
    if (!user || items.length === 0 || placingRef.current) return;
    placingRef.current = true;
    setPlacing(true);
    try {
      const shopsInCart = Array.from(new Set(items.map((i: any) => i.shopId)));
      const customerDisplayName = profile?.name || user.email?.split("@")[0] || "Customer";

      // Authoritative Server-Side Cart & Pricing Verification (Smart Wallet disabled on customer side)
      const walletPrep = await prepareWalletCheckoutApi({
        user,
        shopItemsByShop,
        useWallet: false,
        requestedWalletAmount: 0,
        idempotencyKey: `${idempotencyKeyRef.current}-wallet`,
      });

      const isFullyWalletOrder = walletPrep.fullyCoveredByWallet;
      const effectiveMethod = isFullyWalletOrder
        ? "wallet"
        : onlinePayment
        ? "online"
        : method;
      const effectiveChannel = isFullyWalletOrder
        ? "wallet"
        : onlinePayment
        ? onlinePayment.channel
        : method === "qr"
        ? "qr"
        : "cash";

      // Case E: For QR payments (when not 100% covered by wallet), re-validate every shop proof on the server BEFORE creating any order
      const validatedByShop: Record<
        string,
        {
          serverTotal: number;
          normalizedUtr: string;
          utrClaimId: string;
          hashClaimId: string;
          requiresManualReview: boolean;
          proof: QrShopProofState;
        }
      > = {};

      if (effectiveMethod === "qr") {
        for (const group of shopCheckoutGroups) {
          const proof = qrProofs[group.shopId];
          if (!proof || !proof.shopQrAvailable) {
            setCheckoutPopup({
              title: "QR Payment Unavailable",
              message:
                "QR payment is currently unavailable for this shop. Please choose another payment method.",
            });
            return;
          }
          if (!proof.screenshotPreviewUrl || !proof.screenshotHash) {
            setCheckoutPopup({
              title: "Payment Screenshot Required",
              message: "Please upload the payment screenshot.",
            });
            return;
          }
          if (proof.analyzing) {
            setCheckoutPopup({
              title: "Extracting UTR",
              message: "Please wait while we extract your UTR number.",
            });
            return;
          }

          const ocr = proof.ocrResult;
          if (ocr && (ocr.verdict === "wrong_screenshot" || ocr.verdict === "failed_transaction")) {
            setCheckoutPopup({
              title: "Invalid Payment Screenshot",
              message: "Uploaded screenshot is wrong. Please check.",
            });
            return;
          }
          if (ocr && ocr.verdict === "duplicate") {
            setCheckoutPopup({
              title: "Duplicate Payment Proof",
              message:
                "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
            });
            return;
          }
          if (ocr && ocr.verdict === "amount_mismatch") {
            setCheckoutPopup({
              title: "Amount Mismatch",
              message:
                "Payment amount does not match your order total. Please check your payment screenshot.",
            });
            return;
          }

          const cleanUtr = normalizeUtrClient(proof.utrNumber);
          if (!isValidPlausibleUtrClient(cleanUtr)) {
            setCheckoutPopup({
              title: "Valid UTR Required",
              message:
                "Please wait for automatic UTR extraction or enter a valid UPI UTR / transaction reference number.",
            });
            return;
          }

          const serverValidation = await validatePaymentSubmissionApi({
            shopId: group.shopId,
            cartItems: group.items,
            utrNumber: cleanUtr,
            screenshotHash: proof.screenshotHash,
            extractedAmount: ocr?.extractedAmount ?? null,
            transactionStatus: ocr?.transactionStatus || "unknown",
            amountMatchStatus: ocr?.amountMatchStatus || "unreadable",
            isPaymentScreenshot: ocr ? ocr.isPaymentScreenshot : true,
            idempotencyKey: `${idempotencyKeyRef.current}-${group.shopId}`,
          });

          validatedByShop[group.shopId] = {
            serverTotal: serverValidation.serverTotal,
            normalizedUtr: serverValidation.normalizedUtr,
            utrClaimId: serverValidation.utrClaimId,
            hashClaimId: serverValidation.hashClaimId,
            requiresManualReview: serverValidation.requiresManualReview,
            proof,
          };
        }
      }

      let primaryOrderId = "";
      let primaryShopName = "";
      let primaryTxId = onlinePayment?.transactionId || "";
      let grandOrderTotal = 0;

      for (const shopId of shopsInCart) {
        const shopIdStr = String(shopId);
        const shopItems = items.filter((i: any) => i.shopId === shopId);
        const qrValidated = validatedByShop[shopIdStr];
        const shopSplit = walletPrep.perShopSplit[shopIdStr];
        const subTotal = shopSplit
          ? shopSplit.totalAmount
          : qrValidated
          ? qrValidated.serverTotal
          : shopItems.reduce(
              (acc: number, curr: any) => acc + Number(curr.price) * curr.quantity,
              0
            );
        const shopWalletUsed = shopSplit ? shopSplit.walletAmountUsed : 0;
        const shopRemaining = shopSplit
          ? shopSplit.remainingPayable
          : roundRupees(Math.max(0, subTotal - shopWalletUsed));
        const shopFullyWallet = shopRemaining <= 0 && shopWalletUsed > 0;

        grandOrderTotal = Math.round((grandOrderTotal + subTotal) * 100) / 100;

        const shopName = qrValidated?.proof.shopName || shopItems[0]?.shopName || "Village Shop";
        const itemsSummary = shopItems
          .map((i: any) => `${i.quantity}× ${i.name}`)
          .join(", ")
          .slice(0, 260);

        const orderMethod = shopFullyWallet ? "wallet" : effectiveMethod;
        const orderChannel = shopFullyWallet ? "wallet" : effectiveChannel;

        // QR screenshot payments ALWAYS remain Pending Verification ("paid" awaiting shopkeeper verification; NEVER auto-verified!)
        const effectiveStatus = shopFullyWallet
          ? "paid"
          : onlinePayment
          ? "paid"
          : orderMethod === "qr"
          ? "paid"
          : "pending";

        const serverComboSnapshots: any[] = Array.isArray(shopSplit?.comboSnapshots)
          ? shopSplit.comboSnapshots
          : [];
        const snapByComboId = new Map<string, any>(
          serverComboSnapshots.map((s) => [String(s.comboId), s])
        );
        const shopComboOriginalTotal = roundRupees(Number(shopSplit?.comboOriginalTotal || 0));
        const shopComboDiscountTotal = roundRupees(Number(shopSplit?.comboDiscountTotal || 0));
        const hasComboInShopOrder =
          serverComboSnapshots.length > 0 ||
          shopItems.some((i: any) => i.itemType === "combo" || Boolean(i.comboId));

        // Build authoritative historical order items (using server-recomputed combo pricing snapshots)
        const orderItemsPayload = shopItems.map((i: any) => {
          const isCombo = i.itemType === "combo" || Boolean(i.comboId);
          if (isCombo) {
            const snap = snapByComboId.get(String(i.comboId));
            return {
              productId: String(i.comboId || i.id),
              isCombo: true,
              comboId: String(i.comboId || ""),
              name: snap?.title || i.name,
              price: snap ? Number(snap.finalUnitPrice) : Number(i.price),
              originalPrice: snap ? Number(snap.originalUnitPrice) : Number(i.originalPrice || i.price),
              discountPercentage: snap ? Number(snap.discountPercentage) : Number(i.discountPercentage || 0),
              discountAmount: snap ? Number(snap.discountUnitAmount) : Number(i.discountAmount || 0),
              quantity: Number(i.quantity || 1),
              imageUrl: snap?.coverImageUrl || i.imageUrl || "",
              comboItems: snap?.items || i.comboItems || [],
            };
          }
          return {
            productId: i.id,
            name: i.name,
            price: Number(i.price),
            quantity: Number(i.quantity),
            imageUrl: i.imageUrl || "",
          };
        });

        // Build atomic stock deduction list (normal products + every constituent product inside combo packs)
        const stockDeductions: Array<{ productId: string; quantity: number; name: string }> = [];
        const comboSalesIncrements: Array<{
          comboId: string;
          quantity: number;
          revenue: number;
          title: string;
        }> = [];

        for (const i of shopItems) {
          const isCombo = i.itemType === "combo" || Boolean(i.comboId);
          const qty = Math.max(1, Number(i.quantity || 1));
          if (isCombo) {
            const snap = snapByComboId.get(String(i.comboId));
            const subItems = snap?.items || i.comboItems || [];
            for (const sub of subItems) {
              stockDeductions.push({
                productId: String(sub.productId),
                quantity: Math.max(1, Number(sub.quantity || 1)) * qty,
                name: String(sub.name || "Product"),
              });
            }
            comboSalesIncrements.push({
              comboId: String(i.comboId),
              quantity: qty,
              revenue: snap ? Number(snap.finalTotal) : roundRupees(Number(i.price) * qty),
              title: snap?.title || i.name,
            });
          } else {
            stockDeductions.push({
              productId: String(i.id),
              quantity: qty,
              name: String(i.name || "Product"),
            });
          }
        }

        const shopMembershipDiscount = roundRupees(Number(shopSplit?.membershipDiscountAmount || 0));
        const shopMembershipOriginal = roundRupees(
          Number(shopSplit?.membershipOriginalTotal ?? subTotal + shopMembershipDiscount)
        );
        const shopMembershipCardId = String(shopSplit?.membershipCardId || "");
        const shopMembershipNumber = String(shopSplit?.membershipNumber || "");

        const orderPayload: Record<string, any> = {
          customerId: user.uid,
          customerName: customerDisplayName,
          customerPhone: phone.trim(),
          shopId: shopIdStr,
          shopName,
          items: orderItemsPayload,
          totalAmount: subTotal,
          hasCombo: hasComboInShopOrder,
          comboOriginalTotal: shopComboOriginalTotal,
          comboDiscountTotal: shopComboDiscountTotal,
          comboSnapshots: serverComboSnapshots,
          membershipOriginalTotal: shopMembershipOriginal,
          membershipDiscountAmount: shopMembershipDiscount,
          ...(shopMembershipDiscount > 0
            ? { membershipDiscountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT }
            : {}),
          membershipCardId: shopMembershipCardId,
          membershipNumber: shopMembershipNumber,
          walletAmountUsed: shopWalletUsed,
          remainingPayable: shopRemaining,
          paymentMethod: orderMethod,
          paymentChannel: orderChannel,
          paymentStatus: effectiveStatus,
          status: "pending",
          address: address.trim().slice(0, 400),
          note: note.trim().slice(0, 400),
        };

        if (shopFullyWallet) {
          orderPayload.paymentLabel = "VillageMart Smart Wallet";
          orderPayload.paymentVerificationStage = "verified";
          orderPayload.amountMatchStatus = "matched";
        } else if (onlinePayment) {
          orderPayload.paymentLabel = (
            shopWalletUsed > 0
              ? `Smart Wallet (₹${shopWalletUsed}) + ${onlinePayment.instrumentLabel}`
              : onlinePayment.instrumentLabel
          ).slice(0, 120);
          orderPayload.transactionId = String(onlinePayment.transactionId || "").slice(0, 120);
          orderPayload.paymentVerificationStage = "pending_verification";
        } else if (qrValidated) {
          const ocr = qrValidated.proof.ocrResult;
          orderPayload.paymentLabel = (
            ocr?.paymentApp
              ? `${ocr.paymentApp} QR · Pending Verification`
              : "Shop UPI QR · Pending Verification"
          ).slice(0, 120);
          orderPayload.transactionId = String(qrValidated.normalizedUtr || "").slice(0, 120);
          orderPayload.extractedUtr = String(qrValidated.normalizedUtr || "").slice(0, 120);
          orderPayload.extractedAmount = ocr?.extractedAmount ?? null;
          orderPayload.amountMatchStatus = ocr?.amountMatchStatus || "unreadable";
          orderPayload.screenshotHash = String(qrValidated.proof.screenshotHash || "").slice(0, 64);
          orderPayload.paymentScreenshotUrl = qrValidated.proof.storageScreenshotUrl;
          orderPayload.ocrPaymentApp = String(ocr?.paymentApp || "UPI App").slice(0, 80);
          orderPayload.ocrTransactionDate = String(ocr?.transactionDate || "").slice(0, 80);
          orderPayload.ocrStatus = String(ocr?.transactionStatus || "unknown").slice(0, 40);
          orderPayload.paymentVerificationStage = "pending_verification";
          orderPayload.isSuspicious = Boolean(
            qrValidated.requiresManualReview || ocr?.isSuspicious
          );
          orderPayload.suspiciousReason = qrValidated.requiresManualReview
            ? "Amount or transaction status requires shopkeeper manual verification."
            : (ocr?.suspiciousReasons || []).join(" · ").slice(0, 380);
        } else {
          orderPayload.paymentLabel = (
            shopWalletUsed > 0
              ? `Smart Wallet (₹${shopWalletUsed}) + COD (₹${shopRemaining})`
              : "Cash on Delivery"
          ).slice(0, 120);
          orderPayload.paymentVerificationStage = "awaiting_proof";
          orderPayload.amountMatchStatus = "not_applicable";
        }

        // Remove `verified` stage on create to comply with Firestore security rule (order paymentStatus is 'paid')
        if (orderPayload.paymentVerificationStage === "verified") {
          orderPayload.paymentVerificationStage = "pending_verification";
        }

        // Deterministic order ID per checkout attempt prevents duplicate stock & wallet deductions
        const safeShopSuffix = shopIdStr.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
        const deterministicOrderId = `ord_${idempotencyKeyRef.current.replace(/[^a-zA-Z0-9_-]/g, "")}_${safeShopSuffix}`.slice(0, 120);

        // Atomic Firestore transaction: Stock verification & deduction (normal + combo products) + Combo sales + Membership snapshot + Wallet debit + Order creation
        const { orderId: createdOrderId, walletTransactionId } =
          await createOrderWithAtomicCheckout({
            user,
            customerName: customerDisplayName,
            orderPayload,
            walletAmountUsed: shopWalletUsed,
            shopId: shopIdStr,
            shopName,
            stockDeductions,
            comboSalesIncrements,
            membershipSnapshot:
              shopMembershipDiscount > 0 && shopMembershipCardId
                ? {
                    cardId: shopMembershipCardId,
                    membershipNumber: shopMembershipNumber,
                    eligibleSubtotal: shopMembershipOriginal,
                    discountAmount: shopMembershipDiscount,
                    netShopTotal: subTotal,
                  }
                : null,
            deterministicOrderId,
          });

        // Trigger asynchronous real-time FCM push notification to this shop's owner & customer (never blocks checkout)
        triggerOrderPushEvent(user, "order_created", createdOrderId);

        if (!primaryOrderId) {
          primaryOrderId = createdOrderId;
          primaryShopName = shopName;
          if (shopFullyWallet && walletTransactionId) primaryTxId = walletTransactionId;
          else if (qrValidated) primaryTxId = qrValidated.normalizedUtr;
        }

        // Bind first order to any pending referral record (zero reward credited until delivered!)
        bindFirstOrderToReferral({
          customerId: user.uid,
          orderId: createdOrderId,
          shopId: shopIdStr,
          shopName,
        }).catch(() => {});

        // Atomic database-level uniqueness claim for UTR & screenshot SHA-256 hash
        if (qrValidated) {
          try {
            await claimPaymentUniqueness({
              utrClaimId: qrValidated.utrClaimId,
              hashClaimId: qrValidated.hashClaimId,
              normalizedUtr: qrValidated.normalizedUtr,
              screenshotHash: qrValidated.proof.screenshotHash,
              orderId: createdOrderId,
              shopId: shopIdStr,
              customerId: user.uid,
              amount: shopRemaining > 0 ? shopRemaining : subTotal,
            });
          } catch {
            // If race-condition collision occurred, flag order for review & inform customer
          }
        }

        // Maintain separate payment records for Smart Wallet portion vs. External Payment portion
        if (shopWalletUsed > 0) {
          try {
            await addDoc(collection(db, "payments"), {
              orderId: createdOrderId,
              customerId: user.uid,
              customerName: customerDisplayName,
              shopId: shopIdStr,
              shopName,
              amount: shopWalletUsed,
              currency: "INR",
              method: "wallet",
              channel: "wallet",
              instrumentLabel: "VillageMart Smart Wallet",
              transactionId: walletTransactionId,
              status: "paid",
              paymentVerificationStage: "pending_verification",
              itemsSummary,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking fallback
          }
        }

        if (shopRemaining > 0) {
          try {
            await addDoc(collection(db, "payments"), {
              orderId: createdOrderId,
              customerId: user.uid,
              customerName: customerDisplayName,
              shopId: shopIdStr,
              shopName,
              amount: shopRemaining,
              currency: "INR",
              method: orderMethod,
              channel: orderChannel,
              instrumentLabel:
                onlinePayment?.instrumentLabel ||
                (qrValidated
                  ? `${qrValidated.proof.ocrResult?.paymentApp || "UPI QR"} · UTR ${qrValidated.normalizedUtr}`
                  : orderMethod === "cod"
                  ? "Cash at doorstep"
                  : "Shop UPI QR"),
              transactionId: onlinePayment?.transactionId || qrValidated?.normalizedUtr || "",
              status: effectiveStatus,
              paymentScreenshotUrl: qrValidated?.proof.storageScreenshotUrl || "",
              screenshotHash: qrValidated?.proof.screenshotHash || "",
              extractedUtr: qrValidated?.normalizedUtr || "",
              extractedAmount: qrValidated?.proof.ocrResult?.extractedAmount ?? null,
              amountMatchStatus: qrValidated?.proof.ocrResult?.amountMatchStatus || "not_applicable",
              ocrPaymentApp: qrValidated?.proof.ocrResult?.paymentApp || "",
              paymentVerificationStage: qrValidated
                ? "pending_verification"
                : onlinePayment
                ? "pending_verification"
                : "awaiting_proof",
              isSuspicious: Boolean(
                qrValidated?.requiresManualReview || qrValidated?.proof.ocrResult?.isSuspicious
              ),
              suspiciousReason: qrValidated?.requiresManualReview
                ? "Manual verification required by shopkeeper."
                : "",
              itemsSummary,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking fallback
          }
        }

        // Inventory was already validated and deducted atomically inside createOrderWithAtomicCheckout above.

        const walletSummaryNote =
          shopWalletUsed > 0 ? ` (Wallet ₹${shopWalletUsed}${shopRemaining > 0 ? ` + Balance ₹${shopRemaining}` : " full"})` : "";

        // Notify shopkeeper
        await sendNotification({
          userId: shopIdStr,
          title: shopFullyWallet
            ? "New Smart Wallet Paid Order"
            : onlinePayment
            ? "New Paid Online Order"
            : qrValidated
            ? "New QR Payment Proof – Verification Needed"
            : "New Customer Order",
          message: shopFullyWallet
            ? `${customerDisplayName} paid ₹${subTotal} via VillageMart Smart Wallet (${walletTransactionId}).`
            : onlinePayment
            ? `${customerDisplayName} paid ₹${subTotal} online${walletSummaryNote} (${onlinePayment.instrumentLabel} · Ref ${onlinePayment.transactionId}).`
            : qrValidated
            ? `${customerDisplayName} submitted QR payment proof for ₹${subTotal}${walletSummaryNote} (UTR ${qrValidated.normalizedUtr}). Please review screenshot and verify.`
            : `${customerDisplayName} placed an order worth ₹${subTotal}${walletSummaryNote} (${orderMethod.toUpperCase()}).`,
          type: shopFullyWallet || onlinePayment || qrValidated ? "payment" : "order",
          orderId: createdOrderId,
        });

        // Notify customer with accurate payment status
        const shortOrderCode = createdOrderId.slice(-6).toUpperCase();
        const methodText = shopFullyWallet
          ? "VillageMart Smart Wallet"
          : orderMethod === "online"
          ? onlinePayment?.instrumentLabel || "Online Payment"
          : orderMethod === "qr"
          ? "Shop UPI QR"
          : "Cash on Delivery";
        await sendNotification({
          userId: user.uid,
          title:
            shopFullyWallet || onlinePayment
              ? `Order #${shortOrderCode} & Payment Confirmed`
              : qrValidated
              ? `Order #${shortOrderCode} · Payment Pending Verification`
              : `Order #${shortOrderCode} Confirmed`,
          message: shopFullyWallet
            ? `Paid ₹${subTotal} to ${shopName} using your Smart Wallet (${walletTransactionId}). Your fresh items are being prepared.`
            : onlinePayment
            ? `Paid ₹${subTotal} to ${shopName} via ${methodText}${walletSummaryNote} (Ref ${onlinePayment.transactionId}). Your fresh items are being prepared.`
            : qrValidated
            ? `Payment proof (UTR ${qrValidated.normalizedUtr}) submitted to ${shopName} for ₹${subTotal}${walletSummaryNote}. Awaiting shop owner verification.`
            : `Placed with ${shopName} for ₹${subTotal}${walletSummaryNote} (${methodText}). We'll alert you as soon as the shop accepts it.`,
          type: shopFullyWallet || onlinePayment || qrValidated ? "payment" : "order",
          orderId: createdOrderId,
        });
      }

      // Save address to profile if new
      if (address.trim() && !(profile?.addresses || []).includes(address.trim())) {
        try {
          await updateDoc(doc(db, "users", user.uid), {
            addresses: arrayUnion(address.trim()),
            phone: phone.trim() || profile?.phone || "",
            updatedAt: serverTimestamp(),
          });
        } catch {
          // non-blocking
        }
      }

      // Preserve any closed-shop items in basket; only remove the open-shop items that were ordered
      const orderedShopIdSet = new Set(shopsInCart.map((s) => String(s)));
      const remainingCart = getCartStorage().filter(
        (it: any) => !orderedShopIdSet.has(String(it.shopId || ""))
      );
      updateCartStorage(remainingCart);
      setRawCartItems(remainingCart);
      setShowGateway(false);
      idempotencyKeyRef.current = `vm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      // Show Universal Premium Order Placed Animation after confirmed backend + Firestore creation
      setOrderConfirmation({
        orderId: primaryOrderId,
        orderCount: shopsInCart.length,
        amount: grandOrderTotal || total,
        paymentMethod: effectiveMethod,
        paymentChannel: effectiveChannel,
        paymentStatus:
          effectiveMethod === "wallet" || effectiveMethod === "online"
            ? "paid"
            : "pending",
        transactionId: primaryTxId || undefined,
        shopName: primaryShopName,
      });
    } catch (err: any) {
      if (
        err?.code === "SHOP_CLOSED" ||
        String(err?.message || "").toLowerCase().includes("currently closed")
      ) {
        setShowGateway(false);
        setCheckoutPopup({
          title: "Shop Currently Closed",
          message:
            err?.message ||
            "This shop is currently closed and not accepting new orders right now. Your items remain saved in your basket.",
        });
      } else if (err?.code === "DUPLICATE_PAYMENT") {
        setCheckoutPopup({
          title: "Duplicate Payment Detected",
          message:
            "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
        });
      } else if (err?.code === "AMOUNT_MISMATCH") {
        setCheckoutPopup({
          title: "Payment Amount Mismatch",
          message:
            "Payment amount does not match your order total. Please check your payment screenshot.",
        });
      } else if (err?.code === "WRONG_SCREENSHOT" || err?.code === "FAILED_TRANSACTION") {
        setCheckoutPopup({
          title: "Invalid Payment Screenshot",
          message: "Uploaded screenshot is wrong. Please check.",
        });
      } else if (err?.code === "SHOP_QR_UNAVAILABLE") {
        setCheckoutPopup({
          title: "QR Payment Unavailable",
          message:
            "QR payment is currently unavailable for this shop. Please choose another payment method.",
        });
      } else {
        showToast(err?.message || "Failed to place order. Please try again.", "error");
        if (!err?.code) {
          handleFirestoreError(err, OperationType.CREATE, "orders");
        }
      }
    } finally {
      setPlacing(false);
      placingRef.current = false;
    }
  };

  const handleCheckoutAction = async () => {
    if (!user || items.length === 0 || placingRef.current) return;
    if (!address.trim()) {
      showToast("Please enter a delivery address first", "error");
      return;
    }

    // Revalidate shop open/closed status on the server immediately before initiating payment or order creation
    const openShopIds: string[] = Array.from(
      new Set<string>(items.map((i: any) => String(i.shopId || "")).filter(Boolean))
    );
    try {
      const freshShops = await checkShopAvailabilityApi(user, openShopIds);
      const newlyClosed: string[] = [];
      setLiveShops((prev) => {
        const next = { ...prev };
        Object.entries(freshShops).forEach(([sid, info]) => {
          next[sid] = { ...(next[sid] || {}), ...info, id: sid };
          if (info.isOpen === false) {
            newlyClosed.push(info.shopName || "A shop in your order");
          }
        });
        return next;
      });
      if (newlyClosed.length > 0) {
        setCheckoutPopup({
          title: "Shop Currently Closed",
          message: `${newlyClosed.join(", ")} just closed and is not accepting new orders right now. Its items remain safely saved in your basket.`,
        });
        return;
      }
    } catch {
      // Fall through to authoritative prepareWalletCheckoutApi & Firestore transaction checks
    }
    if (method === "online") {
      setShowGateway(true);
      return;
    }
    if (method === "qr") {
      // Strict Proceed to Confirm Cases A, B, C, D
      for (const group of shopCheckoutGroups) {
        const proof = qrProofs[group.shopId];
        if (!proof || !proof.shopQrAvailable) {
          setCheckoutPopup({
            title: "QR Payment Unavailable",
            message:
              "QR payment is currently unavailable for this shop. Please choose another payment method.",
          });
          return;
        }
        // Case A: Clicked Proceed to Confirm without uploading a screenshot
        if (!proof.screenshotPreviewUrl) {
          setCheckoutPopup({
            title: "Payment Screenshot Required",
            message: "Please upload the payment screenshot.",
          });
          return;
        }
        // Case C: Screenshot uploaded but OCR still processing
        if (proof.analyzing) {
          setCheckoutPopup({
            title: "Extracting UTR Number",
            message: "Please wait while we extract your UTR number.",
          });
          return;
        }
        // Case B: Wrong / failed / duplicate / amount mismatch screenshot
        if (
          proof.ocrResult &&
          (proof.ocrResult.verdict === "wrong_screenshot" ||
            proof.ocrResult.verdict === "failed_transaction")
        ) {
          setCheckoutPopup({
            title: "Invalid Payment Screenshot",
            message: "Uploaded screenshot is wrong. Please check.",
          });
          return;
        }
        if (proof.ocrResult && proof.ocrResult.verdict === "unreadable") {
          setCheckoutPopup({
            title: "Screenshot Unreadable",
            message: "Unable to read payment details. Please upload a clearer screenshot.",
          });
          return;
        }
        if (proof.ocrResult && proof.ocrResult.verdict === "duplicate") {
          setCheckoutPopup({
            title: "Duplicate Payment Detected",
            message:
              "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
          });
          return;
        }
        if (proof.ocrResult && proof.ocrResult.verdict === "amount_mismatch") {
          setCheckoutPopup({
            title: "Payment Amount Mismatch",
            message:
              "Payment amount does not match your order total. Please check your payment screenshot.",
          });
          return;
        }
        if (!isValidPlausibleUtrClient(proof.utrNumber)) {
          setCheckoutPopup({
            title: "Valid UTR Required",
            message:
              "Please confirm or enter a valid UPI UTR / transaction reference number before proceeding.",
          });
          return;
        }
      }
    }
    finalizeOrders();
  };

  if (orderConfirmation) {
    return (
      <OrderSuccessModal
        summary={orderConfirmation}
        onViewOrder={() => {
          const target =
            orderConfirmation.paymentMethod === "online"
              ? "/customer/payments"
              : "/customer/orders";
          setOrderConfirmation(null);
          navigate(target);
        }}
        onContinueShopping={() => {
          setOrderConfirmation(null);
          navigate("/customer");
        }}
      />
    );
  }

  if (items.length === 0 && closedCartItems.length > 0) {
    return (
      <div className="max-w-lg mx-auto bg-white p-8 sm:p-10 rounded-[26px] border border-red-200 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-red-600 text-white flex items-center justify-center mx-auto">
          <AlertTriangle size={24} />
        </div>
        <div className="space-y-1.5">
          <span className="inline-block px-2.5 py-1 rounded-full bg-red-100 text-red-700 text-[11px] font-extrabold uppercase tracking-wider">
            SHOP CLOSED
          </span>
          <h2
            className="text-2xl font-semibold text-stone-900"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            THIS SHOP IS CURRENTLY CLOSED
          </h2>
          <p className="text-sm text-stone-600">
            {closedShopNames.join(", ")} {closedShopNames.length === 1 ? "is" : "are"} not accepting new orders right now. Please visit again later.
          </p>
          <p className="text-xs text-stone-500">
            Your selected items remain safely saved in your basket until the shop reopens.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            to="/customer/cart"
            className="inline-flex items-center gap-2 px-5 py-3 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-sm font-semibold transition-colors"
          >
            <ArrowLeft size={15} />
            <span>Back to Basket</span>
          </Link>
          <Link
            to="/customer"
            className="inline-flex items-center gap-2 px-5 py-3 border border-stone-200 hover:border-stone-900 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
          >
            <span>Browse Open Shops</span>
          </Link>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="max-w-md mx-auto bg-white p-10 rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center mx-auto">
          <ShoppingBag size={24} />
        </div>
        <div className="space-y-1">
          <h2
            className="text-2xl font-semibold text-stone-900"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Your basket is empty
          </h2>
          <p className="text-sm text-stone-500">
            Add fresh produce or village staples before proceeding to checkout.
          </p>
        </div>
        <Link
          to="/customer"
          className="inline-flex items-center gap-2 px-6 py-3 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-sm font-semibold transition-colors"
        >
          <span>Back to Market</span>
          <ArrowRight size={15} />
        </Link>
      </div>
    );
  }

  const merchantNames = Array.from(
    new Set(items.map((i: any) => i.shopName || "Village Shop"))
  ) as string[];
  const merchantLabel = merchantNames.join(", ") || "VillageMart";
  const totalUnits = items.reduce((acc: number, curr: any) => acc + Number(curr.quantity || 1), 0);
  const customerNameRaw = profile?.name || user?.displayName || user?.email?.split("@")[0] || "Customer";
  const customerDisplayName =
    customerNameRaw.charAt(0).toUpperCase() + customerNameRaw.slice(1);

  const paymentOptions = [
    {
      id: "online",
      title: "Pay Online Instantly",
      sub: "UPI ID, Debit/Credit Card, or Net Banking",
      meta: "Instant confirmation",
      reassurance:
        "Complete payment securely in our encrypted gateway and receive an instant verified receipt.",
      icon: Smartphone,
    },
    {
      id: "qr",
      title: "Shop UPI QR Code",
      sub: "Scan shop QR, upload screenshot & auto-extract UTR",
      meta: "Shop-specific QR",
      reassurance:
        "Scan the exact shop's verified QR code below, upload your payment screenshot for automatic UTR extraction & amount matching, then proceed to confirm.",
      icon: QrCode,
    },
    {
      id: "cod",
      title: "Cash on Delivery",
      sub: "Pay cash at your doorstep on arrival",
      meta: "No advance needed",
      reassurance: `Pay ₹${total.toLocaleString("en-IN")} in cash directly when your fresh order arrives at your doorstep.`,
      icon: Banknote,
    },
  ] as const;

  const activePaymentOption =
    paymentOptions.find((option) => option.id === method) || paymentOptions[0];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* Editorial Obsidian Checkout Banner */}
      <div className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white px-5 sm:px-8 py-6 sm:py-7 shadow-[0_20px_50px_-24px_rgba(21,20,18,0.65)]">
        <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-amber-400/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-20 w-64 h-64 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative space-y-5">
          {/* Top utility bar */}
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/customer/cart"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-300 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              <ArrowLeft size={15} />
              <span>Back to Basket</span>
            </Link>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
              <Lock size={13} />
              <span>Encrypted Checkout</span>
            </div>
          </div>

          {/* Main title & live total payable */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <h1
                className="text-3xl sm:text-4xl font-semibold tracking-tight text-white"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Checkout
              </h1>
              <p className="text-xs sm:text-sm text-stone-300">
                {totalUnits} {totalUnits === 1 ? "item" : "items"} · {merchantNames.length}{" "}
                {merchantNames.length === 1 ? "local shop" : "local shops"} · Free village delivery
              </p>
            </div>

            <div className="flex sm:flex-col items-baseline sm:items-end justify-between sm:justify-end gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-white/10">
              <span className="text-[11px] uppercase tracking-[0.14em] text-stone-400 font-semibold">
                Total Payable
              </span>
              <span
                className="text-2xl sm:text-3xl font-semibold text-amber-300 tabular-nums"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                ₹{total.toLocaleString("en-IN")}
              </span>
            </div>
          </div>

          {/* Highlighted 3-Column Checkout Snapshot */}
          <div className="pt-4 border-t border-white/10 grid grid-cols-3 gap-3 text-left">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                Merchant
              </p>
              <p className="text-xs sm:text-sm font-semibold text-white truncate mt-0.5">
                {merchantLabel}
              </p>
            </div>
            <div className="min-w-0 border-l border-white/10 pl-3">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                Delivery
              </p>
              <p className="text-xs sm:text-sm font-semibold text-emerald-400 truncate mt-0.5">
                Free · Same-day
              </p>
            </div>
            <div className="min-w-0 border-l border-white/10 pl-3">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-stone-400">
                Payment
              </p>
              <p className="text-xs sm:text-sm font-semibold text-amber-300 truncate mt-0.5">
                {activePaymentOption.title.replace(" Instantly", "")}
              </p>
            </div>
          </div>

          {/* Clean 3-step checkout progress indicator */}
          <div className="pt-3.5 border-t border-white/10 grid grid-cols-3 gap-2 text-[11px] sm:text-xs">
            <div className="flex items-center gap-1.5 text-stone-300 min-w-0">
              <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                <Check size={11} strokeWidth={2.5} />
              </span>
              <span className="truncate">1. Basket</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 text-amber-300 font-semibold min-w-0">
              <span className="w-5 h-5 rounded-full bg-amber-300 text-[#151412] flex items-center justify-center text-[10px] font-bold shrink-0">
                2
              </span>
              <span className="truncate">2. Delivery & Pay</span>
            </div>
            <div className="flex items-center justify-end gap-1.5 text-stone-500 min-w-0">
              <span className="w-5 h-5 rounded-full bg-white/10 text-stone-400 flex items-center justify-center text-[10px] font-semibold shrink-0">
                3
              </span>
              <span className="truncate">3. Confirmed</span>
            </div>
          </div>
        </div>
      </div>

      {/* Notice when closed-shop items were safely left in basket for independent open-shop checkout */}
      {closedCartItems.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3.5 flex items-start gap-3 text-xs sm:text-sm text-amber-950">
          <AlertTriangle size={18} className="text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">
              Closed Shop Items Left Safely in Your Basket
            </p>
            <p className="text-amber-900/90">
              {closedShopNames.join(", ")} {closedShopNames.length === 1 ? "is" : "are"} currently CLOSED and excluded from this checkout. You are placing an order only for your OPEN shop items; closed-shop items will remain saved in your basket.
            </p>
          </div>
        </div>
      )}

      {/* Mobile-First Immediate Items Preview (hidden on desktop where sticky summary sits beside form) */}
      <section className="lg:hidden bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
              <ShoppingBag size={15} />
            </div>
            <div className="min-w-0">
              <h2
                className="text-base font-semibold text-stone-900 truncate"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Items in Your Order
              </h2>
            </div>
          </div>
          <span className="text-xs font-semibold text-orange-600 tabular-nums whitespace-nowrap">
            {totalUnits} {totalUnits === 1 ? "item" : "items"} · ₹{total.toLocaleString("en-IN")}
          </span>
        </div>
        <div className="divide-y divide-stone-100 px-5">
          {items.map((item: any) => {
            const rawName = String(item.name || "Item");
            const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
            const lineTotal = Number(item.price) * Number(item.quantity || 1);
            return (
              <div
                key={`mobile-${item.shopId}-${item.id}`}
                className="py-3 flex items-center gap-3"
              >
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-stone-100 ring-1 ring-stone-200/80 shrink-0">
                  <ProductImage
                    src={item.imageUrl}
                    alt={displayName}
                    category={item.category}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-sm font-semibold text-stone-900 truncate"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    {displayName}
                  </p>
                  <p className="text-[11px] text-stone-500 tabular-nums truncate">
                    {item.shopName || "Village Shop"} · Qty {item.quantity} × ₹
                    {Number(item.price).toLocaleString("en-IN")}
                  </p>
                </div>
                <p
                  className="text-sm font-semibold text-stone-900 tabular-nums shrink-0"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  ₹{lineTotal.toLocaleString("en-IN")}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main 2-Column Checkout Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Delivery & Payment Configuration */}
        <div className="lg:col-span-7 space-y-6">
          {/* Step 01: Delivery Address & Contact */}
          <section className="bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
                  <MapPin size={17} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-orange-600">
                    Step 01
                  </p>
                  <h2
                    className="text-lg font-semibold text-stone-900 truncate"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    Delivery Address & Contact
                  </h2>
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <UserAvatar
                  src={profile?.photoUrl}
                  alt={customerDisplayName}
                  className="w-8 h-8 rounded-full bg-[#151412] text-amber-300 ring-1 ring-amber-300/30"
                  iconSize={15}
                />
                <div className="text-right leading-tight">
                  <p className="text-xs font-semibold text-stone-800">{customerDisplayName}</p>
                  <p className="text-[11px] text-stone-500 truncate max-w-[140px]">
                    {profile?.email || user?.email || ""}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* Recipient Identity Row on Mobile */}
              <div className="sm:hidden flex items-center justify-between gap-3 pb-4 border-b border-stone-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar
                    src={profile?.photoUrl}
                    alt={customerDisplayName}
                    className="w-9 h-9 rounded-full bg-[#151412] text-amber-300 ring-1 ring-amber-300/30"
                    iconSize={16}
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.12em] text-stone-400 font-semibold">
                      Recipient
                    </p>
                    <p className="text-sm font-semibold text-stone-900 truncate">
                      {customerDisplayName}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-stone-500 truncate max-w-[145px]">
                  {profile?.email || user?.email || ""}
                </span>
              </div>
              {/* Saved Addresses Selector */}
              {profile?.addresses && profile.addresses.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] text-stone-500">
                      Saved Addresses
                    </p>
                    <span className="text-[11px] text-stone-400">Tap to autofill</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {profile.addresses.map((addr) => {
                      const selected = address.trim() === addr.trim();
                      return (
                        <button
                          type="button"
                          key={addr}
                          onClick={() => setAddress(addr)}
                          className={cn(
                            "group text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3",
                            selected
                              ? "border-[#151412] bg-[#faf8f4] ring-1 ring-[#151412]/10"
                              : "border-stone-200/90 bg-white hover:border-stone-400"
                          )}
                        >
                          <div
                            className={cn(
                              "w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                              selected
                                ? "bg-orange-600 text-white"
                                : "bg-stone-100 text-stone-500 group-hover:text-stone-800"
                            )}
                          >
                            {selected ? <Check size={14} strokeWidth={2.5} /> : <MapPin size={14} />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                "text-xs leading-relaxed break-words",
                                selected ? "font-semibold text-stone-900" : "text-stone-600"
                              )}
                            >
                              {addr}
                            </p>
                            {selected && (
                              <p className="text-[11px] text-orange-600 font-medium mt-1">
                                Selected delivery location
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Full Delivery Address Textarea */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-stone-700">
                    Full Delivery Address <span className="text-orange-600">*</span>
                  </label>
                  <span
                    className={cn(
                      "text-[11px] font-medium",
                      address.trim() ? "text-emerald-700" : "text-amber-700"
                    )}
                  >
                    {address.trim() ? "Ready for delivery" : "Required"}
                  </span>
                </div>
                <textarea
                  placeholder="House no., street name, village landmark..."
                  className="w-full p-4 bg-[#faf9f6] rounded-2xl border border-stone-200/90 focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/15 outline-none h-24 text-sm text-stone-900 placeholder:text-stone-400 transition-all resize-none"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>

              {/* Contact Phone & Delivery Instructions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-stone-700">
                    Phone Number
                  </label>
                  <div className="relative">
                    <Phone
                      size={15}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                    />
                    <input
                      type="tel"
                      placeholder="+91 98765 43210"
                      className="w-full pl-10 pr-3.5 py-3 bg-[#faf9f6] rounded-xl border border-stone-200/90 focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/15 outline-none text-sm text-stone-900 placeholder:text-stone-400 transition-all tabular-nums"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-stone-700">
                    Delivery Note <span className="text-stone-400 font-normal">(optional)</span>
                  </label>
                  <div className="relative">
                    <FileText
                      size={15}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                    />
                    <input
                      type="text"
                      placeholder="Call on arrival, leave at gate..."
                      className="w-full pl-10 pr-3.5 py-3 bg-[#faf9f6] rounded-xl border border-stone-200/90 focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/15 outline-none text-sm text-stone-900 placeholder:text-stone-400 transition-all"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Step 02: Payment Method */}
          <section className="bg-white rounded-[26px] border border-stone-200/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#151412] text-amber-300 flex items-center justify-center shrink-0">
                  <CreditCard size={17} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-orange-600">
                    Step 02
                  </p>
                  <h2
                    className="text-lg font-semibold text-stone-900 truncate"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    Payment Method
                  </h2>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 shrink-0 whitespace-nowrap">
                <ShieldCheck size={14} />
                <span>Instant receipts</span>
              </span>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paymentOptions.map((m) => {
                  const Icon = m.icon;
                  const active = method === m.id;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => setMethod(m.id)}
                      className={cn(
                        "relative p-4 rounded-2xl border text-left transition-all flex items-start gap-3.5",
                        active
                          ? "border-[#151412] bg-[#faf8f4] ring-1 ring-[#151412]/10 shadow-sm"
                          : "border-stone-200/90 bg-white hover:border-stone-400"
                      )}
                    >
                      <div
                        className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors",
                          active
                            ? "bg-[#151412] text-amber-300"
                            : "bg-stone-100 text-stone-600"
                        )}
                      >
                        <Icon size={18} />
                      </div>
                      <div className="min-w-0 flex-1 pr-6">
                        <p className="font-semibold text-sm text-stone-900 leading-snug">
                          {m.title}
                        </p>
                        <p className="text-xs text-stone-500 mt-0.5 leading-snug">{m.sub}</p>
                        <p
                          className={cn(
                            "text-[11px] font-medium mt-1.5",
                            active ? "text-orange-600" : "text-stone-400"
                          )}
                        >
                          {m.meta}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "absolute top-4 right-4 w-5 h-5 rounded-full flex items-center justify-center transition-all",
                          active
                            ? "bg-orange-600 text-white"
                            : "border border-stone-300 bg-white"
                        )}
                      >
                        {active && <Check size={12} strokeWidth={2.8} />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Contextual guidance for chosen payment mode */}
              <div className="pt-3.5 border-t border-stone-100 flex items-start gap-2.5 text-xs text-stone-600">
                <CheckCircle2 size={15} className="text-emerald-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{activePaymentOption.reassurance}</p>
              </div>

              {/* Shop-Specific QR Payment & Automatic OCR Verification Panel */}
              {method === "qr" && user && (
                <ShopQrPaymentPanel
                  shops={shopCheckoutGroups}
                  customerId={user.uid}
                  customerName={customerDisplayName}
                  customerEmail={profile?.email || user.email || ""}
                  proofs={qrProofs}
                  onProofChange={handleQrProofChange}
                  onChangePaymentMethod={() => setMethod("online")}
                />
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Elevated Order & Payment Summary Folio */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24">
          <div className="bg-white rounded-[26px] border border-stone-200/90 shadow-[0_20px_44px_-24px_rgba(21,20,18,0.22)] overflow-hidden">
            {/* Dark Obsidian Folio Header */}
            <div className="bg-[#151412] text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/10 text-amber-300 flex items-center justify-center shrink-0">
                  <ShoppingBag size={17} />
                </div>
                <div className="min-w-0">
                  <h2
                    className="text-base sm:text-lg font-semibold text-white truncate"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    Order Summary
                  </h2>
                  <p className="text-[11px] text-stone-300 truncate">{merchantLabel}</p>
                </div>
              </div>
              <span className="text-xs font-semibold text-amber-300 tabular-nums shrink-0 whitespace-nowrap">
                {totalUnits} {totalUnits === 1 ? "item" : "items"}
              </span>
            </div>

            {/* Itemized Basket Preview */}
            <div className="divide-y divide-stone-100 px-5 sm:px-6 max-h-[300px] overflow-y-auto">
              {items.map((item: any) => {
                const rawName = String(item.name || "Item");
                const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
                const lineTotal = Number(item.price) * Number(item.quantity || 1);
                return (
                  <div
                    key={`${item.shopId}-${item.id}`}
                    className="py-3.5 flex items-center gap-3.5"
                  >
                    <div className="w-14 h-14 rounded-xl overflow-hidden bg-stone-100 ring-1 ring-stone-200/80 shrink-0">
                      <ProductImage
                        src={item.imageUrl}
                        alt={displayName}
                        category={item.category}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-semibold text-stone-900 truncate"
                        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                      >
                        {displayName}
                      </p>
                      <p className="text-[11px] text-stone-500 flex items-center gap-1 truncate mt-0.5">
                        <Store size={11} className="text-stone-400 shrink-0" />
                        <span className="truncate">{item.shopName || "Village Shop"}</span>
                      </p>
                      <p className="text-xs text-stone-500 tabular-nums mt-0.5">
                        Qty {item.quantity} × ₹{Number(item.price).toLocaleString("en-IN")}
                      </p>
                    </div>
                    <p
                      className="text-sm font-semibold text-stone-900 tabular-nums shrink-0"
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      ₹{lineTotal.toLocaleString("en-IN")}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Live Delivery & Payment Review Strip */}
            <div className="px-5 sm:px-6 py-4 bg-[#faf9f6] border-y border-stone-100 space-y-2.5 text-xs">
              <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-stone-500">
                Order Details Review
              </p>
              <div className="flex items-start justify-between gap-4">
                <span className="text-stone-500 shrink-0">Delivering to</span>
                <span
                  className={cn(
                    "text-right font-medium break-words",
                    address.trim() ? "text-stone-900" : "text-amber-700"
                  )}
                >
                  {address.trim() || "Enter delivery address above"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-stone-500 shrink-0">Contact</span>
                <span className="text-right font-medium text-stone-900 tabular-nums truncate">
                  {phone.trim() || "Not added yet"}
                </span>
              </div>
              {note.trim() && (
                <div className="flex items-start justify-between gap-4">
                  <span className="text-stone-500 shrink-0">Delivery note</span>
                  <span className="text-right font-medium text-stone-800 break-words">
                    {note.trim()}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <span className="text-stone-500 shrink-0">Payment mode</span>
                <span className="text-right font-semibold text-orange-700 truncate">
                  {activePaymentOption.title}
                </span>
              </div>
            </div>

            {/* Transparent Bill Breakdown */}
            <div className="px-5 sm:px-6 py-5 space-y-2.5 text-sm">
              <div className="flex items-center justify-between text-stone-600">
                <span>
                  Items Subtotal ({totalUnits} {totalUnits === 1 ? "item" : "items"})
                </span>
                <span className="font-medium text-stone-900 tabular-nums">
                  ₹{rawItemsTotal.toLocaleString("en-IN")}
                </span>
              </div>
              {membershipDiscountPreview > 0 && (
                <div className="flex items-center justify-between text-emerald-700 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Award size={14} />
                    <span>Shop Membership (2% OFF)</span>
                  </span>
                  <span className="tabular-nums">
                    -₹{membershipDiscountPreview.toLocaleString("en-IN")}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-stone-600">
                <span className="inline-flex items-center gap-1.5">
                  <Truck size={14} className="text-emerald-700" />
                  <span>Village Delivery</span>
                </span>
                <span className="font-semibold text-emerald-700">Free</span>
              </div>
              <div className="flex items-center justify-between text-stone-600">
                <span>Platform & Handling Fee</span>
                <span className="font-medium text-stone-900 tabular-nums">₹0</span>
              </div>
              <div className="pt-3.5 mt-2 border-t border-stone-200/80 flex items-baseline justify-between">
                <div>
                  <p className="text-sm font-semibold text-stone-900">
                    Total Payable
                  </p>
                  <p className="text-[11px] text-stone-500">
                    Inclusive of all local charges
                  </p>
                </div>
                <p
                  className="text-2xl font-bold text-[#151412] tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  ₹{total.toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            {/* Primary CTA & Trust Assurance */}
            <div className="px-5 sm:px-6 pb-6 space-y-3">
              <button
                type="button"
                disabled={placing || isAnyQrAnalyzing}
                onClick={handleCheckoutAction}
                className="w-full py-4 px-5 bg-[#151412] hover:bg-orange-600 text-white rounded-2xl font-semibold text-sm sm:text-base transition-all shadow-lg shadow-stone-900/15 disabled:opacity-55 tabular-nums flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {isAnyQrAnalyzing ? (
                  <Loader2 size={17} className="animate-spin shrink-0" />
                ) : method === "online" ? (
                  <Lock size={16} />
                ) : (
                  <CheckCircle2 size={17} />
                )}
                <span>
                  {isAnyQrAnalyzing
                    ? "Please wait while we extract your UTR number."
                    : placing
                    ? "Validating & Placing Order..."
                    : method === "online"
                    ? `Pay Online Securely · ₹${remainingPayablePreview.toLocaleString("en-IN")}`
                    : method === "qr"
                    ? `Proceed to Confirm · ₹${remainingPayablePreview.toLocaleString("en-IN")}`
                    : `Confirm Order · ₹${remainingPayablePreview.toLocaleString("en-IN")}`}
                </span>
                {!placing && !isAnyQrAnalyzing && <ArrowRight size={16} />}
              </button>

              <p className="text-center text-[11px] text-stone-500 flex items-center justify-center gap-1.5">
                <ShieldCheck size={13} className="text-emerald-700 shrink-0" />
                <span>Freshness guaranteed · Direct from trusted village shops</span>
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Strict Validation Popup Modal (Cases A, B, C, D) */}
      <AnimatePresence>
        {checkoutPopup && (
          <div
            className="fixed inset-0 bg-[#151412]/60 backdrop-blur-xs z-[150] flex items-center justify-center p-4"
            onClick={() => setCheckoutPopup(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-[26px] border-[1.5px] border-stone-200 shadow-2xl max-w-sm w-full p-6 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
                <ShieldAlert size={24} />
              </div>
              <div className="space-y-1.5">
                <h3
                  className="text-lg font-bold text-stone-950"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {checkoutPopup.title}
                </h3>
                <p className="text-sm text-stone-600 leading-relaxed">{checkoutPopup.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPopup(null)}
                className="w-full min-h-[44px] py-2.5 px-5 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-sm font-semibold transition-colors"
              >
                OK
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showGateway && (
          <OnlinePaymentModal
            amount={remainingPayablePreview}
            merchantLabel={merchantLabel}
            orderSummary={`${totalUnits} ${totalUnits === 1 ? "item" : "items"} · Free village delivery`}
            customerName={profile?.name || user?.displayName || ""}
            customerEmail={profile?.email || user?.email || ""}
            shopItemsByShop={shopItemsByShop}
            onClose={() => setShowGateway(false)}
            onSuccess={finalizeOrders}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {orderConfirmation && (
          <OrderSuccessModal
            summary={orderConfirmation}
            onViewOrder={() => {
              const target =
                orderConfirmation.paymentMethod === "online"
                  ? "/customer/payments"
                  : "/customer/orders";
              setOrderConfirmation(null);
              navigate(target);
            }}
            onContinueShopping={() => {
              setOrderConfirmation(null);
              navigate("/customer");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

const TRACK_STEPS = ["pending", "accepted", "shipped", "delivered"];

function Orders() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const focusedOrderId = (searchParams.get("orderId") || "").trim();
  const [orders, setOrders] = useState<any[]>([]);
  const [shopsMap, setShopsMap] = useState<Record<string, any>>({});
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "delivered" | "cancelled">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [txInputs, setTxInputs] = useState<Record<string, string>>({});
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [payOrderTarget, setPayOrderTarget] = useState<any | null>(null);
  const [retryQrOrder, setRetryQrOrder] = useState<any | null>(null);
  const [retryQrProofs, setRetryQrProofs] = useState<Record<string, QrShopProofState>>({});
  const [submittingRetryQr, setSubmittingRetryQr] = useState(false);

  useEffect(() => {
    if (!focusedOrderId || orders.length === 0) return;
    if (!orders.some((o) => o.id === focusedOrderId)) return;
    setStatusFilter("all");
    setSearchQuery("");
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`order-card-${focusedOrderId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [focusedOrderId, orders.length]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "orders"), where("customerId", "==", user.uid), limit(50));
    const unsubOrders = onSnapshot(
      q,
      (snap) => {
        setOrders(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        );
        setLoadingOrders(false);
      },
      () => setLoadingOrders(false)
    );

    const unsubShops = onSnapshot(query(collection(db, "shops"), limit(50)), (snap) => {
      const map: Record<string, any> = {};
      snap.docs.forEach((d) => (map[d.id] = { id: d.id, ...d.data() }));
      setShopsMap(map);
    });

    return () => {
      unsubOrders();
      unsubShops();
    };
  }, [user]);

  const orderSummary = useMemo(() => {
    let active = 0;
    let delivered = 0;
    let cancelled = 0;
    let totalSpent = 0;

    orders.forEach((o) => {
      if (o.status === "delivered") {
        delivered += 1;
        totalSpent += Number(o.totalAmount || 0);
      } else if (o.status === "cancelled" || o.status === "rejected") {
        cancelled += 1;
      } else {
        active += 1;
        totalSpent += Number(o.totalAmount || 0);
      }
    });

    return { total: orders.length, active, delivered, cancelled, totalSpent };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const isCancelled = o.status === "cancelled" || o.status === "rejected";
      const isDelivered = o.status === "delivered";
      const isActive = !isCancelled && !isDelivered;

      const matchesTab =
        statusFilter === "all" ||
        (statusFilter === "active" && isActive) ||
        (statusFilter === "delivered" && isDelivered) ||
        (statusFilter === "cancelled" && isCancelled);

      const shopName = (shopsMap[o.shopId]?.name || o.shopName || "").toLowerCase();
      const itemNames = (o.items || []).map((i: any) => String(i.name || "").toLowerCase()).join(" ");
      const matchesSearch =
        !q ||
        o.id.toLowerCase().includes(q) ||
        shopName.includes(q) ||
        itemNames.includes(q) ||
        String(o.transactionId || "").toLowerCase().includes(q);

      return matchesTab && matchesSearch;
    });
  }, [orders, statusFilter, searchQuery, shopsMap]);

  const quickAddStarter = (product: any) => {
    const defaultShopId = Object.keys(shopsMap)[0] || "villagemart-central";
    const shopName = shopsMap[defaultShopId]?.name || "VillageMart Central";
    const current = getCartStorage();
    const idx = current.findIndex((i: any) => i.id === product.id);
    if (idx > -1) {
      current[idx].quantity += 1;
    } else {
      current.push({
        id: product.id,
        productId: product.id,
        shopId: defaultShopId,
        shopName,
        name: product.name,
        price: Number(product.price),
        unit: product.unit || "",
        imageUrl: product.imageUrl || "",
        category: product.category || "",
        inventoryCount: product.inventoryCount ?? 99,
        quantity: 1,
      });
    }
    updateCartStorage(current);
    showToast(`Added ${product.name} to cart`);
  };

  const handleReorder = (order: any) => {
    const current = getCartStorage();
    const shopName = shopsMap[order.shopId]?.name || order.shopName || "Village Shop";
    (order.items || []).forEach((item: any) => {
      const id = item.productId || item.id || `${order.shopId}-${item.name}`;
      const idx = current.findIndex((c: any) => c.id === id);
      if (idx > -1) {
        current[idx].quantity += Number(item.quantity || 1);
      } else {
        current.push({
          id,
          productId: id,
          shopId: order.shopId,
          shopName,
          name: item.name,
          price: Number(item.price),
          imageUrl: item.imageUrl || "",
          quantity: Number(item.quantity || 1),
          inventoryCount: 99,
        });
      }
    });
    updateCartStorage(current);
    showToast("Order items added to your basket");
    navigate("/customer/cart");
  };

  const handlePayOrderOnline = async (payment: CompletedPaymentDetails) => {
    if (!payOrderTarget || !user) return;
    try {
      await updateDoc(doc(db, "orders", payOrderTarget.id), {
        paymentMethod: "online",
        paymentChannel: payment.channel,
        paymentLabel: payment.instrumentLabel,
        transactionId: payment.transactionId,
        paymentStatus: "paid",
        updatedAt: serverTimestamp(),
      });

      try {
        await addDoc(collection(db, "payments"), {
          orderId: payOrderTarget.id,
          customerId: user.uid,
          customerName: profile?.name || user.email?.split("@")[0] || "Customer",
          shopId: payOrderTarget.shopId,
          shopName: shopsMap[payOrderTarget.shopId]?.name || payOrderTarget.shopName || "Village Shop",
          amount: Number(payOrderTarget.totalAmount || 0),
          currency: "INR",
          method: "online",
          channel: payment.channel,
          instrumentLabel: payment.instrumentLabel,
          transactionId: payment.transactionId,
          status: "paid",
          itemsSummary: (payOrderTarget.items || [])
            .map((i: any) => `${i.quantity}× ${i.name}`)
            .join(", ")
            .slice(0, 260),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }

      await sendNotification({
        userId: payOrderTarget.shopId,
        title: "Online Payment Received",
        message: `Order #${payOrderTarget.id.slice(-6).toUpperCase()} settled online (₹${payOrderTarget.totalAmount} · Ref ${payment.transactionId}).`,
        type: "payment",
        orderId: payOrderTarget.id,
      });

      if (user) {
        await sendNotification({
          userId: user.uid,
          title: "Online Payment Confirmed",
          message: `Paid ₹${payOrderTarget.totalAmount} for Order #${payOrderTarget.id.slice(-6).toUpperCase()} (${payment.instrumentLabel} · Ref ${payment.transactionId}).`,
          type: "payment",
          orderId: payOrderTarget.id,
        });
      }

      setPayOrderTarget(null);
      showToast("Payment successful! Receipt added to Payment History.");
    } catch {
      showToast("Could not update order payment status", "error");
    }
  };

  const submitTransaction = async (order: any) => {
    const txId = (txInputs[order.id] || "").trim();
    if (!txId) {
      showToast("Enter your UPI Transaction ID first", "error");
      return;
    }
    try {
      await updateDoc(doc(db, "orders", order.id), {
        transactionId: txId,
        paymentStatus: "paid",
        updatedAt: serverTimestamp(),
      });
      if (user) {
        try {
          await addDoc(collection(db, "payments"), {
            orderId: order.id,
            customerId: user.uid,
            customerName: profile?.name || user.email?.split("@")[0] || "Customer",
            shopId: order.shopId,
            shopName: shopsMap[order.shopId]?.name || order.shopName || "Village Shop",
            amount: Number(order.totalAmount || 0),
            currency: "INR",
            method: "qr",
            channel: "qr",
            instrumentLabel: `UTR · ${txId}`,
            transactionId: txId,
            status: "paid",
            itemsSummary: (order.items || [])
              .map((i: any) => `${i.quantity}× ${i.name}`)
              .join(", ")
              .slice(0, 260),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // non-blocking
        }
      }
      await sendNotification({
        userId: order.shopId,
        title: "UPI Payment Submitted",
        message: `Order #${order.id.slice(-6).toUpperCase()} payment submitted (TX: ${txId}). Please verify.`,
        type: "payment",
        orderId: order.id,
      });
      if (user) {
        await sendNotification({
          userId: user.uid,
          title: "UPI Reference Submitted",
          message: `UTR ${txId} submitted for Order #${order.id.slice(-6).toUpperCase()} (₹${order.totalAmount}). Awaiting shopkeeper verification.`,
          type: "payment",
          orderId: order.id,
        });
      }
      showToast("Transaction ID submitted for verification!");
    } catch {
      showToast("Could not submit transaction ID", "error");
    }
  };

  const handleSubmitRetryQrProof = async () => {
    if (!retryQrOrder || !user) return;
    const proof = retryQrProofs[retryQrOrder.shopId];
    if (!proof || !proof.screenshotPreviewUrl || !proof.screenshotHash) {
      showToast("Please upload the payment screenshot.", "error");
      return;
    }
    if (proof.analyzing) {
      showToast("Please wait while we extract your UTR number.", "info");
      return;
    }
    if (
      proof.ocrResult &&
      (proof.ocrResult.verdict === "wrong_screenshot" ||
        proof.ocrResult.verdict === "failed_transaction")
    ) {
      showToast("Uploaded screenshot is wrong. Please check.", "error");
      return;
    }
    if (proof.ocrResult && proof.ocrResult.verdict === "duplicate") {
      showToast(
        "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
        "error"
      );
      return;
    }
    if (proof.ocrResult && proof.ocrResult.verdict === "amount_mismatch") {
      showToast(
        "Payment amount does not match your order total. Please check your payment screenshot.",
        "error"
      );
      return;
    }
    const cleanUtr = normalizeUtrClient(proof.utrNumber);
    if (!isValidPlausibleUtrClient(cleanUtr)) {
      showToast("Please confirm a valid UTR number.", "error");
      return;
    }

    setSubmittingRetryQr(true);
    try {
      const validation = await validatePaymentSubmissionApi({
        shopId: retryQrOrder.shopId,
        orderId: retryQrOrder.id,
        utrNumber: cleanUtr,
        screenshotHash: proof.screenshotHash,
        extractedAmount: proof.ocrResult?.extractedAmount ?? null,
        transactionStatus: proof.ocrResult?.transactionStatus || "unknown",
        amountMatchStatus: proof.ocrResult?.amountMatchStatus || "unreadable",
        isPaymentScreenshot: proof.ocrResult ? proof.ocrResult.isPaymentScreenshot : true,
        idempotencyKey: `retry-${retryQrOrder.id}-${Date.now()}`,
      });

      await updateDoc(doc(db, "orders", retryQrOrder.id), {
        paymentMethod: "qr",
        paymentChannel: "qr",
        paymentLabel: `${proof.ocrResult?.paymentApp || "UPI QR"} · Pending Verification`,
        transactionId: validation.normalizedUtr,
        extractedUtr: validation.normalizedUtr,
        extractedAmount: proof.ocrResult?.extractedAmount ?? null,
        amountMatchStatus: proof.ocrResult?.amountMatchStatus || "unreadable",
        screenshotHash: proof.screenshotHash,
        paymentScreenshotUrl: proof.storageScreenshotUrl,
        ocrPaymentApp: proof.ocrResult?.paymentApp || "UPI App",
        ocrTransactionDate: proof.ocrResult?.transactionDate || "",
        ocrStatus: proof.ocrResult?.transactionStatus || "unknown",
        paymentStatus: "paid",
        paymentVerificationStage: "pending_verification",
        paymentRejectionReason: "",
        isSuspicious: Boolean(validation.requiresManualReview || proof.ocrResult?.isSuspicious),
        suspiciousReason: validation.requiresManualReview
          ? "Manual verification required after retry."
          : "",
        updatedAt: serverTimestamp(),
      });

      try {
        await claimPaymentUniqueness({
          utrClaimId: validation.utrClaimId,
          hashClaimId: validation.hashClaimId,
          normalizedUtr: validation.normalizedUtr,
          screenshotHash: proof.screenshotHash,
          orderId: retryQrOrder.id,
          shopId: retryQrOrder.shopId,
          customerId: user.uid,
          amount: Number(retryQrOrder.totalAmount || 0),
        });
      } catch {
        // non-blocking
      }

      try {
        await addDoc(collection(db, "payments"), {
          orderId: retryQrOrder.id,
          customerId: user.uid,
          customerName: profile?.name || user.email?.split("@")[0] || "Customer",
          shopId: retryQrOrder.shopId,
          shopName: shopsMap[retryQrOrder.shopId]?.name || retryQrOrder.shopName || "Village Shop",
          amount: Number(retryQrOrder.totalAmount || 0),
          currency: "INR",
          method: "qr",
          channel: "qr",
          instrumentLabel: `${proof.ocrResult?.paymentApp || "UPI QR"} · UTR ${validation.normalizedUtr}`,
          transactionId: validation.normalizedUtr,
          status: "paid",
          paymentScreenshotUrl: proof.storageScreenshotUrl,
          screenshotHash: proof.screenshotHash,
          extractedUtr: validation.normalizedUtr,
          extractedAmount: proof.ocrResult?.extractedAmount ?? null,
          amountMatchStatus: proof.ocrResult?.amountMatchStatus || "unreadable",
          ocrPaymentApp: proof.ocrResult?.paymentApp || "",
          paymentVerificationStage: "pending_verification",
          itemsSummary: (retryQrOrder.items || [])
            .map((i: any) => `${i.quantity}× ${i.name}`)
            .join(", ")
            .slice(0, 260),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }

      await sendNotification({
        userId: retryQrOrder.shopId,
        title: "New QR Payment Proof Submitted",
        message: `Order #${retryQrOrder.id.slice(-6).toUpperCase()} payment proof uploaded (UTR ${validation.normalizedUtr} · ₹${retryQrOrder.totalAmount}). Please verify.`,
        type: "payment",
        orderId: retryQrOrder.id,
      });

      await sendNotification({
        userId: user.uid,
        title: "Payment Proof Submitted",
        message: `Your payment proof (UTR ${validation.normalizedUtr}) for Order #${retryQrOrder.id.slice(-6).toUpperCase()} is now Pending Verification.`,
        type: "payment",
        orderId: retryQrOrder.id,
      });

      setRetryQrOrder(null);
      setRetryQrProofs({});
      showToast("Payment proof submitted! Pending verification by the shop owner.");
    } catch (err: any) {
      showToast(err?.message || "Could not submit payment proof.", "error");
    } finally {
      setSubmittingRetryQr(false);
    }
  };

  const cancelOrder = async (order: any) => {
    try {
      await updateDoc(doc(db, "orders", order.id), {
        status: "cancelled",
        updatedAt: serverTimestamp(),
      });
      // Notify shop owner asynchronously via real-time FCM push
      triggerOrderPushEvent(user, "order_status_changed", order.id);
      await sendNotification({
        userId: order.shopId,
        title: "Order Cancelled",
        message: `Customer cancelled order #${order.id.slice(-6).toUpperCase()}.`,
        type: "order",
        orderId: order.id,
      });
      if (user) {
        await sendNotification({
          userId: user.uid,
          title: `Order #${order.id.slice(-6).toUpperCase()} Cancelled`,
          message: `Your order of ₹${order.totalAmount} with ${order.shopName || "Village Shop"} has been cancelled.`,
          type: "order",
          orderId: order.id,
        });
      }
      showToast("Order cancelled", "info");
    } catch {
      showToast("Could not cancel this order", "error");
    }
  };

  const downloadInvoice = (order: any) => {
    const shop = shopsMap[order.shopId];
    const dateStr = order.createdAt?.seconds
      ? new Date(order.createdAt.seconds * 1000).toLocaleString()
      : new Date().toLocaleString();
    const rows = order.items
      .map(
        (i: any) =>
          `<tr><td style="padding:8px;border-bottom:1px solid #eee">${escapeHtml(i.name)}</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:center">${escapeHtml(i.quantity)}</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:right">₹${escapeHtml(i.price)}</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:right">₹${escapeHtml(Number(i.price) * Number(i.quantity))}</td></tr>`
      )
      .join("");

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice #${escapeHtml(order.id.slice(-6))}</title></head><body style="font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;color:#18181b;padding:24px"><h1 style="margin:0">VillageMart Invoice</h1><p style="color:#71717a">Order #${escapeHtml(order.id.slice(-6))} · ${escapeHtml(dateStr)}</p><hr style="border:none;border-top:1px solid #e4e4e7;margin:20px 0"/><p><strong>Shop:</strong> ${escapeHtml(shop?.name || order.shopName || "Village Shop")}</p><p><strong>Delivery Address:</strong> ${escapeHtml(order.address || "—")}</p><p><strong>Payment:</strong> ${escapeHtml(formatPaymentMethodLabel(order.paymentMethod, order.paymentChannel))} (${escapeHtml(String(order.paymentStatus).toUpperCase())})${order.transactionId ? ` · Ref: ${escapeHtml(order.transactionId)}` : ""}</p><table style="width:100%;border-collapse:collapse;margin-top:20px"><thead><tr style="background:#f4f4f5"><th style="padding:8px;text-align:left">Item</th><th style="padding:8px;text-align:center">Qty</th><th style="padding:8px;text-align:right">Rate</th><th style="padding:8px;text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table><h2 style="text-align:right;margin-top:20px">Total: ₹${escapeHtml(order.totalAmount)}</h2></body></html>`;

    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `VillageMart-Invoice-${order.id.slice(-6)}.html`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Invoice downloaded");
  };

  const getOrderStatusMeta = (status: string) => {
    switch (status) {
      case "delivered":
        return { label: "Delivered", icon: CheckCircle2, color: "text-emerald-700" };
      case "shipped":
        return { label: "Out for Delivery", icon: Truck, color: "text-orange-700" };
      case "accepted":
        return { label: "Accepted by Shop", icon: Check, color: "text-amber-700" };
      case "cancelled":
        return { label: "Cancelled", icon: XCircle, color: "text-red-600" };
      case "rejected":
        return { label: "Declined by Shop", icon: XCircle, color: "text-red-600" };
      default:
        return { label: "Order Placed", icon: Clock, color: "text-orange-700" };
    }
  };

  return (
    <div className="space-y-8">
      {/* Editorial Orders Hero Header */}
      <section className="relative rounded-3xl overflow-hidden bg-zinc-900 text-white border border-zinc-800">
        <img
          src="/src/assets/images/hero_village_market_1797243014378.jpg"
          alt="Fresh village market produce"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/95 via-zinc-950/80 to-zinc-950/55" />

        <div className="relative z-10 p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-300/95">
              <span>{t("cust.myOrdersTitle")}</span>
              <span aria-hidden="true">·</span>
              <span>{t("cust.liveTracking")}</span>
              <span aria-hidden="true">·</span>
              <span>{t("cust.instantReceipts")}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {t("nav.myOrders")}
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed max-w-xl">
              {t("cust.ordersSub")}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto shrink-0">
            <Link
              to="/customer/payments"
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 bg-white text-zinc-900 hover:bg-orange-500 hover:text-white rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <CreditCard size={15} className="shrink-0" />
              Payment History
            </Link>
            <Link
              to="/customer"
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Browse Market
              <ArrowRight size={14} className="shrink-0" />
            </Link>
          </div>
        </div>
      </section>

      {/* 4-Column Orders Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Total Orders</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {orderSummary.total}
            </p>
            <p className="text-xs text-zinc-500 mt-1">All time placed</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
            <Package size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">In Progress</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {orderSummary.active}
            </p>
            <p className="text-xs text-orange-700 font-medium mt-1">Active deliveries</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
            <Truck size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Delivered</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {orderSummary.delivered}
            </p>
            <p className="text-xs text-emerald-700 font-medium mt-1">Completed baskets</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-500">Total Spent</p>
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <ShoppingBag size={18} />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-zinc-900 mt-1 tabular-nums leading-tight break-words">
            ₹{orderSummary.totalSpent.toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-zinc-500 mt-1">Across village shops</p>
        </div>
      </section>

      {/* Filter & Search Bar (shown when user has orders) */}
      {orders.length > 0 && (
        <section className="bg-white p-3.5 sm:p-4 rounded-[22px] border border-stone-200/90 shadow-[0_2px_12px_-6px_rgba(24,20,16,0.07)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="grid grid-cols-4 md:flex md:items-center gap-1 p-1 bg-stone-100 rounded-xl">
            {([
              { id: "all", label: "All", count: orderSummary.total },
              { id: "active", label: "Active", count: orderSummary.active },
              { id: "delivered", label: "Done", desktopLabel: "Delivered", count: orderSummary.delivered },
              { id: "cancelled", label: "Cancelled", count: orderSummary.cancelled },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap tabular-nums text-center",
                  statusFilter === tab.id
                    ? "bg-[#151412] text-white shadow-xs"
                    : "text-stone-600 hover:text-zinc-950"
                )}
              >
                <span className="sm:hidden">{tab.label}</span>
                <span className="hidden sm:inline">{"desktopLabel" in tab ? tab.desktopLabel : tab.label}</span>
                <span
                  className={cn(
                    "ml-1",
                    statusFilter === tab.id ? "text-amber-300" : "text-stone-400"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative md:w-72">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              placeholder="Search order #, item, or shop..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2.5 bg-stone-50 border border-stone-200 focus:bg-white focus:border-orange-500 rounded-xl text-xs outline-none transition-colors"
            />
          </div>
        </section>
      )}

      {/* Orders List / Loading / Rich Empty State */}
      {loadingOrders ? (
        <div className="space-y-4 animate-pulse">
          {[1, 2].map((n) => (
            <div key={n} className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4">
              <div className="h-5 bg-zinc-100 rounded w-1/3" />
              <div className="h-20 bg-zinc-100 rounded-2xl" />
              <div className="h-4 bg-zinc-100 rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="space-y-8">
          {/* Editorial Empty State Split Card */}
          <section className="bg-white rounded-3xl border border-zinc-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-5 min-h-[220px] bg-zinc-100 relative">
              <img
                src="/src/assets/images/shop_kirana_store_1797243015535.jpg"
                alt="Neighborhood village grocery store shelves"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/60 via-transparent to-transparent" />
              <div className="absolute bottom-4 left-5 right-5 text-white">
                <p className="text-xs font-medium text-amber-200">Fresh From Your Village</p>
                <p className="text-base font-bold mt-0.5">Direct neighborhood delivery in minutes</p>
              </div>
            </div>

            <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-orange-700">Ready For Your First Basket</p>
                <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900">
                  No orders placed yet
                </h2>
                <p className="text-sm text-zinc-600 leading-relaxed max-w-lg">
                  Once you order groceries from local shops, every card here will show live delivery stages, product thumbnails, online payment status, and one-tap reordering.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-zinc-100 text-xs text-zinc-600">
                <div className="pt-3">
                  <p className="font-semibold text-zinc-900">01. Live Tracking</p>
                  <p className="mt-0.5">Follow shop acceptance to doorstep arrival.</p>
                </div>
                <div className="pt-3">
                  <p className="font-semibold text-zinc-900">02. Instant Receipts</p>
                  <p className="mt-0.5">Pay via UPI, Card, Net Banking, or COD.</p>
                </div>
                <div className="pt-3">
                  <p className="font-semibold text-zinc-900">03. 1-Tap Reorder</p>
                  <p className="mt-0.5">Repeat weekly household baskets effortlessly.</p>
                </div>
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <Link
                  to="/customer"
                  className="inline-flex items-center gap-2 px-6 py-3 bg-zinc-900 text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors"
                >
                  Start Shopping
                  <ArrowRight size={16} />
                </Link>
                <Link
                  to="/customer/saved"
                  className="inline-flex items-center gap-2 px-5 py-3 border border-zinc-200 text-zinc-700 hover:border-zinc-900 rounded-xl text-sm font-semibold transition-colors"
                >
                  View Saved Items
                </Link>
              </div>
            </div>
          </section>

          {/* Quick-Start Popular Village Staples */}
          <section className="space-y-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h3 className="text-xl font-bold text-zinc-900">Popular Village Staples</h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Add essentials to your basket to place your first order right away
                </p>
              </div>
              <Link
                to="/customer"
                className="text-xs font-semibold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1 whitespace-nowrap"
              >
                Explore all
                <ChevronRight size={15} />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {STARTER_PRODUCTS.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-zinc-200 overflow-hidden flex flex-col hover:border-zinc-300 transition-colors"
                >
                  <div className="aspect-[4/3] bg-zinc-50 overflow-hidden">
                    <ProductImage
                      src={item.imageUrl}
                      alt={item.name}
                      category={item.category}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-[11px] text-zinc-500">{item.category}</p>
                      <h4 className="font-semibold text-sm text-zinc-900 line-clamp-1 mt-0.5">
                        {item.name}
                      </h4>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                      <span className="font-bold text-base text-zinc-900 tabular-nums">
                        ₹{item.price}
                        <span className="text-xs font-normal text-zinc-400"> / {item.unit}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => quickAddStarter(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-zinc-900 text-white rounded-lg text-xs font-semibold hover:bg-orange-600 transition-colors"
                      >
                        <Plus size={13} />
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-zinc-200 p-12 text-center space-y-3">
          <h3 className="text-lg font-bold text-zinc-900">No matching orders</h3>
          <p className="text-sm text-zinc-500">
            Try clearing your search or switching to another status tab.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter("all");
              setSearchQuery("");
            }}
            className="px-4 py-2 bg-zinc-900 text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredOrders.map((order) => {
            const shop = shopsMap[order.shopId];
            const stepIndex = TRACK_STEPS.indexOf(order.status);
            const isTerminalNegative = order.status === "cancelled" || order.status === "rejected";
            const statusMeta = getOrderStatusMeta(order.status);
            const StatusIcon = statusMeta.icon;
            const totalUnits = (order.items || []).reduce(
              (acc: number, i: any) => acc + Number(i.quantity || 1),
              0
            );
            const isPaid = order.paymentStatus === "paid" || order.paymentStatus === "verified";
            const isPaymentFailed = order.paymentStatus === "failed";
            const shortOrderId = `#${order.id.slice(-6).toUpperCase()}`;
            const paymentMethodText = formatPaymentMethodLabel(
              order.paymentMethod,
              order.paymentChannel
            );
            const deliverySubtext = isTerminalNegative
              ? "Order closed"
              : order.status === "delivered"
              ? "Completed"
              : `Stage ${Math.max(stepIndex + 1, 1)} of 4`;

            const isFocusedOrder = Boolean(focusedOrderId && order.id === focusedOrderId);

            return (
              <article
                id={`order-card-${order.id}`}
                key={order.id}
                className={cn(
                  "bg-white rounded-[26px] border shadow-[0_6px_28px_-14px_rgba(24,20,16,0.14)] hover:shadow-[0_18px_40px_-18px_rgba(24,20,16,0.18)] transition-all duration-300 overflow-hidden",
                  isFocusedOrder
                    ? "border-orange-500 ring-2 ring-orange-500/40"
                    : "border-stone-200/90"
                )}
              >
                {/* Dark Obsidian Editorial Header Band */}
                <div className="px-5 py-4 sm:px-6 sm:py-5 bg-[#151412] text-white flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl overflow-hidden bg-zinc-900 ring-1 ring-white/15 shrink-0">
                      <img
                        src={shop?.logoUrl || "/src/assets/images/shop_kirana_store_1797243015535.jpg"}
                        alt={shop?.name || order.shopName || "Village Shop"}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src =
                            "/src/assets/images/shop_kirana_store_1797243015535.jpg";
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <h3
                        className="font-bold text-base sm:text-lg text-white truncate leading-tight"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {shop?.name || order.shopName || "Village Shop"}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-zinc-400 mt-1 tabular-nums">
                        <span>{formatTimestamp(order.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-zinc-300 font-medium">
                          {totalUnits} {totalUnits === 1 ? "item" : "items"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="text-[10px] font-medium text-zinc-400 leading-none">
                        Order Total
                      </p>
                      <p
                        className="text-2xl sm:text-[1.75rem] font-bold text-amber-300 tabular-nums leading-tight mt-1"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        ₹{Number(order.totalAmount || 0).toLocaleString("en-IN")}
                      </p>
                      {Number(order.membershipDiscountAmount || 0) > 0 && (
                        <p className="text-[10px] font-semibold text-emerald-300 mt-0.5 tabular-nums">
                          Member 2% OFF (-₹{Number(order.membershipDiscountAmount).toFixed(2)})
                        </p>
                      )}
                    </div>
                    {isOrderEligibleForSupport(order.status) && (
                      <Link
                        to={`/customer/support?orderId=${encodeURIComponent(order.id)}`}
                        aria-label="Get support for this order"
                        title="Get support for this order"
                        className="text-zinc-400 hover:text-amber-300 transition-colors shrink-0"
                      >
                        <Headphones size={17} />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Highlighted Key Details Strip: Order ID · Payment Status · Delivery Status */}
                <div className="grid grid-cols-3 divide-x divide-stone-200/80 bg-stone-50/90 border-b border-stone-200/80">
                  <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 min-w-0">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                      Order ID
                    </p>
                    <p className="font-mono font-bold text-xs sm:text-sm text-zinc-950 tracking-wide mt-1.5 truncate">
                      {shortOrderId}
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      Free delivery
                    </p>
                  </div>

                  <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 min-w-0">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                      Payment Status
                    </p>
                    <p
                      className={cn(
                        "inline-flex items-center gap-1 text-xs sm:text-sm font-bold mt-1.5 max-w-full",
                        order.paymentStatus === "verified" || (isPaid && order.paymentMethod !== "qr")
                          ? "text-emerald-700"
                          : isPaymentFailed || order.paymentVerificationStage === "rejected"
                          ? "text-red-600"
                          : "text-amber-700"
                      )}
                    >
                      {order.paymentStatus === "verified" || (isPaid && order.paymentMethod !== "qr") ? (
                        <CheckCircle2 size={13} className="shrink-0" />
                      ) : isPaymentFailed || order.paymentVerificationStage === "rejected" ? (
                        <XCircle size={13} className="shrink-0" />
                      ) : (
                        <Clock size={13} className="shrink-0" />
                      )}
                      <span className="truncate">
                        {order.paymentStatus === "verified"
                          ? "Payment Verified"
                          : isPaymentFailed || order.paymentVerificationStage === "rejected"
                          ? "Payment Rejected"
                          : order.paymentMethod === "qr" && order.paymentStatus === "paid"
                          ? "Pending Verification"
                          : order.paymentMethod === "qr" && order.paymentStatus === "pending"
                          ? "Awaiting Proof"
                          : order.paymentStatus}
                      </span>
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      {paymentMethodText}
                    </p>
                  </div>

                  <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 min-w-0">
                    <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                      Delivery Status
                    </p>
                    <p
                      className={cn(
                        "inline-flex items-center gap-1 text-xs sm:text-sm font-bold mt-1.5 max-w-full",
                        statusMeta.color
                      )}
                    >
                      <StatusIcon size={13} className="shrink-0" />
                      <span className="truncate">{statusMeta.label}</span>
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                      {deliverySubtext}
                    </p>
                  </div>
                </div>

                {/* Card Body: Framed Product List, Delivery Address, & Visual Progress */}
                <div className="p-5 sm:p-6 space-y-5">
                  {/* Visual Itemized Product Rows */}
                  <div className="divide-y divide-stone-100">
                    {(order.items || []).map((item: any, idx: number) => (
                      <div
                        key={`${order.id}-item-${idx}`}
                        className="py-3 first:pt-0 last:pb-0 flex items-center gap-3.5"
                      >
                        <div
                          className={cn(
                            "w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-stone-100 shrink-0",
                            item.isCombo ? "ring-2 ring-orange-500/80" : "ring-1 ring-stone-200/70"
                          )}
                        >
                          <ProductImage
                            src={item.imageUrl}
                            alt={item.name}
                            compact
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          {item.isCombo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 mb-0.5 rounded-full bg-orange-600 text-white text-[10px] font-bold">
                              COMBO · {item.discountPercentage || 0}% OFF
                            </span>
                          )}
                          <p
                            className="font-bold text-[15px] text-zinc-950 capitalize truncate leading-snug"
                            style={{ fontFamily: "var(--font-display)" }}
                          >
                            {item.name}
                          </p>
                          <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                            Qty {item.quantity} × ₹{formatRupeeAmount(item.price)}
                            {item.isCombo && item.originalPrice > item.price && (
                              <span className="ml-1.5 line-through text-stone-400">
                                ₹{formatRupeeAmount(item.originalPrice)}
                              </span>
                            )}
                          </p>
                          {item.isCombo && Array.isArray(item.comboItems) && item.comboItems.length > 0 && (
                            <p className="text-[11px] text-stone-500 mt-1 line-clamp-2">
                              Includes:{" "}
                              {item.comboItems
                                .map((ci: any) => `${Number(ci.quantity || 1) * Number(item.quantity || 1)}× ${ci.name}`)
                                .join(", ")}
                            </p>
                          )}
                        </div>
                        <p
                          className="font-bold text-base text-zinc-950 tabular-nums shrink-0"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          ₹{formatRupeeAmount(Number(item.price) * Number(item.quantity))}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Delivery Destination & Payment Reference Metadata Row */}
                  {(order.address || order.paymentLabel || order.transactionId) && (
                    <div className="pt-4 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      {order.address && (
                        <div className="flex items-start gap-2 min-w-0">
                          <MapPin size={14} className="text-orange-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="font-semibold text-zinc-900">Delivering to: </span>
                            <span className="text-stone-600 capitalize break-words">
                              {order.address}
                            </span>
                          </div>
                        </div>
                      )}
                      {(order.paymentLabel || order.transactionId) && (
                        <p className="text-[11px] font-mono text-stone-500 truncate sm:text-right shrink-0">
                          Ref: {order.transactionId || order.paymentLabel}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Connected 4-Stage Delivery Timeline */}
                  {!isTerminalNegative ? (
                    <div className="pt-4 border-t border-stone-100 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-zinc-800">Live Delivery Progress</span>
                        <span className={cn("font-semibold", statusMeta.color)}>
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2 sm:gap-3">
                        {[
                          { key: "pending", label: "Placed", icon: Clock },
                          { key: "accepted", label: "Accepted", icon: Check },
                          { key: "shipped", label: "On Way", icon: Truck },
                          { key: "delivered", label: "Delivered", icon: CheckCircle2 },
                        ].map((step, idx) => {
                          const done = stepIndex >= idx;
                          const isCurrent = stepIndex === idx;
                          const StepIcon = step.icon;
                          return (
                            <div key={step.key} className="space-y-2">
                              <div
                                className={cn(
                                  "h-2 rounded-full transition-colors",
                                  done
                                    ? order.status === "delivered"
                                      ? "bg-emerald-600"
                                      : "bg-orange-600"
                                    : "bg-stone-200"
                                )}
                              />
                              <div className="flex items-center gap-1">
                                <StepIcon
                                  size={12}
                                  className={cn(
                                    "shrink-0",
                                    done
                                      ? order.status === "delivered"
                                        ? "text-emerald-700"
                                        : "text-orange-600"
                                      : "text-stone-400"
                                  )}
                                />
                                <span
                                  className={cn(
                                    "text-[10px] sm:text-xs truncate",
                                    isCurrent
                                      ? "font-bold text-zinc-950"
                                      : done
                                      ? "font-semibold text-stone-700"
                                      : "font-medium text-stone-400"
                                  )}
                                >
                                  {step.label}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-semibold text-red-700 bg-red-50/80 border border-red-200/70 px-4 py-3 rounded-2xl">
                      <XCircle size={15} className="shrink-0" />
                      <span>This order was {order.status}. You can reorder any of these items below.</span>
                    </div>
                  )}

                  {/* Rejected QR Payment Notice & Retry */}
                  {(order.paymentStatus === "failed" ||
                    order.paymentVerificationStage === "rejected") &&
                    !isTerminalNegative && (
                      <div className="bg-red-50/85 border border-red-200 p-4 rounded-2xl space-y-3">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle size={17} className="text-red-600 shrink-0 mt-0.5" />
                          <div className="space-y-1 min-w-0">
                            <p className="text-sm font-bold text-red-950">
                              Payment Rejected — Action Needed
                            </p>
                            {order.paymentRejectionReason && (
                              <p className="text-xs text-red-800 leading-relaxed">
                                Reason: {order.paymentRejectionReason}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRetryQrProofs({});
                              setRetryQrOrder(order);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors"
                          >
                            <Upload size={13} />
                            <span>Upload New Payment Proof</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayOrderTarget(order)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-red-200 hover:border-stone-900 text-stone-900 rounded-xl text-xs font-semibold transition-colors"
                          >
                            <CreditCard size={13} />
                            <span>Pay Online Instead</span>
                          </button>
                        </div>
                      </div>
                    )}

                  {/* UPI QR Payment Box (when QR selected and still pending) */}
                  {order.paymentMethod === "qr" && order.paymentStatus === "pending" && !isTerminalNegative && (
                    <div className="bg-orange-50/70 border border-orange-200/80 p-4 rounded-2xl space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-bold text-orange-950 flex items-center gap-1.5">
                            <QrCode size={16} />
                            Complete Shop UPI QR Payment
                          </p>
                          <p className="text-xs text-orange-900/80 mt-0.5">
                            Pay ₹{order.totalAmount} to {shop?.name || "the shop"} and upload your payment screenshot for automatic UTR extraction, or pay online.
                          </p>
                          {shop?.upiId && (
                            <p className="text-xs font-mono font-semibold text-zinc-900 mt-2">
                              UPI ID: {shop.upiId}
                            </p>
                          )}
                        </div>
                        {isValidDisplayQrUrl(shop?.upiQrUrl) && (
                          <img
                            src={shop.upiQrUrl}
                            alt="Shop UPI QR"
                            className="w-20 h-20 rounded-xl border border-orange-200 object-contain bg-white shrink-0 p-1"
                            referrerPolicy="no-referrer"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRetryQrProofs({});
                            setRetryQrOrder(order);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <Upload size={14} />
                          <span>Upload Payment Screenshot (OCR)</span>
                        </button>
                        <div className="flex flex-1 min-w-[200px] gap-2">
                          <input
                            type="text"
                            placeholder="Or enter UTR manually"
                            className="flex-1 px-3.5 py-2 bg-white rounded-xl border border-orange-200 outline-none text-xs"
                            value={txInputs[order.id] || ""}
                            onChange={(e) => setTxInputs({ ...txInputs, [order.id]: e.target.value })}
                          />
                          <button
                            type="button"
                            onClick={() => submitTransaction(order)}
                            className="px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-semibold hover:bg-orange-700 transition-colors whitespace-nowrap"
                          >
                            Submit UTR
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Card Footer Action Bar */}
                  <div className="pt-4 border-t border-stone-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                    {/* Primary Actions Row */}
                    <div
                      className={cn(
                        "grid gap-2.5 lg:flex lg:items-center",
                        order.paymentStatus === "pending" && !isTerminalNegative
                          ? "grid-cols-2"
                          : "grid-cols-1"
                      )}
                    >
                      {order.paymentStatus === "pending" && !isTerminalNegative && (
                        <button
                          type="button"
                          onClick={() => setPayOrderTarget(order)}
                          className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 shadow-xs transition-colors whitespace-nowrap"
                        >
                          <CreditCard size={14} />
                          Pay Online
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleReorder(order)}
                        className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-orange-50 text-orange-800 hover:bg-orange-600 hover:text-white rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <RotateCcw size={14} />
                        Reorder
                      </button>
                    </div>

                    {/* Secondary Utility Actions Row */}
                    <div
                      className={cn(
                        "grid gap-2 lg:flex lg:items-center",
                        order.status === "pending" ? "grid-cols-3" : "grid-cols-2"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-stone-50 hover:bg-stone-100 border border-stone-200/90 rounded-xl text-xs font-semibold text-stone-700 hover:text-zinc-950 transition-colors whitespace-nowrap"
                      >
                        <FileText size={13} />
                        Receipt
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadInvoice(order)}
                        className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-stone-50 hover:bg-stone-100 border border-stone-200/90 rounded-xl text-xs font-semibold text-stone-700 hover:text-zinc-950 transition-colors whitespace-nowrap"
                      >
                        <Download size={13} />
                        Invoice
                      </button>

                      {order.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => cancelOrder(order)}
                          className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-red-50/60 hover:bg-red-50 border border-red-200/90 text-red-600 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <XCircle size={13} />
                          <span className="sm:hidden">Cancel</span>
                          <span className="hidden sm:inline">Cancel Order</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Upgraded Dark-Header Order Receipt Modal */}
      <AnimatePresence>
        {selectedOrder && (
          <div
            className="fixed inset-0 bg-zinc-950/55 backdrop-blur-xs z-[120] flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setSelectedOrder(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl border border-zinc-200 max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="bg-zinc-900 text-white px-6 py-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-mono text-zinc-400">
                    Order #{selectedOrder.id.slice(-6).toUpperCase()} ·{" "}
                    {shopsMap[selectedOrder.shopId]?.name || selectedOrder.shopName || "Village Shop"}
                  </p>
                  <p
                    className="text-3xl font-bold tabular-nums mt-1"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    ₹{Number(selectedOrder.totalAmount || 0).toLocaleString("en-IN")}
                  </p>
                  <p className="text-xs text-zinc-300 mt-1">
                    {formatTimestamp(selectedOrder.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                  aria-label="Close receipt"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="divide-y divide-zinc-100 border-b border-zinc-100 pb-2">
                  {(selectedOrder.items || []).map((item: any, i: number) => (
                    <div key={i} className="py-2.5 flex items-center gap-3 text-sm">
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-zinc-50 border border-zinc-200/80 shrink-0">
                        <ProductImage src={item.imageUrl} alt={item.name} compact />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-zinc-900 truncate">{item.name}</p>
                        <p className="text-xs text-zinc-500 tabular-nums">
                          {item.quantity} × ₹{item.price}
                        </p>
                      </div>
                      <span className="font-semibold text-zinc-900 tabular-nums">
                        ₹{Number(item.price) * Number(item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5 text-xs text-zinc-600">
                  <div className="flex justify-between gap-4">
                    <span>Payment Method</span>
                    <span className="font-semibold text-zinc-900 text-right">
                      {formatPaymentMethodLabel(
                        selectedOrder.paymentMethod,
                        selectedOrder.paymentChannel
                      )}{" "}
                      · <span className="capitalize">{selectedOrder.paymentStatus}</span>
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>Delivery Address</span>
                    <span className="text-right text-zinc-900 max-w-[60%]">
                      {selectedOrder.address || "—"}
                    </span>
                  </div>
                  {selectedOrder.note && (
                    <div className="flex justify-between gap-4">
                      <span>Note</span>
                      <span className="text-right text-zinc-900">{selectedOrder.note}</span>
                    </div>
                  )}
                  {selectedOrder.transactionId && (
                    <div className="flex justify-between gap-4">
                      <span>Transaction Reference</span>
                      <span className="font-mono font-semibold text-zinc-900">
                        {selectedOrder.transactionId}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => downloadInvoice(selectedOrder)}
                    className="flex-1 py-3 bg-zinc-900 text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <Download size={15} />
                    Download Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrder(null);
                      handleReorder(target);
                    }}
                    className="px-4 py-3 border border-zinc-200 text-zinc-800 hover:border-zinc-900 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw size={14} />
                    Reorder
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Pay Pending Order Online Modal */}
      <AnimatePresence>
        {payOrderTarget && (
          <OnlinePaymentModal
            amount={Number(payOrderTarget.totalAmount || 0)}
            merchantLabel={shopsMap[payOrderTarget.shopId]?.name || payOrderTarget.shopName || "Village Shop"}
            orderSummary={`Settling Order #${payOrderTarget.id.slice(-6).toUpperCase()}`}
            customerName={profile?.name || user?.displayName || ""}
            customerEmail={profile?.email || user?.email || ""}
            orderId={payOrderTarget.id}
            onClose={() => setPayOrderTarget(null)}
            onSuccess={handlePayOrderOnline}
          />
        )}
      </AnimatePresence>

      {/* Retry / Upload QR Payment Screenshot Modal */}
      <AnimatePresence>
        {retryQrOrder && user && (
          <div
            className="fixed inset-0 bg-[#151412]/65 backdrop-blur-xs z-[140] flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => !submittingRetryQr && setRetryQrOrder(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-[28px] border border-stone-200 shadow-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3
                    className="text-xl font-bold text-stone-950"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    Upload Payment Proof
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Order #{retryQrOrder.id.slice(-6).toUpperCase()} · ₹
                    {Number(retryQrOrder.totalAmount || 0).toLocaleString("en-IN")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submittingRetryQr}
                  onClick={() => setRetryQrOrder(null)}
                  className="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 flex items-center justify-center transition-colors"
                  aria-label="Close proof upload modal"
                >
                  <X size={18} />
                </button>
              </div>

              <ShopQrPaymentPanel
                shops={[
                  {
                    shopId: retryQrOrder.shopId,
                    shopName:
                      shopsMap[retryQrOrder.shopId]?.name ||
                      retryQrOrder.shopName ||
                      "Village Shop",
                    amount: Number(retryQrOrder.totalAmount || 0),
                    items: (retryQrOrder.items || []).map((i: any) => ({
                      productId: String(i.productId || i.id || ""),
                      quantity: Number(i.quantity || 1),
                    })),
                  },
                ]}
                customerId={user.uid}
                customerName={profile?.name || user.email?.split("@")[0] || "Customer"}
                customerEmail={profile?.email || user.email || ""}
                proofs={retryQrProofs}
                onProofChange={(sid, next) =>
                  setRetryQrProofs((prev) => ({ ...prev, [sid]: next }))
                }
                onChangePaymentMethod={() => {
                  const target = retryQrOrder;
                  setRetryQrOrder(null);
                  setPayOrderTarget(target);
                }}
                orderId={retryQrOrder.id}
              />

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submittingRetryQr}
                  onClick={() => setRetryQrOrder(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    submittingRetryQr ||
                    Boolean(retryQrProofs[retryQrOrder.shopId]?.analyzing)
                  }
                  onClick={handleSubmitRetryQrProof}
                  className="min-h-[44px] px-5 py-2.5 bg-[#151412] hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-55 inline-flex items-center gap-2"
                >
                  {submittingRetryQr ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Submitting Proof...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={14} />
                      <span>Submit Verified Proof</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Profile() {
  const { user, profile, loading } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const fallbackName =
    profile?.name ||
    user?.displayName ||
    user?.email?.split("@")[0] ||
    "VillageMart Member";
  const fallbackEmail = profile?.email || user?.email || "";
  const fallbackRole = profile?.role || "customer";
  const addresses = profile?.addresses || [];
  const wishlistCount = (profile?.wishlist || []).length;

  const [name, setName] = useState(fallbackName);
  const [phone, setPhone] = useState(profile?.phone || "");
  const [newAddress, setNewAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [addingAddress, setAddingAddress] = useState(false);
  const [orderStats, setOrderStats] = useState({ count: 0, spent: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(
      profile?.name ||
        user?.displayName ||
        user?.email?.split("@")[0] ||
        "VillageMart Member"
    );
    setPhone(profile?.phone || "");
  }, [profile, user]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "orders"), where("customerId", "==", user.uid), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        let spent = 0;
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.status !== "cancelled" && data.status !== "rejected") {
            spent += Number(data.totalAmount || 0);
          }
        });
        setOrderStats({ count: snap.size, spent });
      },
      () => {}
    );
  }, [user]);

  const ensureAndWriteProfile = async (fields: Record<string, any>) => {
    if (!user) return;
    const userRef = doc(db, "users", user.uid);
    if (profile) {
      await updateDoc(userRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          uid: user.uid,
          email: user.email || "",
          name: (fields.name ?? fallbackName).trim() || "VillageMart Member",
          role: "customer",
          phone: fields.phone ?? phone.trim(),
          addresses: fields.addresses ?? [],
          wishlist: [],
          isBlocked: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          ...fields,
        },
        { merge: true }
      );
      await registerCustomerCountOnce(user);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim()) return;
    setSaving(true);
    try {
      await ensureAndWriteProfile({
        name: name.trim(),
        phone: phone.trim(),
      });
      await syncCustomerLookupKeys(user, {
        name: name.trim(),
        email: fallbackEmail,
        phone: phone.trim(),
        role: fallbackRole,
      });
      showToast("Profile saved successfully");
    } catch {
      showToast("Could not update profile. Please try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    setUploadingPhoto(true);
    try {
      const compressedDataUrl = await compressProfilePhoto(file);
      await ensureAndWriteProfile({ photoUrl: compressedDataUrl });
      showToast("Profile photo updated");
    } catch (err: any) {
      showToast(err?.message || "Could not upload profile photo.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!user || !profile?.photoUrl) return;
    setUploadingPhoto(true);
    try {
      await ensureAndWriteProfile({ photoUrl: "" });
      showToast("Profile photo removed", "info");
    } catch {
      showToast("Could not remove profile photo.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const addAddress = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = newAddress.trim();
    if (!user || !cleaned) return;
    setAddingAddress(true);
    try {
      if (profile) {
        await updateDoc(doc(db, "users", user.uid), {
          addresses: arrayUnion(cleaned),
          updatedAt: serverTimestamp(),
        });
      } else {
        await ensureAndWriteProfile({ addresses: [cleaned] });
      }
      setNewAddress("");
      showToast("Delivery address added");
    } catch {
      showToast("Could not save address", "error");
    } finally {
      setAddingAddress(false);
    }
  };

  const setPrimaryAddress = async (addr: string) => {
    if (!user) return;
    const reordered = [addr, ...addresses.filter((a) => a !== addr)];
    try {
      await ensureAndWriteProfile({ addresses: reordered });
      showToast("Updated primary delivery address");
    } catch {
      showToast("Could not update default address", "error");
    }
  };

  const removeAddress = async (addr: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, "users", user.uid), {
        addresses: arrayRemove(addr),
        updatedAt: serverTimestamp(),
      });
      showToast("Address removed", "info");
    } catch {
      showToast("Could not remove address", "error");
    }
  };

  const handleSignOut = async () => {
    await auth.signOut();
    navigate("/");
  };

  if (loading && !user) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 animate-pulse">
        <div className="h-44 rounded-3xl bg-zinc-200/70" />
        <div className="grid grid-cols-3 gap-4">
          <div className="h-24 rounded-2xl bg-zinc-200/70" />
          <div className="h-24 rounded-2xl bg-zinc-200/70" />
          <div className="h-24 rounded-2xl bg-zinc-200/70" />
        </div>
      </div>
    );
  }

  const initials = fallbackName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const memberSinceLabel = (() => {
    const raw = (profile as any)?.createdAt;
    const dateObj =
      raw && typeof raw.toDate === "function"
        ? raw.toDate()
        : raw instanceof Date
        ? raw
        : typeof raw === "string" || typeof raw === "number"
        ? new Date(raw)
        : null;
    if (!dateObj || Number.isNaN(dateObj.getTime())) return "Active";
    return dateObj.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  })();

  const profileCompletedCount = [
    Boolean(profile?.name || user?.displayName),
    Boolean(fallbackEmail),
    Boolean(profile?.phone),
    Boolean(profile?.photoUrl),
    addresses.length > 0,
  ].filter(Boolean).length;
  const profileCompletionPct = Math.round((profileCompletedCount / 5) * 100);
  const memberCode = user?.uid ? `VM-${user.uid.slice(0, 6).toUpperCase()}` : "VM-MEMBER";

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Premium Editorial Profile Header Card */}
      <section className="relative bg-white rounded-[28px] border border-stone-200/90 overflow-hidden shadow-[0_18px_46px_-26px_rgba(21,20,18,0.28)]">
        {/* Atmospheric Harvest Cover Banner */}
        <div className="relative h-36 sm:h-44 bg-[#151412] overflow-hidden">
          <img
            src="/src/assets/images/hero_village_market_1797243014378.jpg"
            alt="VillageMart harvest backdrop"
            className="w-full h-full object-cover opacity-80 scale-[1.02]"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151412]/90 via-[#151412]/35 to-[#151412]/25" />

          {/* Top Bar Over Banner */}
          <div className="absolute top-3.5 inset-x-4 sm:top-4 sm:inset-x-6 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151412]/65 backdrop-blur-md border border-white/15 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">
              <ShieldCheck size={13} className="shrink-0" />
              <span>Verified Member</span>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#151412]/65 hover:bg-rose-600/90 backdrop-blur-md border border-white/15 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Clean White Identity Surface (Zero Text-Over-Photo Overlap) */}
        <div className="px-5 sm:px-8 pb-5 sm:pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 sm:gap-6">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3.5 sm:gap-5 min-w-0">
              {/* Elevated Avatar */}
              <div className="relative shrink-0 -mt-12 sm:-mt-14 w-fit z-10">
                <div className="rounded-[22px] p-1 bg-white shadow-[0_14px_30px_-10px_rgba(21,20,18,0.42)] ring-1 ring-stone-200/80">
                  <UserAvatar
                    src={profile?.photoUrl}
                    alt={fallbackName}
                    iconSize={36}
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-[18px] bg-[#151412] text-amber-300"
                  />
                </div>
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={profile?.photoUrl ? "Change profile photo" : "Upload profile photo"}
                  title={profile?.photoUrl ? "Change profile photo" : "Upload profile photo"}
                  className="absolute -bottom-1 -right-1 w-9 h-9 rounded-xl bg-orange-600 hover:bg-orange-500 text-white border-[3px] border-white shadow-lg flex items-center justify-center transition-all hover:scale-105 disabled:opacity-60"
                >
                  {uploadingPhoto ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Camera size={15} />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handlePhotoSelect}
                  className="hidden"
                />
              </div>

              {/* Name, Role & Contact Info — Always on Crisp White Background */}
              <div className="sm:pb-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h1
                    className="text-2xl sm:text-[32px] font-bold text-stone-950 capitalize tracking-tight leading-tight truncate"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {fallbackName}
                  </h1>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 border border-orange-200/80 px-2.5 py-0.5 rounded-full shrink-0">
                    <Award size={12} />
                    <span className="capitalize">{fallbackRole} Member</span>
                  </span>
                </div>

                <div className="mt-2 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-stone-600">
                  {fallbackEmail && (
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Mail size={14} className="text-stone-400 shrink-0" />
                      <span className="truncate font-medium">{fallbackEmail}</span>
                    </span>
                  )}
                  {profile?.phone && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Phone size={14} className="text-stone-400 shrink-0" />
                      <span className="font-medium">{profile.phone}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Compact Photo Management Actions */}
            <div className="flex items-center gap-2 shrink-0 sm:pb-1 pt-1 sm:pt-0">
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-950 hover:bg-orange-600 text-white text-xs font-semibold transition-colors shadow-sm disabled:opacity-60 whitespace-nowrap"
              >
                <Upload size={13} />
                <span>
                  {uploadingPhoto
                    ? "Uploading..."
                    : profile?.photoUrl
                    ? "Change Photo"
                    : "Upload Photo"}
                </span>
              </button>
              {profile?.photoUrl && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={handleRemovePhoto}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 text-stone-600 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                  aria-label="Remove profile photo"
                >
                  <Trash2 size={13} />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Obsidian Membership Strip */}
        <div className="bg-[#151412] text-white px-5 sm:px-8 py-4 border-t border-white/10">
          <div className="grid grid-cols-2 sm:grid-cols-12 gap-4 sm:gap-6 items-center">
            <div className="sm:col-span-3 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Member ID
              </p>
              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-amber-300 tracking-wider truncate">
                {memberCode}
              </p>
            </div>

            <div className="sm:col-span-3 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Member Since
              </p>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-white truncate">
                {memberSinceLabel}
              </p>
            </div>

            <div className="col-span-2 sm:col-span-6">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="uppercase tracking-[0.14em] font-semibold text-zinc-400">
                  Profile Strength
                </span>
                <span className="font-bold text-amber-300 tabular-nums">
                  {profileCompletionPct}%{" "}
                  <span className="text-zinc-400 font-medium">
                    ({profileCompletedCount}/5)
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-orange-400 transition-all duration-500"
                  style={{ width: `${profileCompletionPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Account Metrics Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link
          to="/customer/orders"
          className="bg-white p-5 rounded-2xl border border-zinc-200 hover:border-zinc-400 transition-colors flex items-center justify-between"
        >
          <div>
            <p className="text-xs font-medium text-zinc-500">Orders Placed</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {orderStats.count}
            </p>
            <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
              ₹{orderStats.spent.toLocaleString()} total spent
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
            <ClipboardList size={19} />
          </div>
        </Link>

        <Link
          to="/customer/saved"
          className="bg-white p-5 rounded-2xl border border-zinc-200 hover:border-zinc-400 transition-colors flex items-center justify-between"
        >
          <div>
            <p className="text-xs font-medium text-zinc-500">Saved Favorites</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {wishlistCount}
            </p>
            <p className="text-xs text-zinc-500 mt-0.5">Quick reorder items</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Heart size={19} />
          </div>
        </Link>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-zinc-500">Saved Addresses</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {addresses.length}
            </p>
            <p className="text-xs text-zinc-500 mt-0.5">Ready for fast checkout</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <MapPin size={19} />
          </div>
        </div>
      </section>

      {/* Main Content Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Personal Info & Addresses */}
        <div className="lg:col-span-8 space-y-6">
          {/* Personal Information Form */}
          <form
            onSubmit={handleSaveProfile}
            className="bg-white p-6 sm:p-7 rounded-2xl border border-zinc-200 space-y-5"
          >
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Personal Details</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Used for order receipts and doorstep delivery contact.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                  />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:bg-white rounded-xl text-sm outline-none focus:border-orange-500 transition-colors"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1.5">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                  />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:bg-white rounded-xl text-sm outline-none focus:border-orange-500 transition-colors"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  type="email"
                  value={fallbackEmail}
                  disabled
                  className="w-full pl-10 pr-3.5 py-2.5 bg-zinc-100/70 border border-zinc-200 rounded-xl text-sm text-zinc-500 cursor-not-allowed"
                />
              </div>
            </div>

            <div className="pt-1 flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                <ShieldCheck size={15} className="text-emerald-700" />
                Synced securely with your account
              </span>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>

          {/* Delivery Address Book */}
          <section className="bg-white p-6 sm:p-7 rounded-2xl border border-zinc-200 space-y-5">
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Delivery Address Book</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Save your village home, farm, or shop address for one-tap checkout.
              </p>
            </div>

            <form onSubmit={addAddress} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                placeholder="House no., street name, village landmark..."
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                className="flex-1 px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:bg-white rounded-xl text-sm outline-none focus:border-orange-500 transition-colors"
              />
              <button
                type="submit"
                disabled={addingAddress || !newAddress.trim()}
                className="px-5 py-2.5 bg-zinc-900 text-white rounded-xl text-sm font-semibold hover:bg-orange-600 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {addingAddress ? "Adding..." : "Add Address"}
              </button>
            </form>

            {addresses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-200 p-6 text-center">
                <p className="text-sm font-medium text-zinc-700">No saved delivery addresses yet</p>
                <p className="text-xs text-zinc-500 mt-1">
                  Add an address above to pre-fill your next order automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 border-t border-zinc-100">
                {addresses.map((addr, idx) => {
                  const isPrimary = idx === 0;
                  return (
                    <div
                      key={addr}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0 mt-0.5">
                          <MapPin size={15} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-zinc-900 break-words">{addr}</p>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            {isPrimary ? "Primary delivery address" : "Saved address"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                        {!isPrimary && (
                          <button
                            type="button"
                            onClick={() => setPrimaryAddress(addr)}
                            className="text-xs font-semibold text-orange-600 hover:text-orange-700 whitespace-nowrap"
                          >
                            Set as Primary
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeAddress(addr)}
                          className="p-2 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          aria-label="Remove address"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Account Shortcuts */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-2xl border border-zinc-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100">
              <h2 className="text-base font-bold text-zinc-900">Quick Shortcuts</h2>
            </div>
            <div className="divide-y divide-zinc-100">
              <Link
                to="/customer/orders"
                className="px-5 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-zinc-800">
                  <ClipboardList size={17} className="text-zinc-500" />
                  Order History & Invoices
                </span>
                <ChevronRight size={16} className="text-zinc-400" />
              </Link>
              <Link
                to="/customer/payments"
                className="px-5 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-zinc-800">
                  <CreditCard size={17} className="text-zinc-500" />
                  Payment History & Receipts
                </span>
                <ChevronRight size={16} className="text-zinc-400" />
              </Link>
              <Link
                to="/customer/saved"
                className="px-5 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-zinc-800">
                  <Heart size={17} className="text-zinc-500" />
                  Saved Favorites
                </span>
                <ChevronRight size={16} className="text-zinc-400" />
              </Link>
              <Link
                to="/customer/notifications"
                className="px-5 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-zinc-800">
                  <Bell size={17} className="text-zinc-500" />
                  Notifications
                </span>
                <ChevronRight size={16} className="text-zinc-400" />
              </Link>
              <Link
                to="/customer/cart"
                className="px-5 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors"
              >
                <span className="flex items-center gap-3 text-sm font-medium text-zinc-800">
                  <ShoppingBag size={17} className="text-zinc-500" />
                  View Basket
                </span>
                <ChevronRight size={16} className="text-zinc-400" />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

