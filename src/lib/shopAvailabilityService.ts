import type { User } from "firebase/auth";
import { addDoc, collection, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "./firebase";

export type ProductAvailabilityState =
  | "available"
  | "shop_closed"
  | "out_of_stock"
  | "product_unavailable";

export const SHOP_DAILY_OPEN_LABEL = "7:00 AM";
export const SHOP_DAILY_CLOSE_LABEL = "9:30 PM";
export const SHOP_DAILY_HOURS_LABEL = "7:00 AM – 9:30 PM";
export const SHOP_TIMEZONE = "Asia/Kolkata";

const DAILY_OPEN_MINUTES = 7 * 60; // 7:00 AM (420)
const DAILY_CLOSE_MINUTES = 21 * 60 + 30; // 9:30 PM (1290)

export interface ShopAvailabilitySummary {
  isOpen: boolean;
  isClosed: boolean;
  statusLabel: "OPEN" | "CLOSED";
  dailyHoursLabel: string;
  isAutoScheduleClosed: boolean;
  closedReason: string;
  closedMessage: string;
  expectedReopenAt: string;
  expectedReopenLabel: string;
  statusUpdatedAt: string;
  statusUpdatedLabel: string;
}

export interface ProductAvailabilityResult {
  state: ProductAvailabilityState;
  purchasable: boolean;
  isShopClosed: boolean;
  isOutOfStock: boolean;
  isProductUnavailable: boolean;
  badgeText: string;
  shortMessage: string;
  buttonLabel: string;
}

export function getShopDailyScheduleInfo(now: Date = new Date()): {
  isWithinDailyHours: boolean;
  lastBoundaryMs: number;
  nextOpenLabel: string;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: SHOP_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);

    const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const year = get("year");
    const month = get("month");
    const day = get("day");
    const hour = Number(get("hour"));
    const minute = Number(get("minute"));
    const minutesOfDay = hour * 60 + minute;

    const todayOpenMs = Date.parse(`${year}-${month}-${day}T07:00:00+05:30`);
    const todayCloseMs = Date.parse(`${year}-${month}-${day}T21:30:00+05:30`);
    const yesterdayCloseMs = todayCloseMs - 24 * 60 * 60 * 1000;

    if (minutesOfDay >= DAILY_OPEN_MINUTES && minutesOfDay < DAILY_CLOSE_MINUTES) {
      return {
        isWithinDailyHours: true,
        lastBoundaryMs: todayOpenMs,
        nextOpenLabel: `Today at ${SHOP_DAILY_OPEN_LABEL}`,
      };
    }
    if (minutesOfDay >= DAILY_CLOSE_MINUTES) {
      return {
        isWithinDailyHours: false,
        lastBoundaryMs: todayCloseMs,
        nextOpenLabel: `Tomorrow at ${SHOP_DAILY_OPEN_LABEL}`,
      };
    }
    return {
      isWithinDailyHours: false,
      lastBoundaryMs: yesterdayCloseMs,
      nextOpenLabel: `Today at ${SHOP_DAILY_OPEN_LABEL}`,
    };
  } catch {
    return {
      isWithinDailyHours: true,
      lastBoundaryMs: 0,
      nextOpenLabel: `Daily at ${SHOP_DAILY_OPEN_LABEL}`,
    };
  }
}

function parseTimestampMs(raw: any): number | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof raw === "object" && typeof raw.seconds === "number") {
    return raw.seconds * 1000;
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.getTime();
  }
  return null;
}

export function isShopClosed(shop: any, now: Date = new Date()): boolean {
  if (!shop) return false;
  const schedule = getShopDailyScheduleInfo(now);
  const statusUpdatedMs = parseTimestampMs(shop.statusUpdatedAt);

  // If the shop owner clicked Close/Reopen after the most recent 7:00 AM or 9:30 PM boundary,
  // honor their immediate 1-click toggle for the current window.
  if (statusUpdatedMs !== null && statusUpdatedMs >= schedule.lastBoundaryMs) {
    return shop.isOpen === false;
  }

  // Legacy manually closed record without a statusUpdatedAt timestamp
  if (statusUpdatedMs === null && shop.isOpen === false) {
    return true;
  }

  // Otherwise follow everyday schedule automatically: OPEN 7:00 AM – 9:30 PM, CLOSED outside
  return !schedule.isWithinDailyHours;
}

export function formatShopTimestamp(isoOrTs: any): string {
  if (!isoOrTs) return "";
  try {
    let date: Date | null = null;
    if (typeof isoOrTs === "string") {
      const parsed = Date.parse(isoOrTs);
      if (Number.isFinite(parsed)) date = new Date(parsed);
    } else if (typeof isoOrTs === "object" && typeof isoOrTs.seconds === "number") {
      date = new Date(isoOrTs.seconds * 1000);
    } else if (isoOrTs instanceof Date) {
      date = isoOrTs;
    }
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function getShopAvailabilitySummary(
  shop: any,
  now: Date = new Date()
): ShopAvailabilitySummary {
  const schedule = getShopDailyScheduleInfo(now);
  const closed = isShopClosed(shop, now);
  const statusUpdatedMs = parseTimestampMs(shop?.statusUpdatedAt);
  const hasManualOverride =
    statusUpdatedMs !== null && statusUpdatedMs >= schedule.lastBoundaryMs;
  const isAutoScheduleClosed = closed && !hasManualOverride && !schedule.isWithinDailyHours;

  const closedReason = closed
    ? String(shop?.closedReason || "").trim()
    : "";
  const closedMessage = closed
    ? String(shop?.closedMessage || "").trim() ||
      (isAutoScheduleClosed
        ? `Shop hours are ${SHOP_DAILY_HOURS_LABEL} daily. Opens again ${schedule.nextOpenLabel.toLowerCase()}.`
        : "")
    : "";
  const expectedReopenAt = closed ? String(shop?.expectedReopenAt || "").trim() : "";
  const expectedReopenLabel = expectedReopenAt
    ? formatShopTimestamp(expectedReopenAt)
    : isAutoScheduleClosed
    ? schedule.nextOpenLabel
    : "";
  const statusUpdatedAt = String(shop?.statusUpdatedAt || "").trim();
  const statusUpdatedLabel = formatShopTimestamp(statusUpdatedAt || shop?.updatedAt);

  return {
    isOpen: !closed,
    isClosed: closed,
    statusLabel: closed ? "CLOSED" : "OPEN",
    dailyHoursLabel: SHOP_DAILY_HOURS_LABEL,
    isAutoScheduleClosed,
    closedReason,
    closedMessage,
    expectedReopenAt,
    expectedReopenLabel,
    statusUpdatedAt,
    statusUpdatedLabel,
  };
}

/**
 * Evaluates a product's availability while strictly separating:
 * 1. SHOP CLOSED (entire shop not accepting new orders)
 * 2. PRODUCT UNAVAILABLE (individual product explicitly disabled/inactive)
 * 3. OUT OF STOCK (individual product inventoryCount <= 0)
 * 4. AVAILABLE
 */
export function evaluateProductAvailability(
  product: any,
  shop?: any
): ProductAvailabilityResult {
  const shopClosed = isShopClosed(shop);
  const explicitlyInactive =
    product?.isActive === false ||
    product?.available === false ||
    String(product?.status || "").toLowerCase() === "inactive";
  const outOfStock = (product?.inventoryCount ?? 1) <= 0;

  if (shopClosed) {
    return {
      state: "shop_closed",
      purchasable: false,
      isShopClosed: true,
      isOutOfStock: outOfStock,
      isProductUnavailable: explicitlyInactive,
      badgeText: "SHOP CLOSED",
      shortMessage: "Shop currently closed",
      buttonLabel: "Shop Closed",
    };
  }

  if (explicitlyInactive) {
    return {
      state: "product_unavailable",
      purchasable: false,
      isShopClosed: false,
      isOutOfStock: outOfStock,
      isProductUnavailable: true,
      badgeText: "UNAVAILABLE",
      shortMessage: "Product unavailable",
      buttonLabel: "Unavailable",
    };
  }

  if (outOfStock) {
    return {
      state: "out_of_stock",
      purchasable: false,
      isShopClosed: false,
      isOutOfStock: true,
      isProductUnavailable: false,
      badgeText: "OUT OF STOCK",
      shortMessage: "Out of stock",
      buttonLabel: "Out of Stock",
    };
  }

  return {
    state: "available",
    purchasable: true,
    isShopClosed: false,
    isOutOfStock: false,
    isProductUnavailable: false,
    badgeText: "",
    shortMessage: "Free local delivery",
    buttonLabel: "Add",
  };
}

export interface UpdateShopAvailabilityPayload {
  shopId: string;
  isOpen: boolean;
  closedReason?: string;
  closedMessage?: string;
  expectedReopenAt?: string;
}

export interface ValidatedShopStatusResponse {
  ok: boolean;
  shopId: string;
  shopName: string;
  isOpen: boolean;
  closedReason: string;
  closedMessage: string;
  expectedReopenAt: string;
  statusUpdatedAt: string;
}

/**
 * Validates Shop Owner authorization, ownership (IDOR protection), and inputs on the backend,
 * then updates `shops/{shopId}` and records an immutable audit log entry.
 */
export async function updateShopAvailabilityStatus(
  user: User,
  payload: UpdateShopAvailabilityPayload
): Promise<ValidatedShopStatusResponse> {
  const idToken = await user.getIdToken();
  const resp = await fetch("/api/shopkeeper/shop-status", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Could not update shop availability.");
  }

  await updateDoc(doc(db, "shops", data.shopId), {
    isOpen: data.isOpen,
    closedReason: data.closedReason,
    closedMessage: data.closedMessage,
    expectedReopenAt: data.expectedReopenAt,
    statusUpdatedAt: data.statusUpdatedAt,
    updatedAt: serverTimestamp(),
  });

  // Immutable audit trail entry (best-effort; never blocks shop status save)
  try {
    await addDoc(collection(db, "auditLogs"), {
      actorId: user.uid,
      actorRole: "shopkeeper",
      actorEmail: String(user.email || "").slice(0, 200),
      action: data.isOpen ? "shop_reopened" : "shop_closed",
      targetType: "shop",
      targetId: data.shopId,
      shopId: data.shopId,
      reason: data.isOpen
        ? "Shop owner reopened shop for new orders"
        : data.closedReason || "Shop owner temporarily closed shop",
      metadata: JSON.stringify({
        isOpen: data.isOpen,
        expectedReopenAt: data.expectedReopenAt || "",
        closedMessage: data.closedMessage || "",
        statusUpdatedAt: data.statusUpdatedAt,
      }).slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log fallback
  }

  return data as ValidatedShopStatusResponse;
}

export interface ServerShopAvailabilityItem {
  shopId: string;
  shopName: string;
  isOpen: boolean;
  closedReason: string;
  closedMessage: string;
  expectedReopenAt: string;
  statusUpdatedAt: string;
}

/**
 * Authoritative backend shop status check (bypasses any stale client state).
 * Used before adding to cart, adding combos to cart, and opening checkout.
 */
export async function checkShopAvailabilityApi(
  user: User,
  shopIds: string[]
): Promise<Record<string, ServerShopAvailabilityItem>> {
  const uniqueIds = Array.from(
    new Set(shopIds.map((id) => String(id || "").trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return {};

  const idToken = await user.getIdToken();
  const resp = await fetch("/api/shops/check-availability", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ shopIds: uniqueIds }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok || !data?.shops) {
    throw new Error(data?.error || "Could not verify shop availability.");
  }
  return data.shops as Record<string, ServerShopAvailabilityItem>;
}
