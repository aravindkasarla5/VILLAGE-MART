import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
  type Messaging,
} from "firebase/messaging";
import { app, db } from "./firebase";

const LOCAL_DEVICE_STATE_KEY = "vm_fcm_device_state_v1";
const LOCAL_USER_PAUSED_KEY = "vm_fcm_user_paused_v1";
const POST_LOGIN_REDIRECT_KEY = "vm_post_login_redirect";

export interface StoredDevicePushState {
  userId: string;
  deviceId: string;
  token: string;
  tokenHash: string;
  registeredAt: string;
}

export interface PushReadinessInfo {
  browserSupported: boolean;
  permission: NotificationPermission | "unsupported";
  vapidConfigured: boolean;
  serverConfigured: boolean | null;
  isStandalone: boolean;
  isIOS: boolean;
  isPausedByUser: boolean;
  activeDeviceId: string | null;
}

export interface EnablePushResult {
  ok: boolean;
  mode?: "fcm_cloud" | "browser_instant";
  deviceId?: string;
  permission?: NotificationPermission | "unsupported";
  code?:
    | "UNSUPPORTED"
    | "PERMISSION_DENIED"
    | "PERMISSION_DISMISSED"
    | "MISSING_VAPID_KEY"
    | "SW_REGISTRATION_FAILED"
    | "TOKEN_FETCH_FAILED"
    | "SERVER_REGISTER_FAILED";
  message: string;
}

let cachedMessaging: Messaging | null = null;
let cachedSwRegistration: ServiceWorkerRegistration | null = null;

export function getFirebaseVapidKey(): string {
  const key = ((import.meta as any).env?.VITE_FIREBASE_VAPID_KEY as string | undefined) || "";
  return key.trim();
}

export function readStoredDevicePushState(): StoredDevicePushState | null {
  try {
    const raw = localStorage.getItem(LOCAL_DEVICE_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDevicePushState>;
    if (
      typeof parsed.userId === "string" &&
      typeof parsed.deviceId === "string" &&
      typeof parsed.token === "string" &&
      typeof parsed.tokenHash === "string"
    ) {
      return {
        userId: parsed.userId,
        deviceId: parsed.deviceId,
        token: parsed.token,
        tokenHash: parsed.tokenHash,
        registeredAt: typeof parsed.registeredAt === "string" ? parsed.registeredAt : "",
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredDevicePushState(state: StoredDevicePushState | null): void {
  try {
    if (!state) {
      localStorage.removeItem(LOCAL_DEVICE_STATE_KEY);
    } else {
      localStorage.setItem(LOCAL_DEVICE_STATE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isPushPausedByUser(userId?: string): boolean {
  if (!userId) return false;
  try {
    return localStorage.getItem(`${LOCAL_USER_PAUSED_KEY}:${userId}`) === "1";
  } catch {
    return false;
  }
}

export function setPushPausedByUser(userId: string, paused: boolean): void {
  try {
    if (paused) {
      localStorage.setItem(`${LOCAL_USER_PAUSED_KEY}:${userId}`, "1");
    } else {
      localStorage.removeItem(`${LOCAL_USER_PAUSED_KEY}:${userId}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export function savePostLoginRedirect(pathWithQuery: string): void {
  try {
    if (
      typeof pathWithQuery === "string" &&
      pathWithQuery.startsWith("/") &&
      !pathWithQuery.startsWith("//") &&
      (pathWithQuery.startsWith("/customer") ||
        pathWithQuery.startsWith("/shopkeeper") ||
        pathWithQuery.startsWith("/admin"))
    ) {
      sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, pathWithQuery);
    }
  } catch {
    // Ignore storage errors
  }
}

export function consumePostLoginRedirect(): string | null {
  try {
    const val = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    if (
      val &&
      val.startsWith("/") &&
      !val.startsWith("//") &&
      (val.startsWith("/customer") ||
        val.startsWith("/shopkeeper") ||
        val.startsWith("/admin"))
    ) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function detectClientPlatform(): string {
  if (typeof navigator === "undefined") return "web";
  const ua = navigator.userAgent || "";
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    (navigator as any).standalone === true;
  if (/Android/i.test(ua)) return isStandalone ? "android-pwa" : "android-web";
  if (/iPhone|iPad|iPod/i.test(ua)) return isStandalone ? "ios-pwa" : "ios-web";
  return isStandalone ? "desktop-pwa" : "desktop-web";
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    (navigator as any).standalone === true
  );
}

export function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

export function getBrowserNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export async function isPushEnvironmentSupported(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }
  // Browser native notifications work even when FCM PushManager isn't available;
  // full background FCM additionally uses ServiceWorker + PushManager.
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return true;
  }
  try {
    await isSupported();
    return true;
  } catch {
    return true;
  }
}

export async function isCloudFcmSupported(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return false;
  }
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

/**
 * Displays a genuine native OS / device notification using the active Service Worker
 * (best for mobile Android & desktop click-to-open) with direct Notification API fallback.
 */
export async function showNativeBrowserNotification(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  orderId?: string;
  urgent?: boolean;
}): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const targetUrl =
    typeof params.url === "string" && params.url.startsWith("/") && !params.url.startsWith("//")
      ? params.url
      : "/";
  const tag = params.tag || `vm-live-${Date.now()}`;

  try {
    if ("serviceWorker" in navigator) {
      const reg = (await ensureMessagingServiceWorker()) || (await navigator.serviceWorker.getRegistration("/"));
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(params.title, {
          body: params.body,
          icon: "/pwa-192x192.png",
          badge: "/pwa-192x192.png",
          tag,
          requireInteraction: Boolean(params.urgent),
          data: {
            url: targetUrl,
            orderId: params.orderId || "",
            eventId: tag,
            eventType: params.urgent ? "order_created" : "order_update",
          },
        });
        return true;
      }
    }
  } catch {
    // Fall through to standard Notification constructor
  }

  try {
    const notif = new Notification(params.title, {
      body: params.body,
      icon: "/pwa-192x192.png",
      tag,
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (targetUrl && targetUrl !== window.location.pathname) {
          window.dispatchEvent(
            new CustomEvent("vm-push-local-navigate", { detail: { url: targetUrl } })
          );
        }
      } finally {
        notif.close();
      }
    };
    return true;
  } catch {
    return false;
  }
}

async function getMessagingInstance(): Promise<Messaging | null> {
  if (cachedMessaging) return cachedMessaging;
  const supported = await isCloudFcmSupported();
  if (!supported) return null;
  try {
    cachedMessaging = getMessaging(app);
    return cachedMessaging;
  } catch {
    return null;
  }
}

export async function ensureMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  if (cachedSwRegistration && cachedSwRegistration.active) {
    return cachedSwRegistration;
  }
  try {
    const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    cachedSwRegistration = reg;
    return reg;
  } catch {
    return null;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const enc = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function fetchPushServerConfigStatus(): Promise<{
  serverConfigured: boolean;
  projectId: string;
} | null> {
  try {
    const resp = await fetch("/api/push/config-status");
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      ok?: boolean;
      serverConfigured?: boolean;
      projectId?: string;
    };
    return {
      serverConfigured: Boolean(data.serverConfigured),
      projectId: String(data.projectId || ""),
    };
  } catch {
    return null;
  }
}

/**
 * Registers the current browser/phone for genuine Firebase Cloud Messaging push alerts.
 * IMPORTANT: Only call with `requestPermissionIfDefault: true` inside an explicit user click handler!
 */
export async function registerCurrentDevicePush(
  user: User,
  options: { requestPermissionIfDefault?: boolean } = {}
): Promise<EnablePushResult> {
  const supported = await isPushEnvironmentSupported();
  if (!supported) {
    return {
      ok: false,
      code: "UNSUPPORTED",
      permission: "unsupported",
      message: isIOSDevice() && !isStandalonePwa()
        ? "On iPhone/iPad, tap Share → Add to Home Screen first to enable mobile push notifications."
        : "This browser does not support Web Push notifications. Please use Chrome on Android or desktop.",
    };
  }

  let permission = Notification.permission;
  if (permission === "default" && options.requestPermissionIfDefault) {
    try {
      permission = await Notification.requestPermission();
    } catch {
      return {
        ok: false,
        code: "PERMISSION_DISMISSED",
        permission: Notification.permission,
        message: "Notification permission prompt could not be opened.",
      };
    }
  }

  if (permission === "denied") {
    return {
      ok: false,
      code: "PERMISSION_DENIED",
      permission: "denied",
      message:
        "Notifications are blocked in your browser settings. Tap the lock icon in your address bar and allow Notifications for VillageMart.",
    };
  }

  if (permission !== "granted") {
    return {
      ok: false,
      code: "PERMISSION_DISMISSED",
      permission,
      message: "Notification permission was not granted yet.",
    };
  }

  const vapidKey = getFirebaseVapidKey();
  const swRegistration = await ensureMessagingServiceWorker();

  // If browser notification permission is granted but cloud FCM VAPID key is not yet set,
  // immediately activate native browser/OS instant alerts so notifications work cleanly right away!
  if (!vapidKey) {
    setPushPausedByUser(user.uid, false);
    const localDeviceId = `browser_${user.uid.slice(0, 16)}`;
    writeStoredDevicePushState({
      userId: user.uid,
      deviceId: localDeviceId,
      token: "",
      tokenHash: "browser_instant",
      registeredAt: new Date().toISOString(),
    });
    return {
      ok: true,
      mode: "browser_instant",
      deviceId: localDeviceId,
      permission: "granted",
      message: "Instant browser & device notifications enabled on this device!",
    };
  }

  if (!swRegistration) {
    setPushPausedByUser(user.uid, false);
    const localDeviceId = `browser_${user.uid.slice(0, 16)}`;
    writeStoredDevicePushState({
      userId: user.uid,
      deviceId: localDeviceId,
      token: "",
      tokenHash: "browser_instant",
      registeredAt: new Date().toISOString(),
    });
    return {
      ok: true,
      mode: "browser_instant",
      deviceId: localDeviceId,
      permission: "granted",
      message: "Instant browser notifications enabled on this device!",
    };
  }

  const messaging = await getMessagingInstance();
  if (!messaging) {
    setPushPausedByUser(user.uid, false);
    const localDeviceId = `browser_${user.uid.slice(0, 16)}`;
    writeStoredDevicePushState({
      userId: user.uid,
      deviceId: localDeviceId,
      token: "",
      tokenHash: "browser_instant",
      registeredAt: new Date().toISOString(),
    });
    return {
      ok: true,
      mode: "browser_instant",
      deviceId: localDeviceId,
      permission: "granted",
      message: "Instant browser notifications enabled on this device!",
    };
  }

  let fcmToken = "";
  try {
    fcmToken = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swRegistration,
    });
  } catch {
    return {
      ok: false,
      code: "TOKEN_FETCH_FAILED",
      permission: "granted",
      message: "Could not retrieve a Firebase push token. Verify your Firebase Web Push VAPID key.",
    };
  }

  if (!fcmToken) {
    return {
      ok: false,
      code: "TOKEN_FETCH_FAILED",
      permission: "granted",
      message: "Firebase did not return a device token.",
    };
  }

  const prevState = readStoredDevicePushState();
  const tokenHash = await sha256Hex(fcmToken);
  const platform = detectClientPlatform();
  const userAgent = (navigator.userAgent || "").slice(0, 220);

  // Register on server first (authoritative role & deterministic deviceId)
  let serverDeviceId = `dev_${user.uid.slice(0, 16)}_${tokenHash.slice(0, 28)}`;
  let trustedRole: "customer" | "shopkeeper" | "admin" = "customer";
  let shopId: string | null = null;
  let shopOwnerId: string | null = null;
  let nowIso = new Date().toISOString();

  try {
    const idToken = await user.getIdToken();
    const resp = await fetch("/api/push/register-device", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        token: fcmToken,
        platform,
        userAgent,
        permissionStatus: permission,
      }),
    });
    if (!resp.ok) {
      return {
        ok: false,
        code: "SERVER_REGISTER_FAILED",
        permission: "granted",
        message: "Device token could not be registered on the server.",
      };
    }
    const data = (await resp.json()) as {
      deviceId?: string;
      role?: "customer" | "shopkeeper" | "admin";
      shopId?: string | null;
      shopOwnerId?: string | null;
      lastRegisteredAt?: string;
    };
    if (data.deviceId) serverDeviceId = data.deviceId;
    if (data.role) trustedRole = data.role;
    shopId = data.shopId || null;
    shopOwnerId = data.shopOwnerId || null;
    if (data.lastRegisteredAt) nowIso = data.lastRegisteredAt;
  } catch {
    return {
      ok: false,
      code: "SERVER_REGISTER_FAILED",
      permission: "granted",
      message: "Network error while registering your device for push alerts.",
    };
  }

  // Persist durable owner-scoped device token document in Firestore `pushDevices/{deviceId}`
  try {
    const firestorePayload: Record<string, any> = {
      userId: user.uid,
      role: trustedRole,
      token: fcmToken,
      tokenHash,
      platform,
      userAgent,
      isActive: true,
      permissionStatus: permission,
      lastRegisteredAt: nowIso,
      updatedAt: nowIso,
    };
    if (shopId) firestorePayload.shopId = shopId;
    if (shopOwnerId) firestorePayload.shopOwnerId = shopOwnerId;

    await setDoc(doc(db, "pushDevices", serverDeviceId), firestorePayload, { merge: true });

    // If token rotated for the same user on this device, deactivate old device record cleanly
    if (
      prevState &&
      prevState.userId === user.uid &&
      prevState.deviceId !== serverDeviceId
    ) {
      try {
        await updateDoc(doc(db, "pushDevices", prevState.deviceId), {
          isActive: false,
          updatedAt: nowIso,
        });
      } catch {
        // Old doc may not exist; safe to ignore
      }
    }
  } catch {
    // Server memory registration still succeeded; Firestore write failure shouldn't crash UX
  }

  setPushPausedByUser(user.uid, false);
  writeStoredDevicePushState({
    userId: user.uid,
    deviceId: serverDeviceId,
    token: fcmToken,
    tokenHash,
    registeredAt: nowIso,
  });

  return {
    ok: true,
    mode: "fcm_cloud",
    deviceId: serverDeviceId,
    permission: "granted",
    message: "Mobile push notifications are active on this device.",
  };
}

/**
 * Cleanly disassociates this device's push token from the signed-in user (called on logout or opt-out).
 * Prevents shared phones from receiving notifications for a previous account.
 */
export async function unregisterCurrentDevicePush(
  user: User | null,
  options: { markUserPaused?: boolean } = {}
): Promise<void> {
  const prevState = readStoredDevicePushState();
  if (user && options.markUserPaused) {
    setPushPausedByUser(user.uid, true);
  }

  const nowIso = new Date().toISOString();

  if (user && prevState && prevState.userId === user.uid) {
    // 1. Deactivate in Firestore
    try {
      await updateDoc(doc(db, "pushDevices", prevState.deviceId), {
        isActive: false,
        updatedAt: nowIso,
      });
    } catch {
      // Safe best-effort
    }

    // 2. Remove from server hot registry
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/push/unregister-device", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          deviceId: prevState.deviceId,
          token: prevState.token,
        }),
      });
    } catch {
      // Safe best-effort
    }
  }

  // 3. Delete browser FCM token when explicitly disabling
  if (options.markUserPaused) {
    try {
      const messaging = await getMessagingInstance();
      if (messaging) {
        await deleteToken(messaging);
      }
    } catch {
      // Safe best-effort
    }
  }

  writeStoredDevicePushState(null);
}

/**
 * Subscribes to foreground Firebase Cloud Messaging payloads when VillageMart is open.
 */
export async function subscribeForegroundPushMessages(
  handler: (payload: MessagePayload) => void
): Promise<(() => void) | null> {
  const messaging = await getMessagingInstance();
  if (!messaging) return null;
  return onMessage(messaging, handler);
}

/**
 * Non-blocking fire-and-forget notification trigger for verified order/status/payment events.
 * Server re-verifies the actual Firestore order & shop ownership before sending any push.
 */
export function triggerOrderPushEvent(
  user: User | null,
  eventType:
    | "order_created"
    | "order_status_changed"
    | "payment_verified"
    | "payment_rejected",
  orderId: string
): void {
  if (!user || !orderId) return;
  void (async () => {
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/push/order-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ eventType, orderId }),
      });
    } catch {
      // Push delivery is strictly asynchronous and must NEVER fail checkout or order actions
    }
  })();
}

/**
 * Non-blocking fire-and-forget notification trigger for verified customer wallet, referral,
 * and support push alerts. Server re-reads Firestore records before sending any FCM push.
 */
export function triggerCustomerPushEvent(
  user: User | null,
  payload:
    | { eventType: "wallet_refund_completed"; orderId: string }
    | { eventType: "wallet_credited"; transactionId: string }
    | { eventType: "referral_reward_credited"; referralId: string }
    | { eventType: "support_reply"; ticketId: string; messageId: string }
    | { eventType: "support_status_changed"; ticketId: string }
): void {
  if (!user) return;
  void (async () => {
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/push/customer-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
    } catch {
      // Push delivery is strictly asynchronous and must NEVER fail business workflows
    }
  })();
}

/**
 * Non-blocking fire-and-forget notification trigger for verified shop owner support and approval
 * push alerts. Server re-reads Firestore records and enforces multi-shop isolation before sending.
 */
export function triggerShopPushEvent(
  user: User | null,
  payload:
    | { eventType: "shop_support_ticket_created"; ticketId: string }
    | { eventType: "shop_support_reply"; ticketId: string; messageId: string }
    | { eventType: "shop_support_reopened"; ticketId: string }
    | { eventType: "shop_support_assigned"; ticketId: string }
    | { eventType: "shop_approval_changed"; shopId: string }
): void {
  if (!user) return;
  void (async () => {
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/push/shop-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
    } catch {
      // Push delivery is strictly asynchronous and must NEVER fail business workflows
    }
  })();
}

/**
 * Non-blocking fire-and-forget notification trigger for verified Platform Admin push alerts.
 * Server re-reads Firestore records and fans out to all active admin devices (deduplicated).
 */
export function triggerAdminPushEvent(
  user: User | null,
  payload:
    | { eventType: "admin_new_user" }
    | { eventType: "admin_suspicious_payment"; alertId: string }
    | { eventType: "admin_support_ticket"; ticketId: string }
    | { eventType: "admin_support_escalated"; ticketId: string }
    | { eventType: "admin_support_reply"; ticketId: string; messageId: string }
    | { eventType: "admin_support_reopened"; ticketId: string }
): void {
  if (!user) return;
  void (async () => {
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/push/admin-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
    } catch {
      // Push delivery is strictly asynchronous and must NEVER fail business workflows
    }
  })();
}

// ---------- PWA Install Prompt Hook (Android Chrome & Supported Browsers) ----------

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let globalDeferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let globalInstallListenersAttached = false;
let globalInstalledInSession = false;
const globalInstallSubscribers = new Set<() => void>();

function notifyInstallSubscribers(): void {
  globalInstallSubscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      // Never break sibling subscribers
    }
  });
}

function attachGlobalInstallListeners(): void {
  if (typeof window === "undefined" || globalInstallListenersAttached) return;
  globalInstallListenersAttached = true;

  // Reuse the single existing FCM service worker so installability works before login too
  // without creating duplicate service workers or affecting push notifications.
  void ensureMessagingServiceWorker();

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    e.preventDefault();
    globalDeferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifyInstallSubscribers();
  });

  window.addEventListener("appinstalled", () => {
    globalDeferredInstallPrompt = null;
    globalInstalledInSession = true;
    notifyInstallSubscribers();
  });

  const displayModeQuery = window.matchMedia?.("(display-mode: standalone)");
  if (displayModeQuery) {
    const onDisplayModeChange = () => {
      if (displayModeQuery.matches) {
        globalDeferredInstallPrompt = null;
      }
      notifyInstallSubscribers();
    };
    if (typeof displayModeQuery.addEventListener === "function") {
      displayModeQuery.addEventListener("change", onDisplayModeChange);
    } else if (typeof displayModeQuery.addListener === "function") {
      displayModeQuery.addListener(onDisplayModeChange);
    }
  }
}

export function usePWAInstall() {
  const [, setVersion] = useState(0);

  useEffect(() => {
    attachGlobalInstallListeners();
    const bump = () => setVersion((v) => v + 1);
    globalInstallSubscribers.add(bump);
    bump();
    return () => {
      globalInstallSubscribers.delete(bump);
    };
  }, []);

  const isInstalled = isStandalonePwa() || globalInstalledInSession;

  const promptInstall = async (): Promise<boolean> => {
    if (!globalDeferredInstallPrompt) return false;
    const promptEvent = globalDeferredInstallPrompt;
    globalDeferredInstallPrompt = null;
    notifyInstallSubscribers();
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === "accepted") {
        globalInstalledInSession = true;
        notifyInstallSubscribers();
        return true;
      }
      notifyInstallSubscribers();
      return false;
    } catch {
      notifyInstallSubscribers();
      return false;
    }
  };

  return {
    canInstall: Boolean(globalDeferredInstallPrompt) && !isInstalled,
    isInstalled,
    isIOS: isIOSDevice(),
    promptInstall,
  };
}
