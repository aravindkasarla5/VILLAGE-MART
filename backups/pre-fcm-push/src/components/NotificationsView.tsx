import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  collection,
  query,
  where,
  onSnapshot,
  updateDoc,
  doc,
  deleteDoc,
  limit,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import {
  LocalNotifMeta,
  readLocalNotifMeta,
  writeLocalNotifMeta,
} from "../lib/notificationMeta";
import { cn } from "../lib/utils";
import {
  Bell,
  CheckCheck,
  Trash2,
  ShoppingBag,
  CreditCard,
  Store,
  ArrowRight,
  Clock,
  Check,
  Sparkles,
} from "lucide-react";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: "order" | "payment" | "shop" | "system";
  isRead: boolean;
  orderId?: string;
  createdAtSec: number;
  isDerived?: boolean;
  metaLabel?: string;
  ctaPath?: string;
  ctaLabel?: string;
}

type FilterTab = "all" | "unread" | "order" | "payment" | "shop";

function formatRelativeTime(seconds: number): string {
  if (!seconds) return "Just now";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - seconds);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(seconds * 1000).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getOrderStatusTitle(status: string, shortCode: string): string {
  switch (status) {
    case "accepted":
      return `Order #${shortCode} Accepted`;
    case "shipped":
      return `Order #${shortCode} Out for Delivery`;
    case "delivered":
      return `Order #${shortCode} Delivered`;
    case "cancelled":
      return `Order #${shortCode} Cancelled`;
    case "rejected":
      return `Order #${shortCode} Declined`;
    default:
      return `Order #${shortCode} Placed`;
  }
}

function getPaymentLabel(method: string, paymentStatus: string): string {
  const m =
    method === "online"
      ? "Online Payment"
      : method === "qr"
      ? "Shop UPI QR"
      : method === "later"
      ? "Pay Later (Khata)"
      : "Cash on Delivery";
  const s =
    paymentStatus === "verified"
      ? "Verified"
      : paymentStatus === "paid"
      ? "Paid"
      : paymentStatus === "failed"
      ? "Failed"
      : "Pending";
  return `${m} · ${s}`;
}

export default function NotificationsView() {
  const { user, role } = useAuth();
  const { showToast } = useToast();
  const [storedNotifs, setStoredNotifs] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [myShop, setMyShop] = useState<any>(null);
  const [allShops, setAllShops] = useState<any[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(true);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [localMeta, setLocalMeta] = useState<LocalNotifMeta>({
    readIds: [],
    dismissedIds: [],
  });
  const [busyBulk, setBusyBulk] = useState(false);

  useEffect(() => {
    if (!user) return;
    setLocalMeta(readLocalNotifMeta(user.uid));
  }, [user?.uid]);

  // 1. Live subscription to Firestore notifications for this user
  useEffect(() => {
    if (!user) return;
    setLoadingNotifs(true);
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setStoredNotifs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoadingNotifs(false);
      },
      () => {
        setStoredNotifs([]);
        setLoadingNotifs(false);
      }
    );
    return unsub;
  }, [user?.uid]);

  // 2. Live order activity sync for Customer, Shopkeeper, AND Admin
  useEffect(() => {
    if (!user || !role) {
      setRecentOrders([]);
      return;
    }
    const q =
      role === "admin"
        ? query(collection(db, "orders"), limit(25))
        : query(
            collection(db, "orders"),
            where(role === "shopkeeper" ? "shopId" : "customerId", "==", user.uid),
            limit(25)
          );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRecentOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => setRecentOrders([])
    );
    return unsub;
  }, [user?.uid, role]);

  // 3. Shopkeeper live store inventory & approval alerts
  useEffect(() => {
    if (!user || role !== "shopkeeper") {
      setShopProducts([]);
      setMyShop(null);
      return;
    }
    const unsubProducts = onSnapshot(
      query(collection(db, "products"), where("shopId", "==", user.uid), limit(100)),
      (snap) => setShopProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setShopProducts([])
    );
    const unsubShop = onSnapshot(
      doc(db, "shops", user.uid),
      (snap) => setMyShop(snap.exists() ? { id: snap.id, ...snap.data() } : null),
      () => setMyShop(null)
    );
    return () => {
      unsubProducts();
      unsubShop();
    };
  }, [user?.uid, role]);

  // 4. Admin live shop approval queue sync
  useEffect(() => {
    if (!user || role !== "admin") {
      setAllShops([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, "shops"), limit(60)),
      (snap) => setAllShops(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setAllShops([])
    );
    return unsub;
  }, [user?.uid, role]);

  // Merge stored Firestore notifications with live operational activity alerts
  const notifications: NotificationItem[] = useMemo(() => {
    const mappedStored: NotificationItem[] = storedNotifs.map((n: any) => ({
      id: n.id,
      title: n.title || "VillageMart Update",
      message: n.message || "",
      type: (["order", "payment", "shop", "system"].includes(n.type)
        ? n.type
        : "system") as NotificationItem["type"],
      isRead: Boolean(n.isRead),
      orderId: n.orderId || undefined,
      createdAtSec: n.createdAt?.seconds || Math.floor(Date.now() / 1000),
      isDerived: false,
    }));

    const coveredOrderIds = new Set(
      mappedStored.map((n) => n.orderId).filter(Boolean) as string[]
    );

    const derivedItems: NotificationItem[] = [];

    // Order activity alerts (Customer, Shopkeeper, Admin)
    recentOrders
      .filter((o: any) => !coveredOrderIds.has(o.id))
      .forEach((o: any) => {
        const derivedId = `order_activity_${o.id}`;
        const shortCode = String(o.id || "").slice(-6).toUpperCase();
        const itemsPreview = Array.isArray(o.items)
          ? o.items
              .slice(0, 2)
              .map((i: any) => `${i.quantity}× ${String(i.name || "Item")}`)
              .join(", ")
          : "Fresh village items";
        const extraCount =
          Array.isArray(o.items) && o.items.length > 2
            ? ` +${o.items.length - 2} more`
            : "";
        const amount = Number(o.totalAmount || 0).toLocaleString("en-IN");
        const payMeta = getPaymentLabel(
          o.paymentMethod || "cod",
          o.paymentStatus || "pending"
        );
        const isPaidOrVerified =
          o.paymentStatus === "paid" || o.paymentStatus === "verified";

        if (role === "admin") {
          derivedItems.push({
            id: derivedId,
            title: `${getOrderStatusTitle(o.status || "pending", shortCode)} · ${
              o.shopName || "Village Shop"
            }`,
            message: `${o.customerName || "Customer"} ordered ${itemsPreview}${extraCount} · ₹${amount}.`,
            type: isPaidOrVerified ? "payment" : "order",
            isRead: localMeta.readIds.includes(derivedId),
            orderId: o.id,
            createdAtSec: o.updatedAt?.seconds || o.createdAt?.seconds || 0,
            isDerived: true,
            metaLabel: payMeta,
            ctaPath: isPaidOrVerified ? "/admin/payments" : "/admin/analytics",
            ctaLabel: isPaidOrVerified ? "View Ledger" : "View Analytics",
          });
        } else {
          const counterpart =
            role === "shopkeeper"
              ? o.customerName || "Customer"
              : o.shopName || "Village Shop";
          derivedItems.push({
            id: derivedId,
            title: getOrderStatusTitle(o.status || "pending", shortCode),
            message:
              role === "shopkeeper"
                ? `${counterpart} ordered ${itemsPreview}${extraCount} · ₹${amount}.`
                : `${counterpart} · ${itemsPreview}${extraCount} · ₹${amount}.`,
            type: isPaidOrVerified ? "payment" : "order",
            isRead: localMeta.readIds.includes(derivedId),
            orderId: o.id,
            createdAtSec: o.updatedAt?.seconds || o.createdAt?.seconds || 0,
            isDerived: true,
            metaLabel: payMeta,
          });
        }
      });

    // Shopkeeper live store status & low-stock alerts
    if (role === "shopkeeper") {
      if (myShop && !myShop.isApproved) {
        const id = `shop_pending_approval_${myShop.id}`;
        derivedItems.push({
          id,
          title: "Shop Approval Pending",
          message: `${myShop.name || "Your shop"} is awaiting platform admin approval before appearing in the public directory.`,
          type: "shop",
          isRead: localMeta.readIds.includes(id),
          createdAtSec:
            myShop.updatedAt?.seconds ||
            myShop.createdAt?.seconds ||
            Math.floor(Date.now() / 1000) - 60,
          isDerived: true,
          metaLabel: "Store Verification · Pending",
          ctaPath: "/shopkeeper/profile",
          ctaLabel: "Shop Profile",
        });
      }

      if (myShop && !myShop.upiId && !myShop.upiQrUrl) {
        const id = `shop_setup_upi_${myShop.id}`;
        derivedItems.push({
          id,
          title: "Add Your UPI ID or QR Code",
          message:
            "Upload your merchant UPI QR code in Shop Profile so village customers can pay you directly online.",
          type: "payment",
          isRead: localMeta.readIds.includes(id),
          createdAtSec:
            myShop.updatedAt?.seconds ||
            myShop.createdAt?.seconds ||
            Math.floor(Date.now() / 1000) - 120,
          isDerived: true,
          metaLabel: "Payment Setup · Action Recommended",
          ctaPath: "/shopkeeper/profile",
          ctaLabel: "Configure UPI",
        });
      }

      shopProducts
        .filter((p) => Number(p.inventoryCount ?? 0) <= 5)
        .slice(0, 8)
        .forEach((p) => {
          const count = Number(p.inventoryCount ?? 0);
          const id = `low_stock_${p.id}_${count === 0 ? "out" : "low"}`;
          derivedItems.push({
            id,
            title:
              count === 0
                ? `Out of Stock: ${p.name || "Product"}`
                : `Low Stock: ${p.name || "Product"}`,
            message:
              count === 0
                ? `${p.name} has 0 units remaining. Restock now so customers can continue ordering.`
                : `Only ${count} units left for ${p.name} (${p.unit || "item"}). Consider topping up stock soon.`,
            type: "shop",
            isRead: localMeta.readIds.includes(id),
            createdAtSec:
              p.updatedAt?.seconds ||
              p.createdAt?.seconds ||
              Math.floor(Date.now() / 1000) - 30,
            isDerived: true,
            metaLabel: `${p.category || "Inventory"} · ${count} left`,
            ctaPath: "/shopkeeper/products",
            ctaLabel: "Restock Product",
          });
        });
    }

    // Admin live pending shop approval alerts
    if (role === "admin") {
      allShops
        .filter((s) => !s.isApproved)
        .forEach((s) => {
          const id = `admin_shop_approval_${s.id}`;
          derivedItems.push({
            id,
            title: `Shop Approval Needed: ${s.name || "New Village Shop"}`,
            message: `${s.name || "A merchant"} registered${
              s.address ? ` at ${s.address}` : ""
            } and is awaiting your verification to go live.`,
            type: "shop",
            isRead: localMeta.readIds.includes(id),
            createdAtSec:
              s.updatedAt?.seconds ||
              s.createdAt?.seconds ||
              Math.floor(Date.now() / 1000) - 30,
            isDerived: true,
            metaLabel: `${s.category || "General Store"} · Pending Review`,
            ctaPath: "/admin/shops",
            ctaLabel: "Review Shop",
          });
        });
    }

    const activeDerived = derivedItems.filter(
      (item) => !localMeta.dismissedIds.includes(item.id)
    );

    return [...mappedStored, ...activeDerived].sort(
      (a, b) => b.createdAtSec - a.createdAtSec
    );
  }, [storedNotifs, recentOrders, shopProducts, myShop, allShops, localMeta, role]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );
  const orderCount = useMemo(
    () => notifications.filter((n) => n.type === "order").length,
    [notifications]
  );
  const paymentCount = useMemo(
    () => notifications.filter((n) => n.type === "payment").length,
    [notifications]
  );
  const shopCount = useMemo(
    () => notifications.filter((n) => n.type === "shop").length,
    [notifications]
  );
  const readCount = notifications.length - unreadCount;

  const filtered = useMemo(() => {
    if (filter === "unread") return notifications.filter((n) => !n.isRead);
    if (filter === "order") return notifications.filter((n) => n.type === "order");
    if (filter === "payment") return notifications.filter((n) => n.type === "payment");
    if (filter === "shop") return notifications.filter((n) => n.type === "shop");
    return notifications;
  }, [notifications, filter]);

  const markAsRead = async (item: NotificationItem) => {
    if (!user || item.isRead) return;
    if (item.isDerived) {
      const next: LocalNotifMeta = {
        ...localMeta,
        readIds: Array.from(new Set([...localMeta.readIds, item.id])),
      };
      setLocalMeta(next);
      writeLocalNotifMeta(user.uid, next);
      return;
    }
    try {
      await updateDoc(doc(db, "notifications", item.id), { isRead: true });
    } catch {
      showToast("Could not mark notification as read", "error");
    }
  };

  const markAllRead = async () => {
    if (!user || unreadCount === 0) return;
    setBusyBulk(true);
    try {
      const unreadStored = notifications.filter((n) => !n.isRead && !n.isDerived);
      const unreadDerived = notifications.filter((n) => !n.isRead && n.isDerived);

      if (unreadDerived.length > 0) {
        const next: LocalNotifMeta = {
          ...localMeta,
          readIds: Array.from(
            new Set([...localMeta.readIds, ...unreadDerived.map((d) => d.id)])
          ),
        };
        setLocalMeta(next);
        writeLocalNotifMeta(user.uid, next);
      }

      if (unreadStored.length > 0) {
        await Promise.all(
          unreadStored.map((n) =>
            updateDoc(doc(db, "notifications", n.id), { isRead: true })
          )
        );
      }
      showToast("All notifications marked as read");
    } catch {
      showToast("Could not update all notifications", "error");
    } finally {
      setBusyBulk(false);
    }
  };

  const removeNotif = async (item: NotificationItem) => {
    if (!user) return;
    if (item.isDerived) {
      const next: LocalNotifMeta = {
        ...localMeta,
        dismissedIds: Array.from(new Set([...localMeta.dismissedIds, item.id])),
      };
      setLocalMeta(next);
      writeLocalNotifMeta(user.uid, next);
      showToast("Notification dismissed", "info");
      return;
    }
    try {
      await deleteDoc(doc(db, "notifications", item.id));
      showToast("Notification removed", "info");
    } catch {
      showToast("Could not remove notification", "error");
    }
  };

  const clearReadNotifs = async () => {
    if (!user || readCount === 0) return;
    setBusyBulk(true);
    try {
      const readStored = notifications.filter((n) => n.isRead && !n.isDerived);
      const readDerived = notifications.filter((n) => n.isRead && n.isDerived);

      if (readDerived.length > 0) {
        const next: LocalNotifMeta = {
          ...localMeta,
          dismissedIds: Array.from(
            new Set([...localMeta.dismissedIds, ...readDerived.map((d) => d.id)])
          ),
        };
        setLocalMeta(next);
        writeLocalNotifMeta(user.uid, next);
      }
      if (readStored.length > 0) {
        await Promise.all(
          readStored.map((n) => deleteDoc(doc(db, "notifications", n.id)))
        );
      }
      showToast("Cleared read notifications", "info");
    } catch {
      showToast("Could not clear read notifications", "error");
    } finally {
      setBusyBulk(false);
    }
  };

  const getDestination = (item: NotificationItem): { to: string; label: string } | null => {
    if (item.ctaPath && item.ctaLabel) {
      return { to: item.ctaPath, label: item.ctaLabel };
    }
    if (role === "admin") {
      if (item.type === "shop") return { to: "/admin/shops", label: "Review Shops" };
      if (item.type === "payment") return { to: "/admin/payments", label: "View Ledger" };
      return { to: "/admin", label: "Dashboard" };
    }
    if (role === "shopkeeper") {
      if (item.type === "payment") return { to: "/shopkeeper/payments", label: "View Payments" };
      if (item.type === "shop") return { to: "/shopkeeper/profile", label: "Shop Profile" };
      if (item.orderId || item.type === "order")
        return { to: "/shopkeeper/orders", label: "Manage Order" };
      return null;
    }
    if (item.type === "payment") return { to: "/customer/payments", label: "View Receipt" };
    if (item.orderId || item.type === "order")
      return { to: "/customer/orders", label: "Track Order" };
    return null;
  };

  const getTypePresentation = (type: NotificationItem["type"], unread: boolean) => {
    if (type === "payment") {
      return {
        label: "Payment Alert",
        icon: CreditCard,
        medallion: unread
          ? "bg-[#151412] text-emerald-400"
          : "bg-emerald-50 text-emerald-700",
        labelColor: "text-emerald-700",
      };
    }
    if (type === "shop") {
      return {
        label: "Store Alert",
        icon: Store,
        medallion: unread ? "bg-[#151412] text-amber-300" : "bg-amber-50 text-amber-700",
        labelColor: "text-amber-700",
      };
    }
    if (type === "order") {
      return {
        label: "Order Update",
        icon: ShoppingBag,
        medallion: unread
          ? "bg-[#151412] text-amber-300"
          : "bg-orange-50 text-orange-700",
        labelColor: "text-orange-700",
      };
    }
    return {
      label: "VillageMart",
      icon: Bell,
      medallion: unread ? "bg-[#151412] text-amber-300" : "bg-stone-100 text-stone-600",
      labelColor: "text-stone-600",
    };
  };

  const filterTabs: { id: FilterTab; label: string; count: number }[] =
    role === "admin" || role === "shopkeeper"
      ? [
          { id: "all", label: "All", count: notifications.length },
          { id: "unread", label: "Unread", count: unreadCount },
          { id: "order", label: "Orders", count: orderCount },
          { id: "shop", label: "Store", count: shopCount },
        ]
      : [
          { id: "all", label: "All", count: notifications.length },
          { id: "unread", label: "Unread", count: unreadCount },
          { id: "order", label: "Orders", count: orderCount },
          { id: "payment", label: "Payments", count: paymentCount },
        ];

  const primaryHomePath =
    role === "shopkeeper" ? "/shopkeeper" : role === "admin" ? "/admin" : "/customer";
  const ordersPath =
    role === "shopkeeper"
      ? "/shopkeeper/orders"
      : role === "admin"
      ? "/admin"
      : "/customer/orders";

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Dark Obsidian Editorial Header Banner */}
      <div className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white px-5 sm:px-8 py-6 sm:py-7 shadow-[0_20px_50px_-24px_rgba(21,20,18,0.65)]">
        <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-amber-400/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 w-60 h-60 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-amber-300 font-semibold">
                <Bell size={12} />
                <span>
                  {role === "admin"
                    ? "Platform Alert Center"
                    : role === "shopkeeper"
                    ? "Store Alert Center"
                    : "Live Activity Center"}
                </span>
              </div>
              <h1
                className="text-3xl sm:text-4xl font-semibold tracking-tight text-white"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Notifications
              </h1>
              <p className="text-xs sm:text-sm text-stone-300">
                {unreadCount > 0
                  ? `${unreadCount} unread ${unreadCount === 1 ? "alert" : "alerts"} · Live store, order & payment updates`
                  : notifications.length > 0
                  ? "All caught up · Every alert has been reviewed"
                  : "Real-time order confirmations, payments, stock alerts, and shop approvals."}
              </p>
            </div>

            {/* Bulk Actions */}
            {(unreadCount > 0 || readCount > 0) && (
              <div className="flex items-center gap-2 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    disabled={busyBulk}
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCheck size={15} />
                    <span>Mark all read</span>
                  </button>
                )}
                {readCount > 0 && (
                  <button
                    type="button"
                    disabled={busyBulk}
                    onClick={clearReadNotifs}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-stone-200 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Clear read</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Highlighted Activity Summary Strip */}
          <div className="pt-4 border-t border-white/10 grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-[0.12em] text-stone-400">Unread</p>
              <p
                className="text-xl sm:text-2xl font-semibold text-amber-300 tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {unreadCount}
              </p>
            </div>
            <div className="min-w-0 border-l border-white/10 pl-3 sm:pl-4">
              <p className="text-[11px] uppercase tracking-[0.12em] text-stone-400">Orders</p>
              <p
                className="text-xl sm:text-2xl font-semibold text-white tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {orderCount}
              </p>
            </div>
            <div className="min-w-0 border-l border-white/10 pl-3 sm:pl-4">
              <p className="text-[11px] uppercase tracking-[0.12em] text-stone-400">
                {role === "admin" || role === "shopkeeper" ? "Store & Pay" : "Payments"}
              </p>
              <p
                className="text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums mt-0.5"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {role === "admin" || role === "shopkeeper"
                  ? shopCount + paymentCount
                  : paymentCount}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Equal-Column Unclipped Filter Bar */}
      <div className="bg-white rounded-2xl border-[1.5px] border-stone-200/95 p-1.5 shadow-[0_8px_24px_-18px_rgba(24,24,27,0.14)]">
        <div className="grid grid-cols-4 gap-1">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                type="button"
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "px-2 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer",
                  active
                    ? "bg-[#151412] text-white shadow-sm"
                    : "text-stone-600 hover:bg-stone-100/80 hover:text-stone-900"
                )}
              >
                <span className="truncate">{tab.label}</span>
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
      </div>

      {/* Notifications List / Loading / Empty State */}
      {loadingNotifs ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="bg-white rounded-[24px] border border-stone-200/80 p-5 animate-pulse flex items-start gap-4"
            >
              <div className="w-11 h-11 rounded-2xl bg-stone-200/70 shrink-0" />
              <div className="flex-1 space-y-2.5">
                <div className="h-3.5 bg-stone-200/70 rounded w-1/3" />
                <div className="h-4 bg-stone-200/80 rounded w-2/3" />
                <div className="h-3 bg-stone-100 rounded w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-[26px] border-[1.5px] border-stone-300/90 shadow-[0_14px_34px_-22px_rgba(24,24,27,0.16)] px-6 py-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#151412] text-amber-300 flex items-center justify-center mx-auto shadow-md shadow-stone-900/15">
            {filter === "unread" ? <Sparkles size={24} /> : <Bell size={24} />}
          </div>
          <div className="space-y-1.5 max-w-sm mx-auto">
            <h3
              className="text-xl font-semibold text-stone-900"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {filter === "unread"
                ? "You're all caught up"
                : filter === "order"
                ? "No order alerts yet"
                : filter === "shop"
                ? "No store alerts yet"
                : filter === "payment"
                ? "No payment alerts yet"
                : "No notifications yet"}
            </h3>
            <p className="text-sm text-stone-500 leading-relaxed">
              {filter === "all"
                ? "Order confirmations, live delivery updates, stock reminders, payment receipts, and shop approvals will appear right here."
                : "Try switching to another filter or check back once new activity arrives."}
            </p>
          </div>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {filter !== "all" ? (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>Show All Notifications</span>
              </button>
            ) : (
              <>
                <Link
                  to={primaryHomePath}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                >
                  <span>
                    {role === "admin"
                      ? "User Management"
                      : role === "shopkeeper"
                      ? "Shop Overview"
                      : "Explore Market"}
                  </span>
                  <ArrowRight size={14} />
                </Link>
                <Link
                  to={role === "admin" ? "/admin/shops" : ordersPath}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 text-stone-800 text-xs font-semibold transition-colors"
                >
                  <span>
                    {role === "admin"
                      ? "Shop Approvals"
                      : role === "shopkeeper"
                      ? "Customer Orders"
                      : "View Orders"}
                  </span>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map((item) => {
            const visual = getTypePresentation(item.type, !item.isRead);
            const Icon = visual.icon;
            const destination = getDestination(item);
            const shortOrderId = item.orderId
              ? `#${String(item.orderId).slice(-6).toUpperCase()}`
              : null;

            return (
              <article
                key={item.id}
                className={cn(
                  "rounded-[24px] border-[1.5px] transition-all overflow-hidden",
                  !item.isRead
                    ? "bg-[#fffdf9] border-stone-300/95 shadow-[0_14px_32px_-22px_rgba(21,20,18,0.22)]"
                    : "bg-white border-stone-200/90 shadow-[0_8px_22px_-20px_rgba(24,24,27,0.12)]"
                )}
              >
                <div className="p-4 sm:p-5 flex items-start gap-3.5 sm:gap-4">
                  {/* Category Icon Medallion */}
                  <div
                    className={cn(
                      "w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                      visual.medallion
                    )}
                  >
                    <Icon size={19} />
                  </div>

                  {/* Content Body */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    {/* Metadata Header Row */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex items-center gap-2 text-[11px] font-semibold min-w-0">
                        <span className={cn("uppercase tracking-[0.1em]", visual.labelColor)}>
                          {visual.label}
                        </span>
                        {shortOrderId && (
                          <>
                            <span className="text-stone-300">·</span>
                            <span className="font-mono text-stone-600">{shortOrderId}</span>
                          </>
                        )}
                        {!item.isRead && (
                          <>
                            <span className="text-stone-300">·</span>
                            <span className="text-orange-600 font-semibold">New</span>
                          </>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 text-[11px] text-stone-400 tabular-nums shrink-0">
                        <Clock size={11} />
                        <span>{formatRelativeTime(item.createdAtSec)}</span>
                      </span>
                    </div>

                    {/* Title & Message */}
                    <h3
                      className={cn(
                        "text-base sm:text-[17px] leading-snug",
                        !item.isRead
                          ? "font-semibold text-stone-950"
                          : "font-medium text-stone-800"
                      )}
                      style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                    >
                      {item.title}
                    </h3>

                    <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                      {item.message}
                    </p>

                    {item.metaLabel && (
                      <p className="text-[11px] font-medium text-stone-500 pt-0.5">
                        {item.metaLabel}
                      </p>
                    )}
                  </div>
                </div>

                {/* Clean Symmetrical Footer Action Bar */}
                <div className="px-4 sm:px-5 py-3 bg-[#faf9f6] border-t border-stone-200/80 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {destination ? (
                      <Link
                        to={destination.to}
                        onClick={() => {
                          if (!item.isRead) markAsRead(item);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <span>{destination.label}</span>
                        <ArrowRight size={13} />
                      </Link>
                    ) : (
                      <span className="text-[11px] text-stone-400 font-medium">
                        VillageMart Alert
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {!item.isRead && (
                      <button
                        type="button"
                        onClick={() => markAsRead(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-stone-500 text-xs font-semibold text-stone-800 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Check size={13} className="text-orange-600" />
                        <span>Mark read</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeNotif(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium text-stone-500 hover:text-red-600 hover:bg-red-50/70 transition-colors whitespace-nowrap cursor-pointer"
                      aria-label="Remove notification"
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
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
