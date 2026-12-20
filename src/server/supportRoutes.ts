import crypto from "node:crypto";
import type { Express, Request, Response } from "express";

export interface SupportRouteDeps {
  createRateLimiter: (bucketName: string, maxRequests: number, windowMs: number) => any;
  verifyFirebaseBearerToken: (
    req: Request
  ) => Promise<{ uid: string; email: string; idToken: string; phoneNumber?: string } | null>;
  fetchFirestoreDocument: (
    collectionPath: string,
    docId: string,
    idToken: string
  ) => Promise<Record<string, any> | null>;
  isVerifiedAdmin: (authUser: { uid: string; email: string; idToken: string }) => Promise<boolean>;
}

const VALID_CATEGORIES = new Set([
  "order_issues",
  "payment_issues",
  "product_issues",
  "delivery_issues",
  "order_cancellation",
  "refund_issues",
  "wallet_issues",
  "digital_katha_issues",
  "account_login_issues",
  "shop_seller_issues",
  "offers_discounts",
  "referral_rewards",
  "membership_card_issues",
  "other_issues",
]);

const VALID_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);

const ALLOWED_ATTACHMENT_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const MAX_ATTACHMENTS = 3;
const MAX_SINGLE_ATTACHMENT_BYTES = 260 * 1024; // ~260 KB decoded (fits safely inside Firestore 1MB doc limit)
const MAX_TOTAL_ATTACHMENTS_BYTES = 520 * 1024;

function isValidFirestoreId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function getIstCompactYymmdd(dateMs: number = Date.now()): string {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateMs));
  return formatted.replace(/-/g, "").slice(2);
}

function makeTicketNumber(dateMs: number = Date.now()): string {
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `VM-SUP-${getIstCompactYymmdd(dateMs)}-${rand}`;
}

export interface ValidatedAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}

function stripDangerousText(raw: string, maxLen: number): string {
  return String(raw || "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLen);
}

function hasValidMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mime === "application/pdf") {
    return buf.subarray(0, 4).toString("ascii") === "%PDF";
  }
  return false;
}

function validateAttachments(
  rawList: unknown
): { ok: true; attachments: ValidatedAttachment[] } | { ok: false; error: string } {
  if (rawList === undefined || rawList === null) {
    return { ok: true, attachments: [] };
  }
  if (!Array.isArray(rawList)) {
    return { ok: false, error: "Attachments must be provided as a list." };
  }
  if (rawList.length > MAX_ATTACHMENTS) {
    return { ok: false, error: `Maximum ${MAX_ATTACHMENTS} attachments allowed per submission.` };
  }

  const out: ValidatedAttachment[] = [];
  let totalBytes = 0;

  for (const item of rawList) {
    if (!item || typeof item !== "object") {
      return { ok: false, error: "Invalid attachment format." };
    }
    const rawName = stripDangerousText((item as any).name || "attachment", 80).replace(
      /[<>:"/\\|?*]/g,
      "_"
    );
    const rawMime = String((item as any).mimeType || "").trim().toLowerCase();
    const rawDataUrl = String((item as any).dataUrl || "").trim();

    if (!ALLOWED_ATTACHMENT_MIMES.has(rawMime)) {
      return { ok: false, error: "Only JPG, PNG, WebP images and PDF files are allowed." };
    }
    const prefixMatch = rawDataUrl.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
    if (!prefixMatch) {
      return { ok: false, error: "Invalid attachment encoding." };
    }
    const dataMime = prefixMatch[1].toLowerCase();
    const normalizedExpected = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    const normalizedActual = dataMime === "image/jpg" ? "image/jpeg" : dataMime;
    if (normalizedExpected !== normalizedActual) {
      return { ok: false, error: "Attachment MIME type does not match file data." };
    }

    const buf = Buffer.from(prefixMatch[2], "base64");
    if (buf.length === 0 || buf.length > MAX_SINGLE_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: `Each attachment must be under ${Math.round(MAX_SINGLE_ATTACHMENT_BYTES / 1024)} KB.`,
      };
    }
    if (!hasValidMagicBytes(buf, dataMime)) {
      return { ok: false, error: "Uploaded file content does not match its declared image/PDF format." };
    }

    totalBytes += buf.length;
    if (totalBytes > MAX_TOTAL_ATTACHMENTS_BYTES) {
      return {
        ok: false,
        error: `Total attachments size must stay under ${Math.round(MAX_TOTAL_ATTACHMENTS_BYTES / 1024)} KB.`,
      };
    }

    out.push({
      id: `att_${crypto.randomBytes(4).toString("hex")}`,
      name: rawName || "attachment",
      mimeType: normalizedActual,
      sizeBytes: buf.length,
      dataUrl: `data:${normalizedActual};base64,${prefixMatch[2]}`,
    });
  }

  return { ok: true, attachments: out };
}

function suggestCategoryFromText(text: string): string {
  const s = text.toLowerCase();
  if (/(katha|credit book|udhar|khata|due balance|cash receipt)/.test(s)) {
    return "digital_katha_issues";
  }
  if (/(membership|member card|2% discount|card expired|renewal)/.test(s)) {
    return "membership_card_issues";
  }
  if (/(refer|referral|invite|reward bonus|friend code)/.test(s)) {
    return "referral_rewards";
  }
  if (/(wallet|cashback|balance credit|wallet debit)/.test(s)) {
    return "wallet_issues";
  }
  if (/(refund|money back|return amount|reversed)/.test(s)) {
    return "refund_issues";
  }
  if (/(cancel|cancelled|cancellation|stop order)/.test(s)) {
    return "order_cancellation";
  }
  if (/(upi|qr|utr|screenshot|payment|paid|transaction|charged|failed payment)/.test(s)) {
    return "payment_issues";
  }
  if (/(combo|offer|discount|coupon|deal|promo)/.test(s)) {
    return "offers_discounts";
  }
  if (/(deliver|delivery|late|not arrived|rider|address|drop)/.test(s)) {
    return "delivery_issues";
  }
  if (/(login|password|signup|account|blocked|suspended|otp|profile|sign in)/.test(s)) {
    return "account_login_issues";
  }
  if (/(shop|seller|shopkeeper|store closed|merchant|behaviour|behavior)/.test(s)) {
    return "shop_seller_issues";
  }
  if (/(damaged|expired|stale|rotten|wrong item|missing item|quality|product|quantity)/.test(s)) {
    return "product_issues";
  }
  if (/(order|ordered|tracking|status|bill)/.test(s)) {
    return "order_issues";
  }
  return "other_issues";
}

function isOrderEligibleForSupport(status: unknown): boolean {
  return String(status || "").trim().toLowerCase() !== "delivered";
}

function isPaymentEligibleForSupport(status: unknown, verificationStage: unknown): boolean {
  const s = String(status || "").trim().toLowerCase();
  const v = String(verificationStage || "").trim().toLowerCase();
  return s !== "verified" && v !== "verified";
}

function normalizeTimestampIso(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? raw.slice(0, 64) : d.toISOString();
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return new Date(raw).toISOString();
  }
  if (typeof raw === "object") {
    if (typeof raw.seconds === "number") {
      return new Date(raw.seconds * 1000).toISOString();
    }
    if (typeof raw._seconds === "number") {
      return new Date(raw._seconds * 1000).toISOString();
    }
    if (typeof raw.toDate === "function") {
      try {
        return raw.toDate().toISOString();
      } catch {
        return "";
      }
    }
  }
  return "";
}

function sanitizeSafePaymentRef(raw: unknown): string {
  return stripDangerousText(String(raw || ""), 120).replace(/[^\w\-.:/@# ]/g, "");
}

function buildOrderSnapshot(orderId: string, orderDoc: Record<string, any>) {
  const rawItems = Array.isArray(orderDoc.items) ? orderDoc.items : [];
  const items = rawItems.slice(0, 30).map((it: any) => ({
    name: stripDangerousText(it?.name || it?.title || "Item", 120),
    quantity: Math.max(0, Number(it?.quantity || 1) || 1),
    price: Math.max(0, Number(it?.price || 0) || 0),
  }));
  return {
    orderId: String(orderId).slice(0, 128),
    orderDateIso: normalizeTimestampIso(orderDoc.createdAt),
    orderStatus: stripDangerousText(orderDoc.status || "pending", 40).toLowerCase(),
    shopId: String(orderDoc.shopId || "").slice(0, 128),
    shopName: stripDangerousText(orderDoc.shopName || "Village Shop", 140),
    items,
    totalAmount:
      typeof orderDoc.totalAmount === "number" && Number.isFinite(orderDoc.totalAmount)
        ? Math.max(0, orderDoc.totalAmount)
        : 0,
    paymentMethod: stripDangerousText(orderDoc.paymentMethod || "cod", 40),
    paymentStatus: stripDangerousText(orderDoc.paymentStatus || "pending", 40),
    deliveryAddress: stripDangerousText(orderDoc.address || "", 300),
    deliveryNote: stripDangerousText(orderDoc.note || "", 240),
  };
}

function buildPaymentSnapshot(
  paymentId: string,
  paymentDoc: Record<string, any> | null,
  linkedOrderDoc: Record<string, any> | null
) {
  const linkedOrderStatus = String(linkedOrderDoc?.paymentStatus || "").trim().toLowerCase();
  const effectiveStatus =
    linkedOrderStatus === "verified" ||
    linkedOrderStatus === "failed" ||
    linkedOrderStatus === "paid" ||
    linkedOrderStatus === "refunded"
      ? linkedOrderStatus
      : String(paymentDoc?.status || linkedOrderDoc?.paymentStatus || "pending")
          .trim()
          .toLowerCase();

  const effectiveStage = stripDangerousText(
    linkedOrderDoc?.paymentVerificationStage ||
      paymentDoc?.paymentVerificationStage ||
      (effectiveStatus === "verified" ? "verified" : ""),
    48
  );

  const method = stripDangerousText(
    paymentDoc?.method || linkedOrderDoc?.paymentMethod || "cod",
    40
  );
  const channel = stripDangerousText(
    paymentDoc?.channel ||
      linkedOrderDoc?.paymentChannel ||
      (method === "online" ? "upi" : method === "qr" ? "qr" : method === "later" ? "khata" : "cash"),
    40
  );
  const amount =
    typeof paymentDoc?.amount === "number" && Number.isFinite(paymentDoc.amount)
      ? Math.max(0, paymentDoc.amount)
      : typeof linkedOrderDoc?.totalAmount === "number" && Number.isFinite(linkedOrderDoc.totalAmount)
      ? Math.max(0, linkedOrderDoc.totalAmount)
      : 0;

  const rawRef =
    paymentDoc?.transactionId ||
    paymentDoc?.extractedUtr ||
    linkedOrderDoc?.transactionId ||
    linkedOrderDoc?.extractedUtr ||
    "";

  const refundStatus =
    effectiveStatus === "refunded"
      ? "refunded"
      : stripDangerousText(paymentDoc?.refundStatus || linkedOrderDoc?.refundStatus || "", 40);

  return {
    paymentId: String(paymentId).slice(0, 128),
    orderId: String(paymentDoc?.orderId || linkedOrderDoc?.orderId || "").slice(0, 128),
    paymentDateIso: normalizeTimestampIso(paymentDoc?.createdAt || linkedOrderDoc?.createdAt),
    paymentMethod: method,
    paymentChannel: channel,
    amount,
    paymentStatus: effectiveStatus,
    verificationStage: effectiveStage,
    transactionRef: sanitizeSafePaymentRef(rawRef),
    refundStatus,
    instrumentLabel: sanitizeSafePaymentRef(
      paymentDoc?.instrumentLabel || linkedOrderDoc?.paymentLabel || ""
    ),
  };
}

export function registerSupportRoutes(app: Express, deps: SupportRouteDeps) {
  const { createRateLimiter, verifyFirebaseBearerToken, fetchFirestoreDocument, isVerifiedAdmin } =
    deps;

  const recentTicketSubmissions = new Map<string, number>();

  async function requireSignedInActiveUser(req: Request, res: Response) {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return null;
    }
    const profile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
    if (profile?.isBlocked === true) {
      res.status(403).json({
        code: "ACCOUNT_BLOCKED",
        error: "Your account is currently suspended.",
      });
      return null;
    }
    const admin = await isVerifiedAdmin(authUser);
    return { authUser, profile, isAdmin: admin };
  }

  async function resolveAuthoritativeContext(
    ctx: { authUser: { uid: string; email: string; idToken: string }; isAdmin: boolean },
    requestedOrderId: string,
    requestedPaymentId: string,
    options: { enforceEligibility: boolean }
  ): Promise<
    | {
        ok: true;
        contextType: "order" | "payment";
        orderId: string;
        orderShortRef: string;
        orderAmount: number | null;
        paymentId: string;
        paymentRef: string;
        paymentAmount: number | null;
        shopId: string;
        shopName: string;
        shopOwnerUid: string;
        orderSnapshot: ReturnType<typeof buildOrderSnapshot> | null;
        paymentSnapshot: ReturnType<typeof buildPaymentSnapshot> | null;
        suggestedCategory: string;
      }
    | { ok: false; status: number; code?: string; error: string }
  > {
    let orderId = "";
    let paymentId = "";
    let orderDoc: Record<string, any> | null = null;
    let paymentDoc: Record<string, any> | null = null;

    if (requestedPaymentId) {
      // Legacy order-fallback payment card in PaymentHistory uses id "ord-<orderId>"
      const isFallback = requestedPaymentId.startsWith("ord-");
      const targetId = isFallback ? requestedPaymentId.slice(4) : requestedPaymentId;
      if (!isValidFirestoreId(targetId)) {
        return { ok: false, status: 400, error: "Invalid payment identifier." };
      }

      if (isFallback) {
        orderId = targetId;
        paymentId = requestedPaymentId;
        orderDoc = await fetchFirestoreDocument("orders", targetId, ctx.authUser.idToken);
        if (!orderDoc) {
          return {
            ok: false,
            status: 404,
            error: "Selected payment record was not found or you do not have access.",
          };
        }
        if (!ctx.isAdmin && String(orderDoc.customerId || "") !== ctx.authUser.uid) {
          return {
            ok: false,
            status: 403,
            error: "You can only create tickets linked to your own payments.",
          };
        }
      } else {
        paymentId = targetId;
        paymentDoc = await fetchFirestoreDocument("payments", targetId, ctx.authUser.idToken);
        if (!paymentDoc) {
          return {
            ok: false,
            status: 404,
            error: "Selected payment record was not found or you do not have access.",
          };
        }
        if (!ctx.isAdmin && String(paymentDoc.customerId || "") !== ctx.authUser.uid) {
          return {
            ok: false,
            status: 403,
            error: "You can only create tickets linked to your own payments.",
          };
        }
        if (paymentDoc.orderId && isValidFirestoreId(String(paymentDoc.orderId))) {
          orderId = String(paymentDoc.orderId);
          try {
            const fetchedOrder = await fetchFirestoreDocument(
              "orders",
              orderId,
              ctx.authUser.idToken
            );
            if (
              fetchedOrder &&
              (ctx.isAdmin || String(fetchedOrder.customerId || "") === ctx.authUser.uid)
            ) {
              orderDoc = fetchedOrder;
            }
          } catch {
            orderDoc = null;
          }
        }
      }

      const paymentSnapshot = buildPaymentSnapshot(paymentId, paymentDoc, orderDoc);
      if (orderId && !paymentSnapshot.orderId) {
        paymentSnapshot.orderId = orderId;
      }

      if (
        options.enforceEligibility &&
        !isPaymentEligibleForSupport(paymentSnapshot.paymentStatus, paymentSnapshot.verificationStage)
      ) {
        return {
          ok: false,
          status: 409,
          code: "PAYMENT_ALREADY_VERIFIED",
          error:
            "This payment has already been verified by Admin and is no longer eligible for instant payment support.",
        };
      }

      const shopId = String(paymentDoc?.shopId || orderDoc?.shopId || "").slice(0, 128);
      let shopName = stripDangerousText(paymentDoc?.shopName || orderDoc?.shopName || "", 140);
      let shopOwnerUid = "";
      if (shopId) {
        try {
          const shopDoc = await fetchFirestoreDocument("shops", shopId, ctx.authUser.idToken);
          shopOwnerUid = String(shopDoc?.ownerUid || shopId).slice(0, 128);
          if (!shopName && shopDoc?.name) shopName = stripDangerousText(shopDoc.name, 140);
        } catch {
          shopOwnerUid = shopId;
        }
      }

      const orderSnapshot = orderDoc ? buildOrderSnapshot(orderId, orderDoc) : null;
      return {
        ok: true,
        contextType: "payment",
        orderId,
        orderShortRef: orderId ? `#${orderId.slice(-6).toUpperCase()}` : "",
        orderAmount: orderSnapshot ? orderSnapshot.totalAmount : null,
        paymentId,
        paymentRef: paymentSnapshot.transactionRef || "",
        paymentAmount: paymentSnapshot.amount,
        shopId,
        shopName,
        shopOwnerUid,
        orderSnapshot,
        paymentSnapshot,
        suggestedCategory: "payment_issues",
      };
    }

    // Order context
    if (!isValidFirestoreId(requestedOrderId)) {
      return { ok: false, status: 400, error: "Invalid related order identifier." };
    }
    orderId = requestedOrderId;
    orderDoc = await fetchFirestoreDocument("orders", requestedOrderId, ctx.authUser.idToken);
    if (!orderDoc) {
      return {
        ok: false,
        status: 404,
        error: "Selected order was not found or you do not have access.",
      };
    }
    if (!ctx.isAdmin && String(orderDoc.customerId || "") !== ctx.authUser.uid) {
      return {
        ok: false,
        status: 403,
        error: "You can only create tickets linked to your own orders.",
      };
    }
    if (options.enforceEligibility && !isOrderEligibleForSupport(orderDoc.status)) {
      return {
        ok: false,
        status: 409,
        code: "ORDER_ALREADY_DELIVERED",
        error:
          "This order has already been delivered and is no longer eligible for instant order support.",
      };
    }

    const orderSnapshot = buildOrderSnapshot(orderId, orderDoc);
    const shopId = orderSnapshot.shopId;
    let shopName = orderSnapshot.shopName;
    let shopOwnerUid = "";
    if (shopId) {
      try {
        const shopDoc = await fetchFirestoreDocument("shops", shopId, ctx.authUser.idToken);
        shopOwnerUid = String(shopDoc?.ownerUid || shopId).slice(0, 128);
        if (!shopName && shopDoc?.name) shopName = stripDangerousText(shopDoc.name, 140);
      } catch {
        shopOwnerUid = shopId;
      }
    }

    return {
      ok: true,
      contextType: "order",
      orderId,
      orderShortRef: `#${orderId.slice(-6).toUpperCase()}`,
      orderAmount: orderSnapshot.totalAmount,
      paymentId: "",
      paymentRef: sanitizeSafePaymentRef(orderDoc.transactionId || orderDoc.extractedUtr || ""),
      paymentAmount: null,
      shopId,
      shopName,
      shopOwnerUid,
      orderSnapshot,
      paymentSnapshot: null,
      suggestedCategory:
        orderSnapshot.orderStatus === "cancelled" ? "order_cancellation" : "order_issues",
    };
  }

  // POST /api/support/context-preview
  // Securely fetches authoritative Order or Payment context for the instant Help icon flow
  app.post(
    "/api/support/context-preview",
    createRateLimiter("support-context", 40, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireSignedInActiveUser(req, res);
      if (!ctx) return;

      try {
        const requestedOrderId = String(req.body?.orderId || "").trim();
        const requestedPaymentId = String(req.body?.paymentId || "").trim();
        if (!requestedOrderId && !requestedPaymentId) {
          res.status(400).json({ error: "Order ID or Payment ID is required." });
          return;
        }
        const resolved = await resolveAuthoritativeContext(
          ctx,
          requestedOrderId,
          requestedPaymentId,
          { enforceEligibility: true }
        );
        if (resolved.ok === false) {
          const errRes = resolved as { ok: false; status: number; code?: string; error: string };
          res
            .status(errRes.status)
            .json({ ...(errRes.code ? { code: errRes.code } : {}), error: errRes.error });
          return;
        }
        res.json({
          ok: true,
          contextType: resolved.contextType,
          suggestedCategory: resolved.suggestedCategory,
          orderId: resolved.orderId,
          orderShortRef: resolved.orderShortRef,
          paymentId: resolved.paymentId,
          shopId: resolved.shopId,
          shopName: resolved.shopName,
          shopOwnerUid: resolved.shopOwnerUid,
          orderSnapshot: resolved.orderSnapshot,
          paymentSnapshot: resolved.paymentSnapshot,
        });
      } catch {
        res.status(500).json({ error: "Could not load selected order or payment details." });
      }
    }
  );

  // POST /api/support/suggest-category
  // Rule-based deterministic category suggestion (no AI auto-closing or guessing)
  app.post(
    "/api/support/suggest-category",
    createRateLimiter("support-suggest", 45, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireSignedInActiveUser(req, res);
      if (!ctx) return;

      const text = stripDangerousText(`${req.body?.subject || ""} ${req.body?.description || ""}`, 2000);
      if (text.length < 4) {
        res.json({ ok: true, suggestedCategory: null });
        return;
      }
      res.json({
        ok: true,
        suggestedCategory: suggestCategoryFromText(text),
      });
    }
  );

  // POST /api/support/prepare-ticket
  // Server-side validation, order/payment ownership & eligibility verification, attachment magic-byte check, unique Ticket ID
  app.post(
    "/api/support/prepare-ticket",
    createRateLimiter("support-create", 15, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireSignedInActiveUser(req, res);
      if (!ctx) return;

      try {
        const {
          category,
          priority,
          subject,
          description,
          contextType,
          orderId,
          paymentId,
          shopId,
          productName,
          contactPhone,
          attachments,
          idempotencyKey,
        } = req.body || {};

        const cleanCategory = String(category || "").trim();
        if (!VALID_CATEGORIES.has(cleanCategory)) {
          res.status(400).json({ error: "Please select a valid support category." });
          return;
        }

        const cleanPriority = String(priority || "medium").trim().toLowerCase();
        if (!VALID_PRIORITIES.has(cleanPriority)) {
          res.status(400).json({ error: "Please select a valid priority level." });
          return;
        }

        const cleanSubject = stripDangerousText(subject, 140);
        if (cleanSubject.length < 5) {
          res.status(400).json({ error: "Issue subject must be at least 5 characters." });
          return;
        }

        const cleanDescription = stripDangerousText(description, 2500);
        if (cleanDescription.length < 15) {
          res.status(400).json({ error: "Please describe your issue in at least 15 characters." });
          return;
        }

        // Duplicate rapid submission guard
        const nowMs = Date.now();
        for (const [k, ts] of recentTicketSubmissions.entries()) {
          if (nowMs - ts > 60_000) recentTicketSubmissions.delete(k);
        }
        const cleanIdem =
          typeof idempotencyKey === "string" && /^[a-zA-Z0-9_-]{8,96}$/.test(idempotencyKey.trim())
            ? `${ctx.authUser.uid}:${idempotencyKey.trim()}`
            : "";
        if (cleanIdem && recentTicketSubmissions.has(cleanIdem)) {
          res.status(409).json({
            code: "DUPLICATE_TICKET_SUBMISSION",
            error: "This ticket submission is already being processed.",
          });
          return;
        }

        let resolvedContextType: "general" | "order" | "payment" = "general";
        let verifiedOrderId = "";
        let verifiedOrderShortRef = "";
        let verifiedOrderAmount: number | null = null;
        let verifiedPaymentId = "";
        let verifiedPaymentRef = "";
        let verifiedPaymentAmount: number | null = null;
        let verifiedOrderSnapshot: ReturnType<typeof buildOrderSnapshot> | null = null;
        let verifiedPaymentSnapshot: ReturnType<typeof buildPaymentSnapshot> | null = null;
        let verifiedShopId = "";
        let verifiedShopName = "";
        let verifiedShopOwnerUid = "";

        const requestedOrderId = String(orderId || "").trim();
        const requestedPaymentId = String(paymentId || "").trim();
        const requestedShopId = String(shopId || "").trim();
        const requestedContextType = String(contextType || "").trim().toLowerCase();
        const enforceContextEligibility =
          requestedContextType === "order" ||
          requestedContextType === "payment" ||
          Boolean(requestedPaymentId);

        if (requestedPaymentId || requestedOrderId) {
          const resolved = await resolveAuthoritativeContext(
            ctx,
            requestedOrderId,
            requestedPaymentId,
            { enforceEligibility: enforceContextEligibility }
          );
          if (resolved.ok === false) {
            const errRes = resolved as { ok: false; status: number; code?: string; error: string };
            res
              .status(errRes.status)
              .json({ ...(errRes.code ? { code: errRes.code } : {}), error: errRes.error });
            return;
          }
          resolvedContextType = resolved.contextType;
          verifiedOrderId = resolved.orderId;
          verifiedOrderShortRef = resolved.orderShortRef;
          verifiedOrderAmount = resolved.orderAmount;
          verifiedPaymentId = resolved.paymentId;
          verifiedPaymentRef = resolved.paymentRef;
          verifiedPaymentAmount = resolved.paymentAmount;
          verifiedOrderSnapshot = resolved.orderSnapshot;
          verifiedPaymentSnapshot = resolved.paymentSnapshot;
          verifiedShopId = resolved.shopId;
          verifiedShopName = resolved.shopName;
          verifiedShopOwnerUid = resolved.shopOwnerUid;
        } else if (requestedShopId) {
          if (!isValidFirestoreId(requestedShopId)) {
            res.status(400).json({ error: "Invalid shop identifier." });
            return;
          }
          const shopDoc = await fetchFirestoreDocument(
            "shops",
            requestedShopId,
            ctx.authUser.idToken
          );
          if (!shopDoc) {
            res.status(404).json({ error: "Selected shop was not found." });
            return;
          }
          verifiedShopId = requestedShopId;
          verifiedShopName = stripDangerousText(shopDoc.name || "Village Shop", 140);
          verifiedShopOwnerUid = String(shopDoc.ownerUid || requestedShopId).slice(0, 128);
        }

        const attResult = validateAttachments(attachments);
        if (!attResult.ok) {
          res.status(400).json({ error: (attResult as { ok: false; error: string }).error });
          return;
        }

        if (cleanIdem) {
          while (recentTicketSubmissions.size >= 5000) {
            const oldestKey = recentTicketSubmissions.keys().next().value;
            if (!oldestKey) break;
            recentTicketSubmissions.delete(oldestKey);
          }
          recentTicketSubmissions.set(cleanIdem, nowMs);
        }

        const ticketId = `stkt_${nowMs.toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
        const ticketNumber = makeTicketNumber(nowMs);
        const cleanProductName = stripDangerousText(productName || "", 140);
        const cleanPhone = stripDangerousText(
          contactPhone || ctx.profile?.phone || ctx.authUser.phoneNumber || "",
          24
        );

        res.json({
          ok: true,
          ticketId,
          ticketNumber,
          customerId: ctx.authUser.uid,
          customerName: stripDangerousText(
            ctx.profile?.name || ctx.authUser.email?.split("@")[0] || "Customer",
            120
          ),
          customerEmail: stripDangerousText(ctx.authUser.email || ctx.profile?.email || "", 200),
          customerPhone: cleanPhone,
          category: cleanCategory,
          priority: cleanPriority,
          subject: cleanSubject,
          description: cleanDescription,
          supportContextType: resolvedContextType,
          orderId: verifiedOrderId,
          orderShortRef: verifiedOrderShortRef,
          orderAmount: verifiedOrderAmount,
          paymentId: verifiedPaymentId,
          paymentRef: verifiedPaymentRef,
          paymentAmount: verifiedPaymentAmount,
          orderSnapshot: verifiedOrderSnapshot,
          paymentSnapshot: verifiedPaymentSnapshot,
          shopId: verifiedShopId,
          shopName: verifiedShopName,
          shopOwnerUid: verifiedShopOwnerUid,
          assignedTo: verifiedShopOwnerUid ? "shopkeeper" : "admin",
          productName: cleanProductName,
          attachments: attResult.attachments,
          createdAtIso: new Date(nowMs).toISOString(),
        });
      } catch {
        res.status(500).json({ error: "Could not validate support ticket." });
      }
    }
  );

  // POST /api/support/validate-reply
  // Validates message text, attachments, and caller ownership/admin authorization
  app.post(
    "/api/support/validate-reply",
    createRateLimiter("support-reply", 30, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireSignedInActiveUser(req, res);
      if (!ctx) return;

      try {
        const { ticketId, body, attachments } = req.body || {};
        const cleanTicketId = String(ticketId || "").trim();
        if (!isValidFirestoreId(cleanTicketId)) {
          res.status(400).json({ error: "Valid ticket ID is required." });
          return;
        }

        const ticketDoc = await fetchFirestoreDocument(
          "supportTickets",
          cleanTicketId,
          ctx.authUser.idToken
        );
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket not found or access denied." });
          return;
        }
        const isOwnerCustomer = String(ticketDoc.customerId || "") === ctx.authUser.uid;
        const ticketShopOwnerUid = String(ticketDoc.shopOwnerUid || "");
        const ticketShopId = String(ticketDoc.shopId || "");
        const isAssignedShopOwner = Boolean(
          (ticketShopOwnerUid && ticketShopOwnerUid === ctx.authUser.uid) ||
            (ticketShopId && ticketShopId === ctx.authUser.uid)
        );
        if (!ctx.isAdmin && !isOwnerCustomer && !isAssignedShopOwner) {
          res.status(403).json({ error: "You are not authorized to reply to this ticket." });
          return;
        }

        const cleanBody = stripDangerousText(body, 2500);
        const attResult = validateAttachments(attachments);
        if (!attResult.ok) {
          res.status(400).json({ error: (attResult as { ok: false; error: string }).error });
          return;
        }
        if (cleanBody.length < 2 && attResult.attachments.length === 0) {
          res.status(400).json({ error: "Please enter a reply message or attach a file." });
          return;
        }

        const senderRole: "admin" | "shopkeeper" | "customer" = ctx.isAdmin
          ? "admin"
          : isOwnerCustomer
          ? "customer"
          : "shopkeeper";

        const nowMs = Date.now();
        res.json({
          ok: true,
          messageId: `smsg_${nowMs.toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
          ticketId: cleanTicketId,
          customerId: String(ticketDoc.customerId || ""),
          shopId: ticketShopId,
          shopOwnerUid: ticketShopOwnerUid || ticketShopId,
          senderUid: ctx.authUser.uid,
          senderRole,
          senderName: stripDangerousText(
            ctx.profile?.name ||
              (senderRole === "admin"
                ? "VillageMart Support"
                : senderRole === "shopkeeper"
                ? ticketDoc.shopName || "Shop Owner"
                : ctx.authUser.email?.split("@")[0] || "Customer"),
            120
          ),
          body: cleanBody,
          attachments: attResult.attachments,
          createdAtIso: new Date(nowMs).toISOString(),
        });
      } catch {
        res.status(500).json({ error: "Could not validate support reply." });
      }
    }
  );
}
