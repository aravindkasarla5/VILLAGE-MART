/* eslint-disable no-undef */
/**
 * VillageMart Firebase Cloud Messaging Background Service Worker
 *
 * Delivers genuine OS-level push notifications when VillageMart is:
 * - running in a background tab,
 * - completely closed (browser tab closed),
 * - installed as a PWA and closed,
 * - or when the mobile device screen is locked.
 *
 * Duplicate prevention:
 * - Server sends data-only FCM HTTP v1 payloads so FCM does NOT auto-display
 *   a second duplicate banner alongside onBackgroundMessage().
 * - Every notification uses `tag: eventId` so identical order events collapse
 *   to a single notification on the device.
 */

importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyACa7g4luR61TToby9OETl0jy5tt6u2tvw",
  authDomain: "gen-lang-client-0013713619.firebaseapp.com",
  projectId: "gen-lang-client-0013713619",
  storageBucket: "gen-lang-client-0013713619.firebasestorage.app",
  messagingSenderId: "603665107215",
  appId: "1:603665107215:web:78a3081b7488760c08967a",
});

const messaging = firebase.messaging();

function sanitizeTargetUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "/";
  const trimmed = rawUrl.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return "/";
  }
  return trimmed;
}

function sanitizeLocalIcon(rawIcon) {
  if (typeof rawIcon !== "string") return "/pwa-192x192.png";
  const trimmed = rawIcon.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return "/pwa-192x192.png";
  }
  return trimmed;
}

messaging.onBackgroundMessage((payload) => {
  const data = (payload && payload.data) || {};
  const notif = (payload && payload.notification) || {};

  const title =
    (typeof data.title === "string" && data.title.trim()) ||
    (typeof notif.title === "string" && notif.title.trim()) ||
    "VillageMart Order Update";

  const body =
    (typeof data.body === "string" && data.body.trim()) ||
    (typeof notif.body === "string" && notif.body.trim()) ||
    "Tap to open VillageMart and view order details.";

  const targetUrl = sanitizeTargetUrl(data.url || "/");
  const eventId =
    (typeof data.eventId === "string" && data.eventId.trim()) ||
    (typeof data.orderId === "string" && data.orderId.trim()
      ? `vm-order-${data.orderId.trim()}`
      : `vm-push-${Date.now()}`);
  const eventType = typeof data.eventType === "string" ? data.eventType : "order_update";

  const options = {
    body,
    icon: sanitizeLocalIcon(data.icon),
    badge: "/pwa-192x192.png",
    tag: eventId,
    renotify: true,
    requireInteraction: eventType === "order_created",
    vibrate: eventType === "order_created" ? [250, 120, 250, 120, 300] : [180, 90, 180],
    data: {
      url: targetUrl,
      orderId: data.orderId || "",
      eventId,
      eventType,
    },
  };

  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const notifData = (event.notification && event.notification.data) || {};
  const targetPath = sanitizeTargetUrl(notifData.url || "/");
  const absoluteTargetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && client.url.startsWith(self.location.origin)) {
            client.postMessage({
              type: "VILLAGEMART_PUSH_NAVIGATE",
              url: targetPath,
              orderId: notifData.orderId || "",
              eventId: notifData.eventId || "",
            });
            if ("focus" in client) {
              return client.focus();
            }
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(absoluteTargetUrl);
        }
        return undefined;
      })
  );
});

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
