import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Bell, CreditCard, ShoppingBag, Store, X } from "lucide-react";
import { db } from "../lib/firebase";
import { useAuth } from "../lib/AuthContext";
import {
  playNotificationChime,
  readNotificationPrefs,
  triggerNotificationVibrate,
} from "../lib/notificationMeta";
import {
  getBrowserNotificationPermission,
  getFirebaseVapidKey,
  isPushPausedByUser,
  registerCurrentDevicePush,
  showNativeBrowserNotification,
  subscribeForegroundPushMessages,
} from "../lib/pushNotificationService";

interface LiveBannerItem {
  id: string;
  firestoreId?: string;
  title: string;
  body: string;
  type: "order" | "payment" | "shop" | "system";
  targetUrl: string;
  actionLabel: string;
}

function resolveNotificationRoute(
  role: string | null,
  type: string,
  orderId?: string,
  title?: string
): { url: string; label: string } {
  const cleanOrderId = typeof orderId === "string" && orderId.trim() ? orderId.trim() : "";
  const orderQuery = cleanOrderId ? `?orderId=${encodeURIComponent(cleanOrderId)}` : "";
  const t = String(title || "").toLowerCase();

  if (t.includes("ticket") || t.includes("support")) {
    if (role === "admin") return { url: "/admin/support", label: "Open Ticket" };
    if (role === "shopkeeper") return { url: "/shopkeeper/support", label: "Open Ticket" };
    return { url: "/customer/support", label: "Open Ticket" };
  }

  if (
    role !== "admin" &&
    role !== "shopkeeper" &&
    (t.includes("wallet") || t.includes("referral") || t.includes("welcome bonus"))
  ) {
    return { url: "/customer/referrals", label: "Open Wallet" };
  }

  if (role === "shopkeeper" && (t.includes("low stock") || t.includes("out of stock"))) {
    return { url: "/shopkeeper/products", label: "Restock" };
  }

  if (role === "admin") {
    if (t.includes("new customer")) return { url: "/admin", label: "View Users" };
    if (type === "shop") return { url: "/admin/shops", label: "Review Shop" };
    if (type === "payment") return { url: "/admin/payments", label: "View Ledger" };
    if (type === "order") return { url: "/admin/analytics", label: "View Analytics" };
    return { url: "/admin/notifications", label: "Open Alerts" };
  }
  if (role === "shopkeeper") {
    if (type === "payment") return { url: `/shopkeeper/payments`, label: "Review Payment" };
    if (type === "shop") return { url: "/shopkeeper/profile", label: "Shop Profile" };
    if (cleanOrderId || type === "order") {
      return { url: `/shopkeeper/orders${orderQuery}`, label: "Manage Order" };
    }
    return { url: "/shopkeeper/notifications", label: "Open Alerts" };
  }
  if (type === "payment") return { url: "/customer/payments", label: "View Receipt" };
  if (cleanOrderId || type === "order") {
    return { url: `/customer/orders${orderQuery}`, label: "Track Order" };
  }
  return { url: "/customer/notifications", label: "View Alert" };
}

/**
 * Real-time notification runtime bridge for VillageMart:
 * 1. Silently refreshes FCM registration when permission was already granted.
 * 2. Subscribes to live Firestore `notifications` deltas (skipping initial historical load)
 *    so customers, shopkeepers, and admins immediately receive:
 *      - Synthesized chime sound (respecting user preference)
 *      - Mobile vibration
 *      - Interactive floating live alert card with direct deep-link action
 *      - Native OS/browser notifications when browser permission is granted
 * 3. Deduplicates foreground FCM messages against Firestore notifications.
 * 4. Handles notification-click navigation from firebase-messaging-sw.js.
 */
export default function PushNotificationBridge() {
  const { user, role, loading } = useAuth();
  const navigate = useNavigate();
  const seenKeysRef = useRef<Set<string>>(new Set());
  const initialSnapshotDoneRef = useRef<boolean>(false);
  const [liveBanners, setLiveBanners] = useState<LiveBannerItem[]>([]);

  const dismissBanner = useCallback((id: string) => {
    setLiveBanners((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushLiveAlert = useCallback(
    (params: {
      dedupeKey: string;
      nativeTag?: string;
      firestoreId?: string;
      title: string;
      body: string;
      type: "order" | "payment" | "shop" | "system";
      orderId?: string;
      explicitUrl?: string;
      fromFcm?: boolean;
    }) => {
      if (!user) return;
      if (params.dedupeKey) {
        if (seenKeysRef.current.has(params.dedupeKey)) return;
        seenKeysRef.current.add(params.dedupeKey);
        if (seenKeysRef.current.size > 250) {
          seenKeysRef.current.clear();
        }
      }

      const prefs = readNotificationPrefs(user.uid);
      const isUrgent =
        (role === "shopkeeper" && (params.type === "order" || params.type === "payment")) ||
        /new\s+.*order|payment\s+proof|suspicious\s+payment|escalated/i.test(params.title);

      if (prefs.soundEnabled) {
        playNotificationChime(isUrgent ? "urgent" : "default");
      }
      triggerNotificationVibrate(isUrgent);

      const resolved = resolveNotificationRoute(role, params.type, params.orderId, params.title);
      const targetUrl =
        params.explicitUrl &&
        params.explicitUrl.startsWith("/") &&
        !params.explicitUrl.startsWith("//")
          ? params.explicitUrl
          : resolved.url;

      const bannerId = `${params.dedupeKey}_${Date.now()}`;
      setLiveBanners((prev) => [
        ...prev.slice(-2),
        {
          id: bannerId,
          firestoreId: params.firestoreId,
          title: params.title,
          body: params.body,
          type: params.type,
          targetUrl,
          actionLabel: resolved.label,
        },
      ]);

      window.setTimeout(() => {
        setLiveBanners((prev) => prev.filter((item) => item.id !== bannerId));
      }, 6500);

      // Fire native OS/browser notification if permission granted & not paused.
      // Use the raw FCM eventId as tag so OS collapses any duplicate with firebase-messaging-sw.js.
      const tabHidden = typeof document !== "undefined" && document.visibilityState !== "visible";
      const canShowNative =
        prefs.browserAlertsEnabled &&
        !isPushPausedByUser(user.uid) &&
        getBrowserNotificationPermission() === "granted";

      if (canShowNative && (tabHidden || isUrgent || !params.fromFcm)) {
        void showNativeBrowserNotification({
          title: params.title,
          body: params.body || "Tap to open VillageMart.",
          url: targetUrl,
          tag: params.nativeTag || params.dedupeKey || bannerId,
          orderId: params.orderId,
          urgent: isUrgent,
        });
      }
    },
    [user, role]
  );

  // 1. Silent registration refresh when user is signed in AND already granted permission
  useEffect(() => {
    if (loading || !user) return;
    if (getBrowserNotificationPermission() !== "granted") return;
    if (isPushPausedByUser(user.uid)) return;
    if (!getFirebaseVapidKey()) return;

    void registerCurrentDevicePush(user, { requestPermissionIfDefault: false });
  }, [user?.uid, loading]);

  // 2. Real-time Firestore notification delta stream (triggers chime + live banner + OS notification)
  useEffect(() => {
    if (!user) {
      initialSnapshotDoneRef.current = false;
      seenKeysRef.current.clear();
      setLiveBanners([]);
      return;
    }

    initialSnapshotDoneRef.current = false;
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      limit(150)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!initialSnapshotDoneRef.current) {
          snap.docs.forEach((d) => {
            seenKeysRef.current.add(`fs_${d.id}`);
          });
          initialSnapshotDoneRef.current = true;
          return;
        }

        snap.docChanges().forEach((change) => {
          if (change.type !== "added") return;
          const docId = change.doc.id;
          const data = change.doc.data() as any;
          if (data?.isRead === true) return;

          const dedupeKey = `fs_${docId}`;
          const notifType = (
            ["order", "payment", "shop", "system"].includes(data?.type)
              ? data.type
              : "system"
          ) as "order" | "payment" | "shop" | "system";

          pushLiveAlert({
            dedupeKey,
            firestoreId: docId,
            title: String(data?.title || "VillageMart Update"),
            body: String(data?.message || ""),
            type: notifType,
            orderId: typeof data?.orderId === "string" ? data.orderId : undefined,
            fromFcm: false,
          });
        });
      },
      () => {
        // Non-fatal listener fallback
      }
    );

    return unsub;
  }, [user?.uid, pushLiveAlert]);

  // 3. Foreground FCM listener (deduplicated against live Firestore events)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void subscribeForegroundPushMessages((payload) => {
      if (!active) return;
      const data = payload?.data || {};
      const notif = payload?.notification || {};
      const eventId =
        (typeof data.eventId === "string" && data.eventId.trim()) ||
        `${data.orderId || ""}:${data.eventType || ""}`;

      const title =
        (typeof data.title === "string" && data.title.trim()) ||
        (typeof notif.title === "string" && notif.title.trim()) ||
        "VillageMart Update";
      const body =
        (typeof data.body === "string" && data.body.trim()) ||
        (typeof notif.body === "string" && notif.body.trim()) ||
        "";

      const eventType = String(data.eventType || "");
      const mappedType: "order" | "payment" | "shop" | "system" =
        eventType.includes("payment") ||
        eventType.includes("wallet") ||
        eventType.includes("referral")
          ? "payment"
          : eventType.includes("shop_approval") ||
            eventType.includes("low_stock") ||
            eventType.includes("out_of_stock")
          ? "shop"
          : eventType.includes("support") || eventType.includes("new_user")
          ? "system"
          : "order";

      pushLiveAlert({
        dedupeKey: eventId ? `fcm_${eventId}` : `fcm_${Date.now()}`,
        nativeTag: eventId || undefined,
        title,
        body,
        type: mappedType,
        orderId: typeof data.orderId === "string" ? data.orderId : undefined,
        explicitUrl: typeof data.url === "string" ? data.url : undefined,
        fromFcm: true,
      });
    }).then((unsub) => {
      if (!active) {
        unsub?.();
      } else {
        unsubscribe = unsub;
      }
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [user?.uid, pushLiveAlert]);

  // 4. Service Worker & Local Native Notification click deep-link listener
  useEffect(() => {
    const isSafeRelativePath = (raw: string) =>
      raw.startsWith("/") &&
      !raw.startsWith("//") &&
      !raw.includes("\\") &&
      !/[\u0000-\u001F\u007F]/.test(raw);

    const onLocalNav = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string }>).detail;
      const rawUrl = typeof detail?.url === "string" ? detail.url.trim() : "";
      if (!isSafeRelativePath(rawUrl)) return;
      navigate(rawUrl);
    };
    window.addEventListener("vm-push-local-navigate", onLocalNav);

    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return () => {
        window.removeEventListener("vm-push-local-navigate", onLocalNav);
      };
    }

    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.type !== "VILLAGEMART_PUSH_NAVIGATE") return;
      const rawUrl = typeof msg.url === "string" ? msg.url.trim() : "";
      if (!isSafeRelativePath(rawUrl)) return;
      navigate(rawUrl);
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => {
      window.removeEventListener("vm-push-local-navigate", onLocalNav);
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    };
  }, [navigate]);

  const handleOpenBanner = async (item: LiveBannerItem) => {
    dismissBanner(item.id);
    if (item.firestoreId) {
      try {
        await updateDoc(doc(db, "notifications", item.firestoreId), { isRead: true });
      } catch {
        // Non-blocking
      }
    }
    navigate(item.targetUrl);
  };

  if (liveBanners.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-20 right-4 z-[210] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      <AnimatePresence>
        {liveBanners.map((item) => {
          const Icon =
            item.type === "payment"
              ? CreditCard
              : item.type === "shop"
              ? Store
              : item.type === "order"
              ? ShoppingBag
              : Bell;
          return (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto rounded-2xl bg-[#151412] text-white border border-amber-300/25 shadow-[0_18px_40px_-14px_rgba(21,20,18,0.65)] p-3.5 flex items-start gap-3"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-300/15 text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                <Icon size={17} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-white leading-snug line-clamp-1">
                  {item.title}
                </p>
                {item.body && (
                  <p className="text-xs text-stone-300 leading-relaxed mt-0.5 line-clamp-2">
                    {item.body}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenBanner(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 hover:bg-amber-200 text-[#151412] text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissBanner(item.id)}
                    className="text-[11px] text-stone-400 hover:text-white transition-colors cursor-pointer px-1.5 py-1"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissBanner(item.id)}
                className="text-stone-400 hover:text-white p-1 shrink-0 cursor-pointer"
                aria-label="Close live notification"
              >
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
