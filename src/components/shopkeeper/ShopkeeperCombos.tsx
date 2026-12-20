import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  limit,
} from "firebase/firestore";
import {
  Layers,
  Plus,
  Search,
  Pencil,
  Trash2,
  PauseCircle,
  PlayCircle,
  Upload,
  X,
  Check,
  Minus,
  Tag,
  Calendar,
  Package,
  IndianRupee,
  TrendingUp,
  ShoppingBag,
  AlertTriangle,
  Loader2,
  Eye,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { cn } from "../../lib/utils";
import ProductImage from "../ProductImage";
import ComboCard from "../customer/ComboCard";
import {
  ComboOfferDoc,
  EffectiveComboStatus,
  calculateComboPricing,
  compressComboCoverImage,
  evaluateComboLive,
  formatComboDateShort,
  formatRupeeAmount,
  validateShopkeeperComboApi,
} from "../../lib/comboService";

interface SelectedComboProduct {
  productId: string;
  quantity: number;
}

const STATUS_TABS: Array<{ id: "all" | EffectiveComboStatus; label: string }> = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "paused", label: "Paused" },
  { id: "scheduled", label: "Scheduled" },
  { id: "expired", label: "Expired" },
  { id: "out_of_stock", label: "Out of Stock" },
];

export default function ShopkeeperCombos() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [shop, setShop] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [combos, setCombos] = useState<ComboOfferDoc[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<"all" | EffectiveComboStatus>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [activeSection, setActiveSection] = useState<"combos" | "orders">("combos");

  // Builder Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingComboId, setEditingComboId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [discountPct, setDiscountPct] = useState("5");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [stockLimit, setStockLimit] = useState("");
  const [selectedItems, setSelectedItems] = useState<SelectedComboProduct[]>([]);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerCategory, setPickerCategory] = useState("All");
  const [showPreviewCard, setShowPreviewCard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<ComboOfferDoc | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);

    const unsubShop = onSnapshot(doc(db, "shops", user.uid), (snap) => {
      setShop(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    });

    const unsubProducts = onSnapshot(
      query(collection(db, "products"), where("shopId", "==", user.uid), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setProducts(list);
      }
    );

    const unsubCombos = onSnapshot(
      query(collection(db, "combos"), where("shopId", "==", user.uid), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as ComboOfferDoc))
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setCombos(list);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubOrders = onSnapshot(
      query(collection(db, "orders"), where("shopId", "==", user.uid), limit(120)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setOrders(list);
      }
    );

    return () => {
      unsubShop();
      unsubProducts();
      unsubCombos();
      unsubOrders();
    };
  }, [user?.uid]);

  const productMap = useMemo(() => {
    const map: Record<string, any> = {};
    products.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [products]);

  const evaluatedCombos = useMemo(() => {
    return combos.map((c) => evaluateComboLive(c, productMap));
  }, [combos, productMap]);

  const filteredCombos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return evaluatedCombos.filter((ev) => {
      if (statusFilter !== "all" && ev.effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        ev.combo.title.toLowerCase().includes(q) ||
        String(ev.combo.description || "").toLowerCase().includes(q) ||
        ev.resolvedItems.some((it) => it.liveName.toLowerCase().includes(q))
      );
    });
  }, [evaluatedCombos, statusFilter, searchTerm]);

  const comboOrders = useMemo(() => {
    return orders.filter(
      (o) =>
        o.hasCombo ||
        (Array.isArray(o.comboSnapshots) && o.comboSnapshots.length > 0) ||
        (Array.isArray(o.items) && o.items.some((i: any) => i.isCombo))
    );
  }, [orders]);

  // Performance metrics
  const metrics = useMemo(() => {
    const activeCount = evaluatedCombos.filter((e) => e.effectiveStatus === "active").length;
    const pausedCount = evaluatedCombos.filter((e) => e.effectiveStatus === "paused").length;
    const totalSold = combos.reduce((acc, c) => acc + Math.max(0, Number(c.soldCount || 0)), 0);
    const totalRevenue = combos.reduce((acc, c) => acc + Math.max(0, Number(c.totalRevenue || 0)), 0);
    return { activeCount, pausedCount, totalSold, totalRevenue };
  }, [evaluatedCombos, combos]);

  // Product picker categories (strictly from this shop's own products)
  const shopCategories = useMemo(() => {
    const cats = new Set<string>();
    products.forEach((p) => {
      if (p.category) cats.add(String(p.category));
    });
    return ["All", ...Array.from(cats).sort()];
  }, [products]);

  const filteredPickerProducts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (pickerCategory !== "All" && String(p.category || "") !== pickerCategory) return false;
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q)
      );
    });
  }, [products, pickerSearch, pickerCategory]);

  // Live preview pricing inside builder
  const liveBuilderPricing = useMemo(() => {
    const pct = Number(discountPct || 0);
    const lines = selectedItems
      .map((s) => {
        const prod = productMap[s.productId];
        if (!prod) return null;
        return { unitPrice: Number(prod.price || 0), quantity: s.quantity };
      })
      .filter(Boolean) as Array<{ unitPrice: number; quantity: number }>;
    return calculateComboPricing(lines, Number.isFinite(pct) ? pct : 0);
  }, [selectedItems, productMap, discountPct]);

  // Live preview EvaluatedCombo for Customer Card Preview
  const previewEvaluated = useMemo(() => {
    const draftCombo: ComboOfferDoc = {
      id: editingComboId || "preview",
      shopId: user?.uid || "",
      shopName: shop?.name || "Your Shop",
      title: title.trim() || "Your Combo Offer Title",
      description: description.trim(),
      coverImageUrl: coverImageUrl.trim(),
      discountPercentage: Math.max(0, Math.min(90, Number(discountPct || 0))),
      status: "active",
      startDate: startDate.trim(),
      endDate: endDate.trim(),
      stockLimit: stockLimit.trim() ? Number(stockLimit) : null,
      soldCount: 0,
      items: selectedItems
        .map((s) => {
          const p = productMap[s.productId];
          if (!p) return null;
          return {
            productId: p.id,
            name: p.name,
            quantity: s.quantity,
            unit: p.unit || "pack",
            imageUrl: p.imageUrl || "",
            priceSnapshot: Number(p.price || 0),
          };
        })
        .filter(Boolean) as any[],
    };
    return evaluateComboLive(draftCombo, productMap);
  }, [
    editingComboId,
    user?.uid,
    shop?.name,
    title,
    description,
    coverImageUrl,
    discountPct,
    startDate,
    endDate,
    stockLimit,
    selectedItems,
    productMap,
  ]);

  const openCreateModal = () => {
    setEditingComboId(null);
    setTitle("");
    setDescription("");
    setCoverImageUrl("");
    setDiscountPct("5");
    setStartDate("");
    setEndDate("");
    setStockLimit("");
    setSelectedItems([]);
    setPickerSearch("");
    setPickerCategory("All");
    setShowPreviewCard(false);
    setModalOpen(true);
  };

  const openEditModal = (combo: ComboOfferDoc) => {
    setEditingComboId(combo.id);
    setTitle(combo.title || "");
    setDescription(combo.description || "");
    setCoverImageUrl(combo.coverImageUrl || "");
    setDiscountPct(String(combo.discountPercentage || 5));
    setStartDate(combo.startDate || "");
    setEndDate(combo.endDate || "");
    setStockLimit(combo.stockLimit != null ? String(combo.stockLimit) : "");
    setSelectedItems(
      (combo.items || []).map((it) => ({
        productId: it.productId,
        quantity: Math.max(1, Number(it.quantity || 1)),
      }))
    );
    setPickerSearch("");
    setPickerCategory("All");
    setShowPreviewCard(false);
    setModalOpen(true);
  };

  const toggleProductSelection = (productId: string) => {
    setSelectedItems((prev) => {
      const exists = prev.some((i) => i.productId === productId);
      if (exists) return prev.filter((i) => i.productId !== productId);
      if (prev.length >= 20) {
        showToast("A combo can include up to 20 products.", "info");
        return prev;
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  const updateSelectedQty = (productId: string, delta: number) => {
    setSelectedItems((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const nextQty = Math.max(1, Math.min(100, item.quantity + delta));
        return { ...item, quantity: nextQty };
      })
    );
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const compressed = await compressComboCoverImage(file);
      setCoverImageUrl(compressed);
      showToast("Cover image ready!");
    } catch (err: any) {
      showToast(err?.message || "Failed to process cover image.", "error");
    } finally {
      setUploadingCover(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSaveCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;

    if (title.trim().length < 2) {
      showToast("Please enter a combo title (at least 2 characters).", "error");
      return;
    }
    if (selectedItems.length < 2) {
      showToast("Select at least 2 products from your shop to build a combo.", "error");
      return;
    }
    const pctNum = Number(discountPct);
    if (!Number.isFinite(pctNum) || pctNum <= 0 || pctNum > 90) {
      showToast("Enter a valid percentage discount between 0.5% and 90%.", "error");
      return;
    }

    setSaving(true);
    try {
      const existingCombo = editingComboId
        ? combos.find((c) => c.id === editingComboId)
        : null;

      // Authoritative Server Validation: verifies Shop Owner role, product ownership, combo ownership & safe pricing
      const validated = await validateShopkeeperComboApi({
        user,
        comboId: editingComboId || undefined,
        shopId: user.uid,
        shopName: shop?.name || "Village Shop",
        title: title.trim(),
        description: description.trim(),
        coverImageUrl: coverImageUrl.trim(),
        discountPercentage: pctNum,
        status: existingCombo ? existingCombo.status : "active", // Publishes immediately on creation!
        startDate: startDate.trim(),
        endDate: endDate.trim(),
        stockLimit: stockLimit.trim() ? Number(stockLimit) : null,
        items: selectedItems,
      });

      if (editingComboId) {
        await updateDoc(doc(db, "combos", editingComboId), {
          ...validated.combo,
          updatedAt: serverTimestamp(),
        });
        showToast("Combo offer updated successfully!");
      } else {
        await addDoc(collection(db, "combos"), {
          ...validated.combo,
          status: "active",
          soldCount: 0,
          totalRevenue: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast("Combo offer published immediately to customers!");
      }

      setModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || "Failed to save combo offer.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (combo: ComboOfferDoc) => {
    if (!user || togglingId) return;
    const nextStatus = combo.status === "paused" ? "active" : "paused";
    setTogglingId(combo.id);
    try {
      await updateDoc(doc(db, "combos", combo.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      showToast(
        nextStatus === "active"
          ? `"${combo.title}" is now active and visible to customers.`
          : `"${combo.title}" has been paused.`
      );
    } catch (err: any) {
      showToast(err?.message || "Could not update combo status.", "error");
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "combos", deleteTarget.id));
      showToast(`Deleted combo "${deleteTarget.title}".`, "info");
      setDeleteTarget(null);
    } catch (err: any) {
      showToast(err?.message || "Could not delete combo offer.", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Dark Canopy Header matching existing Shopkeeper pages */}
      <section className="relative rounded-3xl bg-[#151412] text-white p-6 sm:p-8 overflow-hidden border border-stone-800 shadow-sm">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-orange-600/20 blur-3xl" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
              <Layers size={14} />
              <span>Dynamic Combo Offers · Shop Managed</span>
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight text-white"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Combo Offers Studio
            </h1>
            <p className="text-xs sm:text-sm text-stone-300 max-w-2xl leading-relaxed">
              Bundle products from <span className="text-white font-semibold">{shop?.name || "your shop"}</span> with
              percentage discounts. Combos publish immediately and automatically recalculate if your product prices change.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openCreateModal}
              disabled={products.length < 2}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors shadow-sm"
            >
              <Plus size={16} />
              <span>Create Combo Offer</span>
            </button>
          </div>
        </div>

        {/* Performance KPIs */}
        <div className="relative z-10 mt-6 pt-5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-[11px] text-stone-400">Active Combos</p>
            <p
              className="text-2xl font-bold text-emerald-300 tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {metrics.activeCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-400">Total Combos</p>
            <p
              className="text-2xl font-bold text-white tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {combos.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-400">Combos Sold</p>
            <p
              className="text-2xl font-bold text-amber-300 tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {metrics.totalSold}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-400">Combo Revenue</p>
            <p
              className="text-2xl font-bold text-white tabular-nums mt-0.5"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              ₹{formatRupeeAmount(metrics.totalRevenue)}
            </p>
          </div>
        </div>
      </section>

      {products.length < 2 && !loading && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 flex items-start gap-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Add at least 2 products to create combos</p>
            <p className="text-xs text-amber-800 mt-0.5">
              You currently have {products.length} product{products.length === 1 ? "" : "s"} in your store. Add products in the Products tab first.
            </p>
          </div>
        </div>
      )}

      {/* Section Switcher: Manage Combos vs. Combo Sales & Orders */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-2xl bg-white border border-stone-200/90 w-fit">
          <button
            type="button"
            onClick={() => setActiveSection("combos")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5",
              activeSection === "combos"
                ? "bg-[#151412] text-white"
                : "text-stone-600 hover:text-stone-950"
            )}
          >
            <Layers size={14} />
            <span>My Combos ({combos.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection("orders")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5",
              activeSection === "orders"
                ? "bg-[#151412] text-white"
                : "text-stone-600 hover:text-stone-950"
            )}
          >
            <TrendingUp size={14} />
            <span>Combo Orders ({comboOrders.length})</span>
          </button>
        </div>

        {activeSection === "combos" && (
          <div className="relative flex-1 max-w-xs">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search combos or items..."
              className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:border-zinc-900"
            />
          </div>
        )}
      </div>

      {activeSection === "combos" ? (
        <>
          {/* Status Filter Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map((tab) => {
              const count =
                tab.id === "all"
                  ? evaluatedCombos.length
                  : evaluatedCombos.filter((e) => e.effectiveStatus === tab.id).length;
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors tabular-nums",
                    active
                      ? "bg-[#151412] border-[#151412] text-white"
                      : "bg-white border-stone-200 text-stone-600 hover:border-stone-400"
                  )}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="bg-white rounded-3xl border border-stone-200 p-5 h-72 animate-pulse" />
              ))}
            </div>
          ) : filteredCombos.length === 0 ? (
            <div className="bg-white rounded-3xl border border-stone-200/90 p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto">
                <Layers size={22} />
              </div>
              <h3 className="text-lg font-bold text-stone-900">
                {combos.length === 0 ? "No combo offers created yet" : "No combos match this filter"}
              </h3>
              <p className="text-xs sm:text-sm text-stone-500 max-w-md mx-auto">
                Combine popular daily items like Home Cleaning Kits or Pooja Essentials with a percentage discount to increase average order value.
              </p>
              {combos.length === 0 && products.length >= 2 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                >
                  <Plus size={15} />
                  Create Your First Combo
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredCombos.map((ev) => {
                const { combo, effectiveStatus, pricing, resolvedItems, maxPurchasableSets, remainingOfferStock } = ev;
                const statusBadgeMap: Record<EffectiveComboStatus, { label: string; cls: string }> = {
                  active: { label: "Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
                  paused: { label: "Paused", cls: "bg-stone-100 text-stone-700 border-stone-200" },
                  scheduled: { label: "Scheduled", cls: "bg-blue-50 text-blue-700 border-blue-200" },
                  expired: { label: "Expired", cls: "bg-red-50 text-red-700 border-red-200" },
                  out_of_stock: { label: "Out of Stock", cls: "bg-amber-50 text-amber-800 border-amber-200" },
                };
                const badge = statusBadgeMap[effectiveStatus];

                return (
                  <div
                    key={combo.id}
                    className="bg-white rounded-3xl border-2 border-orange-400/60 overflow-hidden shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative aspect-[16/9] bg-stone-100 overflow-hidden">
                        <ProductImage
                          src={combo.coverImageUrl || resolvedItems[0]?.liveImageUrl}
                          alt={combo.title}
                          category="Combo Offer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-orange-600 text-white text-xs font-bold tabular-nums shadow">
                          {pricing.discountPercentage}% OFF
                        </span>
                        <span
                          className={cn(
                            "absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-bold border",
                            badge.cls
                          )}
                        >
                          {badge.label}
                        </span>
                        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-white text-[11px]">
                          <span className="font-semibold tabular-nums">
                            Sold: {combo.soldCount || 0}
                            {combo.stockLimit != null ? ` / ${combo.stockLimit}` : ""}
                          </span>
                          <span className="font-semibold tabular-nums text-amber-200">
                            Rev: ₹{formatRupeeAmount(combo.totalRevenue || 0)}
                          </span>
                        </div>
                      </div>

                      <div className="p-4 space-y-3">
                        <div>
                          <h3
                            className="font-bold text-base text-stone-950 line-clamp-1"
                            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                          >
                            {combo.title}
                          </h3>
                          {combo.description && (
                            <p className="text-xs text-stone-500 line-clamp-2 mt-0.5">
                              {combo.description}
                            </p>
                          )}
                        </div>

                        {/* Live Included Products */}
                        <div className="rounded-xl bg-[#faf9f6] border border-stone-200/80 p-2.5 space-y-1">
                          {resolvedItems.map((it) => (
                            <div
                              key={it.productId}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span
                                className={cn(
                                  "truncate capitalize",
                                  it.insufficientStock ? "text-red-600 font-semibold" : "text-stone-700"
                                )}
                              >
                                {it.quantity}× {it.liveName}
                                {it.productMissing ? " (deleted)" : it.insufficientStock ? ` (stock ${it.liveStock})` : ""}
                              </span>
                              <span className="text-stone-500 tabular-nums shrink-0">
                                ₹{formatRupeeAmount(it.livePrice * it.quantity)}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Dynamic Pricing Summary */}
                        <div className="flex items-end justify-between gap-2 pt-1">
                          <div>
                            <div className="flex items-baseline gap-2">
                              <span className="text-xl font-bold text-stone-950 tabular-nums">
                                ₹{formatRupeeAmount(pricing.finalPrice)}
                              </span>
                              <span className="text-xs text-stone-400 line-through tabular-nums">
                                ₹{formatRupeeAmount(pricing.originalPrice)}
                              </span>
                            </div>
                            <p className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                              Saves ₹{formatRupeeAmount(pricing.savings)} · Live pricing
                            </p>
                          </div>
                          <div className="text-right text-[11px] text-stone-500 tabular-nums">
                            <p>Max sets: {maxPurchasableSets}</p>
                            {remainingOfferStock !== null && <p>Limit left: {remainingOfferStock}</p>}
                          </div>
                        </div>

                        {(combo.startDate || combo.endDate) && (
                          <p className="text-[11px] text-stone-500 flex items-center gap-1.5">
                            <Calendar size={12} className="text-orange-600 shrink-0" />
                            <span>
                              {combo.startDate ? formatComboDateShort(combo.startDate) : "Now"} →{" "}
                              {combo.endDate ? formatComboDateShort(combo.endDate) : "No expiry"}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="px-4 py-3 bg-[#faf9f6] border-t border-stone-200/85 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(combo)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-stone-200 bg-white hover:border-stone-900 text-stone-800 text-xs font-semibold transition-colors"
                      >
                        <Pencil size={13} />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={togglingId === combo.id}
                        onClick={() => handleToggleStatus(combo)}
                        className={cn(
                          "inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors",
                          combo.status === "paused"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-600 hover:text-white"
                            : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-600 hover:text-white"
                        )}
                      >
                        {combo.status === "paused" ? (
                          <>
                            <PlayCircle size={13} />
                            <span>Activate</span>
                          </>
                        ) : (
                          <>
                            <PauseCircle size={13} />
                            <span>Pause</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(combo)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-red-200 bg-red-50/70 text-red-700 hover:bg-red-600 hover:text-white text-xs font-semibold transition-colors"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Combo Sales & Order Ledger */
        <div className="space-y-4">
          {comboOrders.length === 0 ? (
            <div className="bg-white rounded-3xl border border-stone-200/90 p-10 text-center space-y-2">
              <ShoppingBag size={26} className="mx-auto text-stone-400" />
              <h3 className="text-base font-bold text-stone-900">No combo orders yet</h3>
              <p className="text-xs text-stone-500">
                When customers purchase your combo offers, full historical snapshots (combo name, products, original amount, discount, and final amount) appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {comboOrders.map((o) => {
                const snaps: any[] = Array.isArray(o.comboSnapshots) ? o.comboSnapshots : [];
                const orderDate = o.createdAt?.toDate
                  ? o.createdAt.toDate().toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "Recent";
                return (
                  <div
                    key={o.id}
                    className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
                      <div>
                        <p className="font-bold text-sm text-stone-950">
                          Order #{String(o.id).slice(-6).toUpperCase()} · {o.customerName || "Customer"}
                        </p>
                        <p className="text-xs text-stone-500">{orderDate}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-800 text-xs font-semibold capitalize">
                          {o.status}
                        </span>
                        <span className="text-base font-bold text-stone-950 tabular-nums">
                          ₹{formatRupeeAmount(o.totalAmount)}
                        </span>
                      </div>
                    </div>

                    {snaps.length > 0 ? (
                      <div className="space-y-2.5">
                        {snaps.map((snap, idx) => (
                          <div
                            key={`${o.id}-snap-${idx}`}
                            className="rounded-xl bg-orange-50/50 border border-orange-200/80 p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-bold">
                                  COMBO · {snap.discountPercentage}% OFF
                                </span>
                                <span className="font-bold text-sm text-stone-950">
                                  {snap.quantity}× {snap.title}
                                </span>
                              </div>
                              <div className="text-xs tabular-nums flex items-center gap-2">
                                <span className="text-stone-400 line-through">
                                  ₹{formatRupeeAmount(snap.originalTotal)}
                                </span>
                                <span className="text-emerald-700 font-semibold">
                                  −₹{formatRupeeAmount(snap.discountTotal)}
                                </span>
                                <span className="font-bold text-stone-950">
                                  ₹{formatRupeeAmount(snap.finalTotal)}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(snap.items || []).map((it: any, i: number) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded-lg bg-white border border-stone-200 text-[11px] text-stone-700 capitalize"
                                >
                                  {it.quantity * (snap.quantity || 1)}× {it.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-stone-600">
                        Combo items included in this order (Original ₹
                        {formatRupeeAmount(o.comboOriginalTotal || o.totalAmount)}, Saved ₹
                        {formatRupeeAmount(o.comboDiscountTotal || 0)}).
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CREATE / EDIT COMBO MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-stone-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 bg-[#151412] text-white flex items-center justify-between gap-4 shrink-0">
              <div>
                <p className="text-[11px] text-amber-300 font-semibold">
                  {editingComboId ? "Edit Combo Offer" : "New Dynamic Combo Offer"}
                </p>
                <h2
                  className="text-lg sm:text-xl font-bold"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {editingComboId ? "Update Your Combo" : "Build & Publish Combo Immediately"}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreviewCard((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-amber-200 transition-colors"
                >
                  <Eye size={14} />
                  <span className="hidden sm:inline">{showPreviewCard ? "Hide Preview" : "Customer Preview"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSaveCombo} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {showPreviewCard && (
                <div className="rounded-2xl bg-[#f7f6f2] border border-stone-200 p-4 sm:p-5">
                  <p className="text-xs font-bold text-stone-700 mb-3">
                    Live Customer Combo Card Preview
                  </p>
                  <div className="max-w-xs mx-auto">
                    <ComboCard evaluated={previewEvaluated} previewMode />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Combo Details & Pricing */}
                <div className="lg:col-span-5 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Combo Title *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Home Cleaning Essentials Combo"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      maxLength={800}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe what makes this bundle a great value..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-zinc-900 resize-none"
                    />
                  </div>

                  {/* Cover Image Upload */}
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Combo Cover Image (optional — defaults to first product image)
                    </label>
                    <div className="flex items-center gap-3">
                      <div className="w-20 h-16 rounded-xl bg-stone-100 border border-stone-200 overflow-hidden shrink-0">
                        <ProductImage
                          src={coverImageUrl || previewEvaluated.resolvedItems[0]?.liveImageUrl}
                          alt="Combo cover"
                          category="Combo Offer"
                          compact
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleCoverUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingCover}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white hover:border-zinc-900 text-xs font-semibold text-stone-800"
                        >
                          {uploadingCover ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Upload size={14} />
                          )}
                          <span>Upload Photo</span>
                        </button>
                        {coverImageUrl && (
                          <button
                            type="button"
                            onClick={() => setCoverImageUrl("")}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 size={13} />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Percentage Discount ONLY */}
                  <div className="rounded-2xl bg-orange-50/70 border border-orange-200/80 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-orange-950 flex items-center gap-1.5">
                        <Tag size={14} className="text-orange-600" />
                        Percentage Discount (%) *
                      </label>
                      <span className="text-[11px] font-semibold text-orange-700">
                        Percentage Only
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        required
                        min={0.5}
                        max={90}
                        step={0.5}
                        value={discountPct}
                        onChange={(e) => setDiscountPct(e.target.value)}
                        className="w-28 px-3 py-2 rounded-xl border border-orange-300 bg-white text-sm font-bold text-zinc-950 tabular-nums focus:outline-none focus:border-orange-600"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[3, 5, 10, 15].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDiscountPct(String(preset))}
                            className={cn(
                              "px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors",
                              Number(discountPct) === preset
                                ? "bg-orange-600 border-orange-600 text-white"
                                : "bg-white border-orange-200 text-orange-800 hover:border-orange-500"
                            )}
                          >
                            {preset}%
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Price Breakdown */}
                    <div className="pt-3 border-t border-orange-200/70 space-y-1.5 text-xs">
                      <div className="flex justify-between text-stone-600">
                        <span>Original Combo Price</span>
                        <span className="font-semibold tabular-nums">
                          ₹{formatRupeeAmount(liveBuilderPricing.originalPrice)}
                        </span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>Discount ({liveBuilderPricing.discountPercentage}%)</span>
                        <span className="tabular-nums">
                          −₹{formatRupeeAmount(liveBuilderPricing.discountAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-base font-bold text-stone-950 pt-1.5 border-t border-orange-200/70">
                        <span>Final Combo Price</span>
                        <span className="tabular-nums">
                          ₹{formatRupeeAmount(liveBuilderPricing.finalPrice)}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-700 font-semibold">
                        Customer Savings: ₹{formatRupeeAmount(liveBuilderPricing.savings)}
                      </p>
                    </div>
                  </div>

                  {/* Optional Validity & Stock Limit */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                        Start Date (optional)
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                        End Date (optional)
                      </label>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Combo Offer Stock Limit (optional — leave blank to use live product stock)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={stockLimit}
                      onChange={(e) => setStockLimit(e.target.value)}
                      placeholder="e.g. 50 combo packs"
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                </div>

                {/* Right Column: Own-Shop Product Selector & Quantities */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Selected Products List */}
                  <div className="rounded-2xl border border-stone-200 bg-[#faf9f6] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                        Selected Products ({selectedItems.length} / min 2)
                      </h3>
                      {selectedItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedItems([])}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          <Trash2 size={12} />
                          <span>Clear all</span>
                        </button>
                      )}
                    </div>

                    {selectedItems.length === 0 ? (
                      <p className="text-xs text-stone-500 py-3 text-center">
                        Select at least 2 products from your shop catalog below.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {selectedItems.map((sel) => {
                          const prod = productMap[sel.productId];
                          if (!prod) return null;
                          return (
                            <div
                              key={sel.productId}
                              className="flex items-center justify-between gap-2.5 bg-white rounded-xl border border-stone-200/90 px-3 py-2"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-10 h-10 rounded-lg overflow-hidden bg-stone-100 shrink-0">
                                  <ProductImage
                                    src={prod.imageUrl}
                                    alt={prod.name}
                                    category={prod.category}
                                    compact
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-stone-900 truncate capitalize">
                                    {prod.name}
                                  </p>
                                  <p className="text-[11px] text-stone-500 tabular-nums">
                                    ₹{formatRupeeAmount(prod.price)} × {sel.quantity} ={" "}
                                    <span className="font-semibold text-stone-900">
                                      ₹{formatRupeeAmount(Number(prod.price) * sel.quantity)}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="inline-flex items-center gap-1 bg-stone-100 rounded-lg p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => updateSelectedQty(sel.productId, -1)}
                                    className="w-6 h-6 rounded-md hover:bg-white flex items-center justify-center text-stone-700"
                                    aria-label="Decrease product quantity"
                                  >
                                    <Minus size={12} />
                                  </button>
                                  <span className="text-xs font-bold w-5 text-center tabular-nums">
                                    {sel.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateSelectedQty(sel.productId, 1)}
                                    className="w-6 h-6 rounded-md hover:bg-white flex items-center justify-center text-stone-700"
                                    aria-label="Increase product quantity"
                                  >
                                    <Plus size={12} />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => toggleProductSelection(sel.productId)}
                                  className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg"
                                  aria-label={`Remove ${prod.name}`}
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Shop Product Picker */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                        />
                        <input
                          type="text"
                          value={pickerSearch}
                          onChange={(e) => setPickerSearch(e.target.value)}
                          placeholder="Search your shop products..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:border-zinc-900"
                        />
                      </div>
                      <select
                        value={pickerCategory}
                        onChange={(e) => setPickerCategory(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold bg-white text-stone-700"
                        aria-label="Filter by product category"
                      >
                        {shopCategories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                      {filteredPickerProducts.map((p) => {
                        const isSelected = selectedItems.some((i) => i.productId === p.id);
                        const stock = Number(p.inventoryCount ?? 0);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => toggleProductSelection(p.id)}
                            className={cn(
                              "flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all",
                              isSelected
                                ? "border-orange-600 bg-orange-50/70 ring-1 ring-orange-300"
                                : "border-stone-200 bg-white hover:border-stone-400"
                            )}
                          >
                            <div className="w-11 h-11 rounded-lg overflow-hidden bg-stone-100 shrink-0">
                              <ProductImage
                                src={p.imageUrl}
                                alt={p.name}
                                category={p.category}
                                compact
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-stone-900 truncate capitalize">
                                {p.name}
                              </p>
                              <div className="flex items-center gap-2 text-[11px] text-stone-500 mt-0.5 tabular-nums">
                                <span className="font-semibold text-stone-900">
                                  ₹{formatRupeeAmount(p.price)}
                                </span>
                                <span>·</span>
                                <span className={stock <= 0 ? "text-red-600 font-semibold" : ""}>
                                  Stock: {stock}
                                </span>
                              </div>
                            </div>
                            <div
                              className={cn(
                                "w-6 h-6 rounded-lg flex items-center justify-center shrink-0",
                                isSelected
                                  ? "bg-orange-600 text-white"
                                  : "border border-stone-300 text-transparent"
                              )}
                            >
                              <Check size={13} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs sm:text-sm font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || selectedItems.length < 2}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors"
                >
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                  <span>{editingComboId ? "Save Changes" : "Publish Combo Now"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-stone-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
              <Trash2 size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-stone-950">Delete Combo Offer?</h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                Are you sure you want to permanently remove{" "}
                <span className="font-semibold text-stone-900">"{deleteTarget.title}"</span>? Past
                customer orders will retain their historical combo snapshots safely.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                <span>Delete Combo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
