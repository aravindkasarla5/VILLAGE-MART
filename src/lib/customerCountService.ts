import type { User } from "firebase/auth";
import {
  collection,
  doc,
  getCountFromServer,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { db } from "./firebase";

const METRIC_COLLECTION = "platformMetrics";
const METRIC_DOC_ID = "registeredCustomers";
const MARKER_COLLECTION = "registeredCustomerMarkers";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Atomically increments the platform-wide registered customer count exactly once per unique
 * customer UID using a zero-PII idempotency marker (`registeredCustomerMarkers/{uid}`).
 *
 * Safe against:
 * - Duplicate calls or repeated registration requests
 * - Existing customer logins
 * - Simultaneous registrations (Firestore transaction retries)
 * - Transient network failures (one automatic retry)
 */
export async function registerCustomerCountOnce(user: User): Promise<boolean> {
  if (!user?.uid) return false;

  const markerRef = doc(db, MARKER_COLLECTION, user.uid);
  const metricRef = doc(db, METRIC_COLLECTION, METRIC_DOC_ID);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await runTransaction(db, async (tx) => {
        const [markerSnap, metricSnap] = await Promise.all([
          tx.get(markerRef),
          tx.get(metricRef),
        ]);

        if (markerSnap.exists()) {
          // Already counted once — idempotent no-op.
          return;
        }

        const currentTotal = metricSnap.exists()
          ? Math.max(0, Math.floor(Number(metricSnap.data()?.totalCustomers || 0)))
          : 0;

        tx.set(markerRef, {
          active: true,
          countedAt: serverTimestamp(),
        });

        tx.set(metricRef, {
          totalCustomers: currentTotal + 1,
          updatedAt: serverTimestamp(),
        });
      });
      return true;
    } catch (err: any) {
      const code = String(err?.code || "");
      // Do not retry permanent permission or non-customer errors.
      if (code === "permission-denied" || code === "unauthenticated") {
        return false;
      }
      if (attempt === 0) {
        await sleep(400);
        continue;
      }
      return false;
    }
  }
  return false;
}

/**
 * Fetches the authoritative server-aggregated active customer count when server credentials
 * are configured (returns null when server instructs client to use the live metric document).
 */
export async function fetchServerRegisteredCustomersCount(
  user: User
): Promise<{ count: number | null; source: "server" | "fallback" }> {
  try {
    const idToken = await user.getIdToken();
    const resp = await fetch("/api/shopkeeper/registered-customers-count", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    if (!resp.ok) {
      return { count: null, source: "fallback" };
    }
    const json = (await resp.json().catch(() => null)) as
      | { ok?: boolean; count?: number | null; source?: string }
      | null;
    if (
      json?.ok &&
      typeof json.count === "number" &&
      Number.isFinite(json.count) &&
      json.count >= 0
    ) {
      return { count: Math.floor(json.count), source: "server" };
    }
    return { count: null, source: "fallback" };
  } catch {
    return { count: null, source: "fallback" };
  }
}

/**
 * Silent admin-only reconciliation using Firestore aggregation queries (2 lightweight index reads).
 * Keeps platformMetrics/registeredCustomers exact for pre-existing customers, deletions, blocks,
 * and role changes without exposing any customer PII or adding UI to the Admin Dashboard.
 */
export async function reconcileRegisteredCustomersCountAsAdmin(): Promise<number | null> {
  try {
    const usersCol = collection(db, "users");
    const [totalSnap, blockedSnap] = await Promise.all([
      getCountFromServer(query(usersCol, where("role", "==", "customer"))),
      getCountFromServer(
        query(usersCol, where("role", "==", "customer"), where("isBlocked", "==", true))
      ),
    ]);
    const total = Number(totalSnap.data().count || 0);
    const blocked = Number(blockedSnap.data().count || 0);
    const activeCount = Math.max(0, Math.floor(total - blocked));

    const metricRef = doc(db, METRIC_COLLECTION, METRIC_DOC_ID);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(metricRef);
      if (snap.exists() && Number(snap.data()?.totalCustomers) === activeCount) {
        return;
      }
      tx.set(metricRef, {
        totalCustomers: activeCount,
        updatedAt: serverTimestamp(),
      });
    });

    return activeCount;
  } catch {
    return null;
  }
}

/**
 * Adjusts the aggregate count atomically when an admin blocks/unblocks a customer
 * or changes a user's role to/from "customer".
 */
export async function adjustRegisteredCustomersCountAsAdmin(delta: 1 | -1): Promise<void> {
  try {
    const metricRef = doc(db, METRIC_COLLECTION, METRIC_DOC_ID);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(metricRef);
      const current = snap.exists()
        ? Math.max(0, Math.floor(Number(snap.data()?.totalCustomers || 0)))
        : 0;
      const next = Math.max(0, current + delta);
      tx.set(metricRef, {
        totalCustomers: next,
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-blocking; next admin reconciliation corrects any drift.
  }
}
