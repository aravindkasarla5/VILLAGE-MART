import type { User } from "firebase/auth";
import { addDoc, collection, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "./firebase";

export type ProductAvailabilityState =
  | "available"
  | "shop_closed"
  | "out_of_stock"
  | "product_unavailable";

export interface ShopAvailabilitySummary {
  isOpen: boolean;
  isClosed: boolean;
  statusLabel: "OPEN" | "CLOSED";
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

export function isShopClosed(shop: any): boolean {
  return Boolean(shop && shop.isOpen === false);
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

export function getShopAvailabilitySummary(shop: any): ShopAvailabilitySummary {
  const closed = isShopClosed(shop);
  const closedReason = closed ? String(shop?.closedReason || "").trim() : "";
  const closedMessage = closed ? String(shop?.closedMessage || "").trim() : "";
  const expectedReopenAt = closed ? String(shop?.expectedReopenAt || "").trim() : "";
  const expectedReopenLabel = expectedReopenAt ? formatShopTimestamp(expectedReopenAt) : "";
  const statusUpdatedAt = String(shop?.statusUpdatedAt || "").trim();
  const statusUpdatedLabel = formatShopTimestamp(statusUpdatedAt || shop?.updatedAt);

  return {
    isOpen: !closed,
    isClosed: closed,
    statusLabel: closed ? "CLOSED" : "OPEN",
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
