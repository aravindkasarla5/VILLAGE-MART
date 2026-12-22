export interface OrderTimestampParts {
  seconds: number;
  nanoseconds: number;
  isMissing: boolean;
}

const MISSING_TS: OrderTimestampParts = {
  seconds: Number.MAX_SAFE_INTEGER,
  nanoseconds: 0,
  isMissing: true,
};

/**
 * Extracts authoritative server timestamp parts (seconds + nanoseconds) from an order's
 * existing `createdAt` field. Never uses browser/device current time.
 * Missing or unresolved timestamps sort after all confirmed orders so they can never
 * jump ahead of older orders at queue Position #1.
 */
export function getOrderTimestampParts(order: any): OrderTimestampParts {
  const ts = order?.createdAt;
  if (ts === null || ts === undefined) return MISSING_TS;

  if (typeof ts === "object") {
    if (typeof ts.seconds === "number" && Number.isFinite(ts.seconds)) {
      const nanos =
        typeof ts.nanoseconds === "number" && Number.isFinite(ts.nanoseconds)
          ? ts.nanoseconds
          : 0;
      return { seconds: ts.seconds, nanoseconds: nanos, isMissing: false };
    }
    if (typeof ts._seconds === "number" && Number.isFinite(ts._seconds)) {
      const nanos =
        typeof ts._nanoseconds === "number" && Number.isFinite(ts._nanoseconds)
          ? ts._nanoseconds
          : 0;
      return { seconds: ts._seconds, nanoseconds: nanos, isMissing: false };
    }
    if (typeof ts.toMillis === "function") {
      const ms = ts.toMillis();
      if (typeof ms === "number" && Number.isFinite(ms)) {
        const seconds = Math.floor(ms / 1000);
        const nanoseconds = Math.round((ms - seconds * 1000) * 1_000_000);
        return { seconds, nanoseconds, isMissing: false };
      }
    }
    if (ts instanceof Date) {
      const ms = ts.getTime();
      if (Number.isFinite(ms)) {
        const seconds = Math.floor(ms / 1000);
        const nanoseconds = Math.round((ms - seconds * 1000) * 1_000_000);
        return { seconds, nanoseconds, isMissing: false };
      }
    }
  }

  if (typeof ts === "number" && Number.isFinite(ts)) {
    const seconds = Math.floor(ts / 1000);
    const nanoseconds = Math.round((ts - seconds * 1000) * 1_000_000);
    return { seconds, nanoseconds, isMissing: false };
  }

  if (typeof ts === "string" && ts.trim()) {
    const ms = Date.parse(ts);
    if (Number.isFinite(ms)) {
      const seconds = Math.floor(ms / 1000);
      const nanoseconds = Math.round((ms - seconds * 1000) * 1_000_000);
      return { seconds, nanoseconds, isMissing: false };
    }
  }

  return MISSING_TS;
}

/**
 * Strict chronological FIFO comparator:
 * 1. Original server `createdAt.seconds` ascending (oldest first)
 * 2. Original server `createdAt.nanoseconds` ascending (sub-second precision)
 * 3. Optional numeric `creationSequence` ascending if ever present
 * 4. Deterministic unique order document `id` lexicographic order
 */
export function compareOrdersFIFO(a: any, b: any): number {
  const ta = getOrderTimestampParts(a);
  const tb = getOrderTimestampParts(b);

  if (ta.seconds !== tb.seconds) return ta.seconds - tb.seconds;
  if (ta.nanoseconds !== tb.nanoseconds) return ta.nanoseconds - tb.nanoseconds;

  const seqA = typeof a?.creationSequence === "number" && Number.isFinite(a.creationSequence) ? a.creationSequence : null;
  const seqB = typeof b?.creationSequence === "number" && Number.isFinite(b.creationSequence) ? b.creationSequence : null;
  if (seqA !== null && seqB !== null && seqA !== seqB) return seqA - seqB;

  const idA = String(a?.id || "");
  const idB = String(b?.id || "");
  if (idA < idB) return -1;
  if (idA > idB) return 1;
  return 0;
}

/**
 * Returns true when an order belongs in the active fulfillment queue.
 * Delivered, cancelled, and rejected orders stay in order history instead.
 */
export function isActiveQueueOrder(order: any): boolean {
  const status = String(order?.status || "");
  return status !== "delivered" && status !== "cancelled" && status !== "rejected";
}

/**
 * Deduplicates orders by unique Firestore document ID to prevent duplicate cards.
 */
export function dedupeOrdersById<T extends { id?: string }>(orders: T[]): T[] {
  const map = new Map<string, T>();
  for (const order of orders) {
    const id = String(order?.id || "").trim();
    if (!id) continue;
    map.set(id, order);
  }
  return Array.from(map.values());
}

/**
 * Builds the complete shop-isolated FIFO queue state from raw Firestore order docs.
 * Queue positions (#1, #2, #3...) are assigned strictly across active orders by their
 * immutable creation timestamp so status changes never alter an order's queue position.
 */
export function buildOrderQueue<T extends { id?: string; shopId?: string; status?: string; createdAt?: any }>(
  orders: T[],
  expectedShopId?: string
): {
  fifoOrders: T[];
  activeOrders: T[];
  historyOrders: T[];
  orderedForAllTab: T[];
  queuePositionMap: Map<string, number>;
  nextOrderId: string | null;
} {
  const scoped = expectedShopId
    ? orders.filter((o) => String(o?.shopId || "") === expectedShopId)
    : orders;

  const fifoOrders = dedupeOrdersById(scoped).sort(compareOrdersFIFO);
  const activeOrders: T[] = [];
  const historyOrders: T[] = [];
  const queuePositionMap = new Map<string, number>();

  for (const order of fifoOrders) {
    if (isActiveQueueOrder(order)) {
      activeOrders.push(order);
      queuePositionMap.set(String(order.id), activeOrders.length);
    } else {
      historyOrders.push(order);
    }
  }

  return {
    fifoOrders,
    activeOrders,
    historyOrders,
    orderedForAllTab: [...activeOrders, ...historyOrders],
    queuePositionMap,
    nextOrderId: activeOrders.length > 0 ? String(activeOrders[0].id) : null,
  };
}
