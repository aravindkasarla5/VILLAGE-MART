import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, limit } from "firebase/firestore";
import { Layers, Search, Store, SlidersHorizontal, ArrowLeft, Tag } from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import ComboCard from "./ComboCard";
import ComboDetailsModal from "./ComboDetailsModal";
import {
  ComboOfferDoc,
  EvaluatedCombo,
  buildComboCartEntry,
  evaluateComboLive,
} from "../../lib/comboService";
import { checkShopAvailabilityApi } from "../../lib/shopAvailabilityService";

function readCart(): any[] {
  try {
    return JSON.parse(localStorage.getItem("cart") || "[]");
  } catch {
    return [];
  }
}

function writeCart(next: any[]) {
  localStorage.setItem("cart", JSON.stringify(next));
  window.dispatchEvent(new Event("cart-updated"));
  window.dispatchEvent(new Event("storage"));
}

export default function ComboOffersPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [combos, setCombos] = useState<ComboOfferDoc[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [cart, setCart] = useState<any[]>(readCart());
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [selectedShopId, setSelectedShopId] = useState("all");
  const [sortBy, setSortBy] = useState<"savings" | "discount" | "price-asc" | "newest">("savings");
  const [activeDetails, setActiveDetails] = useState<EvaluatedCombo | null>(null);

  useEffect(() => {
    const syncCart = () => setCart(readCart());
    window.addEventListener("cart-updated", syncCart);
    window.addEventListener("storage", syncCart);
    return () => {
      window.removeEventListener("cart-updated", syncCart);
      window.removeEventListener("storage", syncCart);
    };
  }, []);

  useEffect(() => {
    setLoading(true);
    const unsubCombos = onSnapshot(
      query(collection(db, "combos"), limit(150)),
      (snap) => {
        setCombos(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ComboOfferDoc)));
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubProducts = onSnapshot(
      query(collection(db, "products"), limit(400)),
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const unsubShops = onSnapshot(
      query(collection(db, "shops"), limit(120)),
      (snap) => setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => {
      unsubCombos();
      unsubProducts();
      unsubShops();
    };
  }, []);

  const productMap = useMemo(() => {
    const m: Record<string, any> = {};
    products.forEach((p) => {
      m[p.id] = p;
    });
    return m;
  }, [products]);

  const shopMap = useMemo(() => {
    const m: Record<string, any> = {};
    shops.forEach((s) => {
      m[s.id] = s;
    });
    return m;
  }, [shops]);

  // Keep active combos visible even when their shop is CLOSED so customers clearly see CLOSED badges & prices
  const activeEvaluatedCombos = useMemo(() => {
    return combos
      .map((c) => {
        const shopDoc = shopMap[c.shopId];
        const enriched = {
          ...c,
          shopName: shopDoc?.name || c.shopName || "Village Shop",
        };
        return evaluateComboLive(enriched, productMap, Date.now(), shopDoc);
      })
      .filter((ev) => ev.effectiveStatus === "active");
  }, [combos, shopMap, productMap]);

  const participatingShops = useMemo(() => {
    const map = new Map<string, { name: string; isClosed: boolean }>();
    activeEvaluatedCombos.forEach((ev) => {
      map.set(ev.combo.shopId, {
        name: ev.combo.shopName || "Village Shop",
        isClosed: ev.shopClosed,
      });
    });
    return Array.from(map.entries()).map(([id, info]) => ({
      id,
      name: `${info.name} – ${info.isClosed ? "CLOSED" : "OPEN"}`,
    }));
  }, [activeEvaluatedCombos]);

  const filteredCombos = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeEvaluatedCombos.filter((ev) => {
      if (selectedShopId !== "all" && ev.combo.shopId !== selectedShopId) return false;
      if (!q) return true;
      return (
        ev.combo.title.toLowerCase().includes(q) ||
        String(ev.combo.shopName || "").toLowerCase().includes(q) ||
        ev.resolvedItems.some((it) => it.liveName.toLowerCase().includes(q))
      );
    });

    if (sortBy === "savings") {
      list.sort((a, b) => b.pricing.savings - a.pricing.savings);
    } else if (sortBy === "discount") {
      list.sort((a, b) => b.pricing.discountPercentage - a.pricing.discountPercentage);
    } else if (sortBy === "price-asc") {
      list.sort((a, b) => a.pricing.finalPrice - b.pricing.finalPrice);
    } else {
      list.sort((a, b) => (b.combo.createdAt?.seconds || 0) - (a.combo.createdAt?.seconds || 0));
    }
    return list;
  }, [activeEvaluatedCombos, selectedShopId, search, sortBy]);

  const handleAddComboToCart = async (ev: EvaluatedCombo, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!user) {
      showToast("Please sign in to add combo offers to your basket.", "info");
      navigate("/login");
      return;
    }
    if (ev.shopClosed) {
      showToast(`${ev.combo.shopName || "This shop"} is currently CLOSED and not accepting new orders.`, "error");
      return;
    }
    if (!ev.purchasable || ev.maxPurchasableSets <= 0) {
      showToast(ev.unavailableReason || "This combo is currently unavailable.", "error");
      return;
    }
    try {
      const serverShops = await checkShopAvailabilityApi(user, [ev.combo.shopId]);
      const liveShop = serverShops[ev.combo.shopId];
      if (liveShop && liveShop.isOpen === false) {
        showToast(`${liveShop.shopName || "This shop"} is currently CLOSED and not accepting new orders.`, "error");
        return;
      }
    } catch {
      // Fallback to live Firestore snapshot status already verified above
    }
    const current = readCart();
    const cartKey = `combo_${ev.combo.id}`;
    const idx = current.findIndex((i) => i.id === cartKey);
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
    writeCart(current);
    setCart([...current]);
    showToast(`Added "${ev.combo.title}" combo to your basket!`);
  };

  const handleUpdateComboQty = (comboId: string, delta: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const ev = activeEvaluatedCombos.find((c) => c.combo.id === comboId);
    const current = readCart();
    const cartKey = `combo_${comboId}`;
    const idx = current.findIndex((i) => i.id === cartKey);
    if (idx === -1) return;
    const nextQty = Number(current[idx].quantity || 1) + delta;
    if (nextQty <= 0) {
      const removedName = current[idx].name;
      current.splice(idx, 1);
      showToast(`Removed "${removedName}" from basket.`, "info");
    } else if (ev && nextQty > ev.maxPurchasableSets) {
      showToast(`Only ${ev.maxPurchasableSets} combo set(s) left in stock.`, "info");
      return;
    } else if (ev) {
      current[idx] = buildComboCartEntry(ev, nextQty);
    } else {
      current[idx] = { ...current[idx], quantity: nextQty };
    }
    writeCart(current);
    setCart([...current]);
  };

  // Sync live activeDetails when products or combos update
  const liveActiveDetails = useMemo(() => {
    if (!activeDetails) return null;
    return (
      activeEvaluatedCombos.find((e) => e.combo.id === activeDetails.combo.id) || activeDetails
    );
  }, [activeDetails, activeEvaluatedCombos]);

  return (
    <div className="space-y-7">
      {/* Compact Editorial Header consistent with VillageMart dark banners */}
      <section className="rounded-3xl bg-[#151412] text-white border border-zinc-800/90 p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5 shadow-sm">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
            <Tag size={14} />
            <span>Dynamic Shop Bundles · Instant Savings</span>
          </div>
          <h1
            className="text-2xl sm:text-4xl font-bold tracking-tight text-white"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Village Combo Offers
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 max-w-xl leading-relaxed">
            Handpicked multi-item bundles created directly by local village shop owners—always priced from live store prices with instant percentage savings.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/customer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-colors whitespace-nowrap"
          >
            <ArrowLeft size={14} />
            <span>Back to Market</span>
          </Link>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search combos, included items, or shops..."
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-zinc-200 rounded-2xl text-sm focus:outline-none focus:border-zinc-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {participatingShops.length > 0 && (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-zinc-200 rounded-xl">
              <Store size={14} className="text-orange-600 shrink-0" />
              <select
                value={selectedShopId}
                onChange={(e) => setSelectedShopId(e.target.value)}
                aria-label="Filter combos by shop"
                className="text-xs font-semibold text-zinc-700 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">All Shops ({participatingShops.length})</option>
                {participatingShops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-zinc-200 rounded-xl">
            <SlidersHorizontal size={14} className="text-zinc-500 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              aria-label="Sort combo offers"
              className="text-xs font-semibold text-zinc-700 bg-transparent outline-none cursor-pointer"
            >
              <option value="savings">Highest Savings</option>
              <option value="discount">Highest Discount %</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="newest">Newest Combos</option>
            </select>
          </div>
        </div>
      </div>

      {/* Combo Cards Grid (reuses VillageMart's exact 1/2/4 responsive grid) */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="bg-white rounded-[26px] border-2 border-orange-200 p-3 space-y-3 animate-pulse"
            >
              <div className="aspect-[4/3] bg-stone-100 rounded-[16px]" />
              <div className="px-2 space-y-2 pb-2">
                <div className="h-3 bg-stone-100 rounded w-1/2" />
                <div className="h-5 bg-stone-100 rounded w-3/4" />
                <div className="h-14 bg-stone-100 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredCombos.length === 0 ? (
        <div className="bg-white rounded-[26px] border border-stone-200/85 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto">
            <Layers size={22} />
          </div>
          <h3 className="text-lg font-bold text-zinc-900">
            {activeEvaluatedCombos.length === 0
              ? "No active combo offers right now"
              : "No combos match your search"}
          </h3>
          <p className="text-sm text-stone-500 max-w-sm mx-auto">
            {activeEvaluatedCombos.length === 0
              ? "Local shop owners haven't published active combo bundles yet. Check back soon or explore regular products."
              : "Try clearing your search or switching shops to browse all available combo deals."}
          </p>
          {(search || selectedShopId !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedShopId("all");
              }}
              className="px-5 py-2.5 bg-zinc-950 text-white rounded-2xl text-xs font-semibold hover:bg-orange-600 transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {filteredCombos.map((ev) => {
            const cartEntry = user ? cart.find((i) => i.id === `combo_${ev.combo.id}`) : null;
            return (
              <ComboCard
                key={ev.combo.id}
                evaluated={ev}
                qtyInCart={cartEntry?.quantity || 0}
                onViewDetails={(item) => setActiveDetails(item)}
                onAddToCart={handleAddComboToCart}
                onUpdateCartQty={handleUpdateComboQty}
              />
            );
          })}
        </div>
      )}

      {liveActiveDetails && (
        <ComboDetailsModal
          evaluated={liveActiveDetails}
          qtyInCart={
            user
              ? cart.find((i) => i.id === `combo_${liveActiveDetails.combo.id}`)?.quantity || 0
              : 0
          }
          onClose={() => setActiveDetails(null)}
          onAddToCart={handleAddComboToCart}
          onUpdateCartQty={handleUpdateComboQty}
        />
      )}
    </div>
  );
}
