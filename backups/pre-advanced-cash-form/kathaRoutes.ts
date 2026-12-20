import crypto from "node:crypto";
import type { Express, Request, Response } from "express";

export interface KathaRouteDeps {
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
  signVerificationToken: (payload: Record<string, unknown>) => string;
  signingSecret: string;
  roundRupees: (val: number) => number;
  normalizeUtr: (raw: string) => string;
  isValidPlausibleUtr: (raw: string, hint?: string) => boolean;
  makeUtrClaimDocId: (utr: string) => string;
  makeHashClaimDocId: (sha256Hex: string) => string;
}

function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function isValidFirestoreId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function getIstDateString(dateMs: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateMs));
}

export function getIstDateTimeLabel(dateMs: number = Date.now()): string {
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(dateMs));
  return `${formatted} IST`;
}

function getIstCompactYymmdd(dateMs: number = Date.now()): string {
  return getIstDateString(dateMs).replace(/-/g, "").slice(2);
}

export function normalizeIndianMobile(raw: string): { ok: boolean; normalized: string } {
  const digits = String(raw || "").replace(/\D/g, "");
  let phone10 = digits;
  if (digits.length === 12 && digits.startsWith("91")) {
    phone10 = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    phone10 = digits.slice(1);
  }
  const ok = /^[6-9]\d{9}$/.test(phone10);
  return { ok, normalized: phone10 };
}

function toPaise(val: number): number {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 100));
}

function paiseToRupees(paise: number): number {
  return Math.round(Math.max(0, paise)) / 100;
}

function parseDueDateIstEndMs(dueDateStr?: string): number | null {
  const clean = String(dueDateStr || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const ms = Date.parse(`${clean}T23:59:59+05:30`);
  return Number.isFinite(ms) ? ms : null;
}

function computeNextKathaStatus(params: {
  remainingBalancePaise: number;
  totalPaidPaise: number;
  dueAtMs: number | null;
  nowMs?: number;
}): "open" | "partial" | "overdue" | "settled" {
  const nowMs = params.nowMs ?? Date.now();
  if (params.remainingBalancePaise <= 0) return "settled";
  if (params.dueAtMs && params.dueAtMs < nowMs) return "overdue";
  if (params.totalPaidPaise > 0) return "partial";
  return "open";
}

function makeKathaNumber(shopId: string, dateIst: string): string {
  const shopCode = (shopId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4) || "SHOP").padEnd(
    4,
    "X"
  );
  const yymmdd = dateIst.replace(/-/g, "").slice(2);
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `KTH-${shopCode}-${yymmdd}-${rand}`;
}

function maskEmail(email: string): string {
  const clean = String(email || "").trim();
  const idx = clean.indexOf("@");
  if (idx <= 1) return clean ? `***${clean.slice(Math.max(0, idx))}` : "";
  return `${clean[0]}***${clean.slice(idx)}`;
}

export function registerKathaRoutes(app: Express, deps: KathaRouteDeps) {
  const {
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    isVerifiedAdmin,
    signVerificationToken,
    roundRupees,
  } = deps;

  async function requireVerifiedShopkeeperOrAdmin(
    req: Request,
    res: Response,
    requestedShopId?: string
  ): Promise<{
    authUser: { uid: string; email: string; idToken: string; phoneNumber?: string };
    shopId: string;
    isAdmin: boolean;
    callerProfile: Record<string, any> | null;
  } | null> {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return null;
    }

    const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
    if (callerProfile?.isBlocked === true) {
      res.status(403).json({
        code: "ACCOUNT_BLOCKED",
        error: "Your account is currently suspended.",
      });
      return null;
    }

    const admin = await isVerifiedAdmin(authUser);
    const cleanShopId = String(requestedShopId || authUser.uid).trim();
    if (!isValidFirestoreId(cleanShopId)) {
      res.status(400).json({ error: "Valid shopId is required." });
      return null;
    }

    if (!admin) {
      if (callerProfile?.role !== "shopkeeper" || cleanShopId !== authUser.uid) {
        res.status(403).json({
          code: "KATHA_ACCESS_DENIED",
          error: "Only the owning Shopkeeper can access this shop's Digital Katha records.",
        });
        return null;
      }
    }

    return { authUser, shopId: cleanShopId, isAdmin: admin, callerProfile };
  }

  // POST /api/katha/shopkeeper/lookup-customer
  // Identifies customer cleanly by normalized 10-digit Indian mobile within THIS shop only,
  // checks deterministic kathaOpenLocks sentinel, and safely checks registered customerLookupKeys.
  app.post(
    "/api/katha/shopkeeper/lookup-customer",
    createRateLimiter("katha-lookup-customer", 35, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const mobileRes = normalizeIndianMobile(req.body?.mobile || "");
        if (!mobileRes.ok) {
          res.status(400).json({
            code: "INVALID_MOBILE",
            error: "Enter a valid 10-digit Indian mobile number starting with 6–9.",
          });
          return;
        }

        const kathaCustomerId = `kc_${ctx.shopId}_${mobileRes.normalized}`.slice(0, 128);
        const lockId = `${ctx.shopId}_${kathaCustomerId}`.slice(0, 128);
        const phoneHashKey = `ph_${sha256Hex(`phone:${mobileRes.normalized}`).slice(0, 40)}`;

        const [existingKathaCustomer, openLockDoc, lookupKeyDoc] = await Promise.all([
          fetchFirestoreDocument("kathaCustomers", kathaCustomerId, ctx.authUser.idToken),
          fetchFirestoreDocument("kathaOpenLocks", lockId, ctx.authUser.idToken),
          fetchFirestoreDocument("customerLookupKeys", phoneHashKey, ctx.authUser.idToken),
        ]);

        let openRecord: Record<string, any> | null = null;
        if (openLockDoc?.recordId) {
          openRecord = await fetchFirestoreDocument(
            "kathaRecords",
            String(openLockDoc.recordId),
            ctx.authUser.idToken
          );
        }

        res.json({
          ok: true,
          normalizedPhone: mobileRes.normalized,
          kathaCustomerId,
          lockId,
          existingKathaCustomer: existingKathaCustomer
            ? {
                kathaCustomerId,
                customerName: existingKathaCustomer.customerName || "",
                nickname: existingKathaCustomer.nickname || "",
                alternatePhone: existingKathaCustomer.alternatePhone || "",
                address: existingKathaCustomer.address || "",
                registeredCustomerId: existingKathaCustomer.registeredCustomerId || "",
                totalRecordsCount: Number(existingKathaCustomer.totalRecordsCount || 0),
              }
            : null,
          hasOpenRecord: Boolean(openLockDoc && openRecord && openRecord.status !== "closed"),
          openRecord:
            openLockDoc && openRecord && openRecord.status !== "closed"
              ? {
                  recordId: String(openRecord.recordId || openLockDoc.recordId),
                  kathaNumber: String(openRecord.kathaNumber || ""),
                  status: String(openRecord.status || "open"),
                  remainingBalance: roundRupees(Number(openRecord.remainingBalance || 0)),
                  totalCreditAmount: roundRupees(Number(openRecord.totalCreditAmount || 0)),
                  totalPaidAmount: roundRupees(Number(openRecord.totalPaidAmount || 0)),
                  dueDate: String(openRecord.dueDate || ""),
                }
              : null,
          registeredMatch: lookupKeyDoc?.customerId
            ? {
                uid: String(lookupKeyDoc.customerId),
                displayName: String(lookupKeyDoc.displayName || "VillageMart Customer"),
                maskedHint: String(lookupKeyDoc.maskedHint || ""),
              }
            : null,
        });
      } catch {
        res.status(500).json({ error: "Unable to look up Katha customer right now." });
      }
    }
  );

  type ValidatedItemsSuccess = {
    ok: true;
    items: Array<{
      itemType: "product" | "custom";
      productId: string;
      productName: string;
      productImageUrl: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      lineTotal: number;
      lineTotalPaise: number;
    }>;
    subtotalPaise: number;
    subtotalAmount: number;
    summary: string;
  };
  type ValidatedItemsFailure = { ok: false; error: string };

  // Validate & compute line items authoritatively in integer paise
  async function validateAndPriceItems(
    rawItems: any[],
    shopId: string,
    idToken: string
  ): Promise<ValidatedItemsSuccess | ValidatedItemsFailure> {
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
      return { ok: false, error: "Provide between 1 and 50 purchase items." };
    }

    const validatedItems: Array<{
      itemType: "product" | "custom";
      productId: string;
      productName: string;
      productImageUrl: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      lineTotal: number;
      lineTotalPaise: number;
    }> = [];

    let subtotalPaise = 0;

    for (const item of rawItems) {
      const itemType: "product" | "custom" = item?.itemType === "product" ? "product" : "custom";
      const quantity = Number(item?.quantity || 0);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
        return { ok: false, error: "Every item must have a valid quantity greater than 0." };
      }

      let productId = String(item?.productId || "").trim().slice(0, 128);
      let productName = String(item?.productName || "").trim().slice(0, 120);
      let productImageUrl = "";
      let unit = String(item?.unit || "pcs").trim().slice(0, 24) || "pcs";
      let unitPrice = roundRupees(Number(item?.unitPrice || 0));

      if (itemType === "product" && productId && isValidFirestoreId(productId)) {
        const productDoc = await fetchFirestoreDocument("products", productId, idToken);
        if (!productDoc || String(productDoc.shopId || "") !== shopId) {
          return { ok: false, error: "Selected shop product does not belong to your shop." };
        }
        productName = productName || String(productDoc.name || "Shop Product").slice(0, 120);
        productImageUrl =
          typeof productDoc.imageUrl === "string" ? productDoc.imageUrl.slice(0, 500) : "";
        unit = unit || String(productDoc.unit || "pcs").slice(0, 24);
        if (!(unitPrice > 0)) {
          unitPrice = roundRupees(Number(productDoc.price || 0));
        }
      } else {
        productId = "";
      }

      if (!productName || productName.length < 1) {
        return { ok: false, error: "Every purchase item needs a name." };
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0.5 || unitPrice > 500000) {
        return { ok: false, error: `Invalid unit price for "${productName}".` };
      }

      const unitPricePaise = toPaise(unitPrice);
      const lineTotalPaise = Math.round(quantity * unitPricePaise);
      if (lineTotalPaise <= 0 || lineTotalPaise > 500000000) {
        return { ok: false, error: `Line total out of allowed bounds for "${productName}".` };
      }

      subtotalPaise += lineTotalPaise;
      validatedItems.push({
        itemType,
        productId,
        productName,
        productImageUrl,
        quantity: Math.round(quantity * 1000) / 1000,
        unit,
        unitPrice: paiseToRupees(unitPricePaise),
        lineTotal: paiseToRupees(lineTotalPaise),
        lineTotalPaise,
      });
    }

    const summary = validatedItems
      .slice(0, 3)
      .map((i) => `${i.quantity}${i.unit ? ` ${i.unit}` : ""} ${i.productName}`)
      .join(", ")
      .concat(validatedItems.length > 3 ? ` +${validatedItems.length - 3} more` : "")
      .slice(0, 240);

    return {
      ok: true,
      items: validatedItems,
      subtotalPaise,
      subtotalAmount: paiseToRupees(subtotalPaise),
      summary,
    };
  }

  // POST /api/katha/shopkeeper/create-record
  // Enforces 1 OPEN record per (shopId, customer), normalizes mobile, calculates optional initial bill.
  app.post(
    "/api/katha/shopkeeper/create-record",
    createRateLimiter("katha-create-record", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const {
          mobile,
          alternatePhone,
          customerName,
          nickname,
          address,
          registeredCustomerId,
          dueDate,
          creditLimit,
          notes,
          initialItems,
          billReference,
          billNote,
        } = req.body || {};

        const mobileRes = normalizeIndianMobile(mobile || "");
        if (!mobileRes.ok) {
          res.status(400).json({
            code: "INVALID_MOBILE",
            error: "A valid 10-digit mobile number is required to open a Katha record.",
          });
          return;
        }

        let cleanAltPhone = "";
        if (alternatePhone && String(alternatePhone).trim()) {
          const altRes = normalizeIndianMobile(String(alternatePhone));
          if (!altRes.ok) {
            res.status(400).json({ error: "Alternate phone must be a valid 10-digit mobile number." });
            return;
          }
          cleanAltPhone = altRes.normalized;
        }

        const kathaCustomerId = `kc_${ctx.shopId}_${mobileRes.normalized}`.slice(0, 128);
        const lockId = `${ctx.shopId}_${kathaCustomerId}`.slice(0, 128);

        // Enforce strict 1 OPEN record per customer per shop
        const existingLock = await fetchFirestoreDocument(
          "kathaOpenLocks",
          lockId,
          ctx.authUser.idToken
        );
        if (existingLock) {
          res.status(409).json({
            code: "DUPLICATE_OPEN_KATHA",
            error: `This customer already has an OPEN Katha record (${existingLock.kathaNumber || existingLock.recordId}) in your shop. Add purchases or close it first.`,
            existingRecordId: existingLock.recordId,
          });
          return;
        }

        const existingCust = await fetchFirestoreDocument(
          "kathaCustomers",
          kathaCustomerId,
          ctx.authUser.idToken
        );

        const shopDoc = await fetchFirestoreDocument("shops", ctx.shopId, ctx.authUser.idToken);
        const shopName = String(shopDoc?.name || "Village Shop").slice(0, 140);
        const shopLocation = String(shopDoc?.address || "").trim().slice(0, 200);
        const shopLogoUrl = String(shopDoc?.imageUrl || shopDoc?.logoUrl || "").trim().slice(0, 500);

        let parsedPurchase: ValidatedItemsSuccess | null = null;
        if (Array.isArray(initialItems) && initialItems.length > 0) {
          const check = await validateAndPriceItems(
            initialItems,
            ctx.shopId,
            ctx.authUser.idToken
          );
          if (!check.ok) {
            res.status(400).json({ error: (check as ValidatedItemsFailure).error });
            return;
          }
          parsedPurchase = check as ValidatedItemsSuccess;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(4).toString("hex").toLowerCase();
        const recordId = `krec_${nowMs.toString(36)}_${randHex}`;
        const kathaNumber = makeKathaNumber(ctx.shopId, dateIst);

        const subtotalPaise = parsedPurchase ? parsedPurchase.subtotalPaise : 0;
        const subtotalAmount = parsedPurchase ? parsedPurchase.subtotalAmount : 0;
        const dueAtMs = parseDueDateIstEndMs(dueDate);
        const cleanDueDate = dueAtMs ? String(dueDate).trim() : "";

        const resolvedLimit =
          creditLimit !== undefined && creditLimit !== null && Number(creditLimit) > 0
            ? roundRupees(Math.min(5000000, Number(creditLimit)))
            : null;

        if (resolvedLimit !== null && subtotalAmount > resolvedLimit) {
          res.status(400).json({
            code: "CREDIT_LIMIT_EXCEEDED",
            error: `Initial bill ₹${subtotalAmount} exceeds configured credit limit ₹${resolvedLimit}.`,
          });
          return;
        }

        const finalName =
          String(customerName || "").trim().slice(0, 120) ||
          String(existingCust?.customerName || "").trim().slice(0, 120) ||
          `Customer (${mobileRes.normalized.slice(-4)})`;
        const finalNickname =
          String(nickname || "").trim().slice(0, 80) ||
          String(existingCust?.nickname || "").trim().slice(0, 80);
        const finalAddress =
          String(address || "").trim().slice(0, 300) ||
          String(existingCust?.address || "").trim().slice(0, 300);
        let resolvedRegUid =
          (registeredCustomerId && isValidFirestoreId(String(registeredCustomerId))
            ? String(registeredCustomerId)
            : "") || String(existingCust?.registeredCustomerId || "");
        if (!resolvedRegUid) {
          const phoneHashKey = `ph_${sha256Hex(`phone:${mobileRes.normalized}`).slice(0, 40)}`;
          const lookupKeyDoc = await fetchFirestoreDocument(
            "customerLookupKeys",
            phoneHashKey,
            ctx.authUser.idToken
          );
          if (lookupKeyDoc?.customerId && isValidFirestoreId(String(lookupKeyDoc.customerId))) {
            resolvedRegUid = String(lookupKeyDoc.customerId);
          }
        }
        const finalRegUid = resolvedRegUid;

        const status = computeNextKathaStatus({
          remainingBalancePaise: subtotalPaise,
          totalPaidPaise: 0,
          dueAtMs,
          nowMs,
        });

        const purchaseId = parsedPurchase ? `kpur_${nowMs.toString(36)}_${randHex}` : "";

        const verificationToken = signVerificationToken({
          op: "create_katha",
          shopId: ctx.shopId,
          recordId,
          kathaNumber,
          kathaCustomerId,
          subtotalPaise,
          iat: nowMs,
        });

        const linkStatus = finalRegUid ? "linked_registered" : "walkin";
        res.json({
          ok: true,
          recordId,
          kathaNumber,
          lockId,
          kathaCustomerId,
          shopId: ctx.shopId,
          shopName,
          shopLocation,
          shopLogoUrl,
          normalizedPhone: mobileRes.normalized,
          alternatePhone: cleanAltPhone || String(existingCust?.alternatePhone || ""),
          customerName: finalName,
          nickname: finalNickname,
          address: finalAddress,
          registeredCustomerId: finalRegUid,
          linkStatus,
          linkedAtMs: finalRegUid ? nowMs : null,
          creditLimit: resolvedLimit,
          dueDate: cleanDueDate,
          dueAtMs,
          notes: String(notes || "").trim().slice(0, 500),
          status: status === "settled" ? "open" : status,
          dateIst,
          totalCreditAmount: subtotalAmount,
          totalCreditPaise: subtotalPaise,
          remainingBalance: subtotalAmount,
          remainingBalancePaise: subtotalPaise,
          initialPurchase: parsedPurchase
            ? {
                purchaseId,
                dateIst,
                billReference: String(billReference || "").trim().slice(0, 80),
                billNote: String(billNote || "").trim().slice(0, 400),
                items: parsedPurchase.items,
                subtotalAmount,
                subtotalPaise,
                summary: parsedPurchase.summary,
              }
            : null,
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not prepare Katha record." });
      }
    }
  );

  // POST /api/katha/shopkeeper/add-purchase
  // Multi-item server-verified credit purchase calculator + ledger update payload
  app.post(
    "/api/katha/shopkeeper/add-purchase",
    createRateLimiter("katha-add-purchase", 40, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, items, billReference, billNote } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot add credit purchases to a closed Katha record." });
          return;
        }

        const pricedRaw = await validateAndPriceItems(items, ctx.shopId, ctx.authUser.idToken);
        if (!pricedRaw.ok) {
          res.status(400).json({ error: (pricedRaw as ValidatedItemsFailure).error });
          return;
        }
        const priced = pricedRaw as ValidatedItemsSuccess;

        const prevCreditPaise = Number(
          recordDoc.totalCreditPaise ?? toPaise(Number(recordDoc.totalCreditAmount || 0))
        );
        const prevPaidPaise = Number(
          recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))
        );
        const prevRemainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );

        const newCreditPaise = prevCreditPaise + priced.subtotalPaise;
        const newRemainingPaise = Math.max(0, newCreditPaise - prevPaidPaise);
        const creditLimit =
          typeof recordDoc.creditLimit === "number" && recordDoc.creditLimit > 0
            ? recordDoc.creditLimit
            : null;
        if (creditLimit !== null && paiseToRupees(newRemainingPaise) > creditLimit) {
          res.status(400).json({
            code: "CREDIT_LIMIT_EXCEEDED",
            error: `Adding ₹${priced.subtotalAmount} raises balance to ₹${paiseToRupees(
              newRemainingPaise
            )}, exceeding credit limit ₹${creditLimit}.`,
          });
          return;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(4).toString("hex").toLowerCase();
        const purchaseId = `kpur_${nowMs.toString(36)}_${randHex}`;
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: newRemainingPaise,
          totalPaidPaise: prevPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
          nowMs,
        });

        const verificationToken = signVerificationToken({
          op: "add_purchase",
          shopId: ctx.shopId,
          recordId: cleanRecordId,
          purchaseId,
          subtotalPaise: priced.subtotalPaise,
          newCreditPaise,
          newRemainingPaise,
          iat: nowMs,
        });

        res.json({
          ok: true,
          purchaseId,
          dateIst,
          items: priced.items,
          subtotalAmount: priced.subtotalAmount,
          subtotalPaise: priced.subtotalPaise,
          previousBalance: paiseToRupees(prevRemainingPaise),
          newBalance: paiseToRupees(newRemainingPaise),
          totalCreditAmount: paiseToRupees(newCreditPaise),
          totalCreditPaise: newCreditPaise,
          remainingBalance: paiseToRupees(newRemainingPaise),
          remainingBalancePaise: newRemainingPaise,
          nextStatus,
          lastPurchaseSummary: priced.summary,
          billReference: String(billReference || "").trim().slice(0, 80),
          billNote: String(billNote || "").trim().slice(0, 400),
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not calculate Katha purchase." });
      }
    }
  );

  // POST /api/katha/shopkeeper/record-cash
  // Mandatory cash confirmation + overpayment guard + unique receipt generation
  app.post(
    "/api/katha/shopkeeper/record-cash",
    createRateLimiter("katha-record-cash", 35, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, amount, cashConfirmed, notes } = req.body || {};
        const cleanRecordId = typeof recordId === "string" ? recordId.trim() : "";
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }
        if (cashConfirmed !== true) {
          res.status(400).json({ error: "Please confirm exact cash has been received in hand." });
          return;
        }

        const numericAmount = typeof amount === "number" ? amount : Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 5_000_000) {
          res.status(400).json({ error: "Cash payment amount must be a valid amount greater than ₹0." });
          return;
        }
        const amountPaise = toPaise(numericAmount);
        if (amountPaise <= 0) {
          res.status(400).json({ error: "Cash payment amount must be greater than ₹0." });
          return;
        }
        const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 300) : "";

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot record payment on an already closed Katha record." });
          return;
        }
        if (
          String(recordDoc.recordId || "") !== cleanRecordId ||
          !isValidFirestoreId(String(recordDoc.kathaCustomerId || "")) ||
          String(recordDoc.normalizedPhone || "").length !== 10 ||
          String(recordDoc.kathaNumber || "").length < 6
        ) {
          res.status(400).json({
            code: "INVALID_KATHA_RECORD_FIELDS",
            error: "Katha record metadata is incomplete and cannot accept a payment update.",
          });
          return;
        }

        const remainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        if (remainingPaise <= 0) {
          res.status(400).json({ error: "This Katha record already has ₹0 remaining balance." });
          return;
        }
        if (amountPaise > remainingPaise) {
          res.status(400).json({
            code: "OVERPAYMENT_BLOCKED",
            error: `Payment ₹${paiseToRupees(amountPaise)} exceeds remaining balance ₹${paiseToRupees(
              remainingPaise
            )}.`,
          });
          return;
        }

        const totalPaidPaise =
          Number(recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))) +
          amountPaise;
        const cashPaidPaise =
          Number(recordDoc.cashPaidPaise ?? toPaise(Number(recordDoc.cashPaidAmount || 0))) +
          amountPaise;
        const balanceAfterPaise = Math.max(0, remainingPaise - amountPaise);
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: balanceAfterPaise,
          totalPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
        });

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const yymmdd = getIstCompactYymmdd(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toUpperCase();
        const paymentId = `kpay_cash_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptId = `krcpt_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptNumber = `CASH-KTH-${yymmdd}-${randHex}`;

        const verificationToken = signVerificationToken({
          op: "record_cash",
          shopId: ctx.shopId,
          recordId: cleanRecordId,
          paymentId,
          amountPaise,
          balanceAfterPaise,
          receiptNumber,
          iat: nowMs,
        });

        res.json({
          ok: true,
          paymentId,
          receiptId,
          receiptNumber,
          dateIst,
          issuedAtIst: getIstDateTimeLabel(nowMs),
          amount: paiseToRupees(amountPaise),
          amountPaise,
          balanceBefore: paiseToRupees(remainingPaise),
          balanceAfter: paiseToRupees(balanceAfterPaise),
          balanceAfterPaise,
          totalPaidAmount: paiseToRupees(totalPaidPaise),
          totalPaidPaise,
          cashPaidAmount: paiseToRupees(cashPaidPaise),
          cashPaidPaise,
          nextStatus,
          notes: cleanNotes,
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not process cash collection." });
      }
    }
  );

  // Quarantined Online Payment Endpoints — Strictly Physical Shop Cash Only Policy
  const onlineDisabledHandler = (_req: Request, res: Response) => {
    res.status(410).json({
      code: "ONLINE_KATHA_DISABLED",
      error:
        "Online Katha payments and payment links are disabled. Please settle Katha balances strictly via physical cash at the shop.",
    });
  };
  app.post("/api/katha/shopkeeper/record-online", onlineDisabledHandler);
  app.post("/api/katha/shopkeeper/review-online-proof", onlineDisabledHandler);
  app.post("/api/katha/payment-links/create", onlineDisabledHandler);
  app.post("/api/katha/pay-link/unlock", onlineDisabledHandler);
  app.post("/api/katha/pay-link/prepare-proof", onlineDisabledHandler);

  // POST /api/katha/shopkeeper/close-record
  // Blocks closing if remainingBalancePaise > 0; prepares closure receipt & lock release
  app.post(
    "/api/katha/shopkeeper/close-record",
    createRateLimiter("katha-close-record", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, closureNote } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "This Katha record is already closed and archived." });
          return;
        }

        const remainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        if (remainingPaise > 0) {
          res.status(400).json({
            code: "BALANCE_NOT_ZERO",
            error: `Cannot close Katha while ₹${paiseToRupees(
              remainingPaise
            )} remains unpaid. Collect physical cash settlement first.`,
          });
          return;
        }

        const nowMs = Date.now();
        const yymmdd = getIstCompactYymmdd(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toUpperCase();
        const receiptId = `kclose_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptNumber = `KTH-CLOSE-${yymmdd}-${randHex}`;
        const lockId = `${ctx.shopId}_${String(recordDoc.kathaCustomerId || "")}`.slice(0, 128);

        res.json({
          ok: true,
          recordId: cleanRecordId,
          lockId,
          receiptId,
          receiptNumber,
          dateIst: getIstDateString(nowMs),
          issuedAtIst: getIstDateTimeLabel(nowMs),
          closureNote: String(closureNote || "Full balance settled in cash and closed cleanly.")
            .trim()
            .slice(0, 300),
        });
      } catch {
        res.status(500).json({ error: "Could not prepare Katha closure." });
      }
    }
  );

  // POST /api/katha/shopkeeper/prepare-adjustment
  // Validates separate append-only item return or balance correction (never edits original rows)
  app.post(
    "/api/katha/shopkeeper/prepare-adjustment",
    createRateLimiter("katha-prepare-adjustment", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, adjustmentType, amount, reason, referencePurchaseId } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }
        if (
          adjustmentType !== "item_return" &&
          adjustmentType !== "correction_credit" &&
          adjustmentType !== "correction_debit"
        ) {
          res.status(400).json({ error: "Select a valid adjustment type." });
          return;
        }
        const cleanReason = String(reason || "").trim().slice(0, 400);
        if (cleanReason.length < 2) {
          res.status(400).json({ error: "Provide a clear reason for this ledger adjustment." });
          return;
        }
        const amountPaise = toPaise(Number(amount || 0));
        if (amountPaise <= 0 || amountPaise > 500000000) {
          res.status(400).json({ error: "Adjustment amount must be greater than ₹0." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot adjust an already closed Katha record." });
          return;
        }

        const prevCreditPaise = Number(
          recordDoc.totalCreditPaise ?? toPaise(Number(recordDoc.totalCreditAmount || 0))
        );
        const prevPaidPaise = Number(
          recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))
        );
        const prevRemainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        const prevAdjPaise = Number(
          recordDoc.totalAdjustmentPaise ?? toPaise(Number(recordDoc.totalAdjustmentAmount || 0))
        );

        const isReduction =
          adjustmentType === "item_return" || adjustmentType === "correction_credit";
        if (isReduction && amountPaise > prevRemainingPaise) {
          res.status(400).json({
            error: `Return/credit adjustment ₹${paiseToRupees(
              amountPaise
            )} cannot exceed remaining balance ₹${paiseToRupees(prevRemainingPaise)}.`,
          });
          return;
        }

        const newCreditPaise = isReduction
          ? Math.max(prevPaidPaise, prevCreditPaise - amountPaise)
          : prevCreditPaise + amountPaise;
        const newRemainingPaise = isReduction
          ? Math.max(0, prevRemainingPaise - amountPaise)
          : prevRemainingPaise + amountPaise;
        const signedAdjPaise = isReduction ? prevAdjPaise - amountPaise : prevAdjPaise + amountPaise;

        const creditLimit =
          typeof recordDoc.creditLimit === "number" && recordDoc.creditLimit > 0
            ? recordDoc.creditLimit
            : null;
        if (!isReduction && creditLimit !== null && paiseToRupees(newRemainingPaise) > creditLimit) {
          res.status(400).json({
            error: `Adjustment exceeds configured credit limit ₹${creditLimit}.`,
          });
          return;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toLowerCase();
        const adjustmentId = `kadj_${nowMs.toString(36)}_${randHex}`;
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: newRemainingPaise,
          totalPaidPaise: prevPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
          nowMs,
        });

        res.json({
          ok: true,
          adjustmentId,
          adjustmentType,
          reason: cleanReason,
          referencePurchaseId:
            referencePurchaseId && isValidFirestoreId(String(referencePurchaseId))
              ? String(referencePurchaseId)
              : "",
          amount: paiseToRupees(amountPaise),
          amountPaise,
          previousBalance: paiseToRupees(prevRemainingPaise),
          newBalance: paiseToRupees(newRemainingPaise),
          totalCreditAmount: paiseToRupees(newCreditPaise),
          totalCreditPaise: newCreditPaise,
          remainingBalance: paiseToRupees(newRemainingPaise),
          remainingBalancePaise: newRemainingPaise,
          totalAdjustmentAmount: Math.round(signedAdjPaise) / 100,
          totalAdjustmentPaise: signedAdjPaise,
          nextStatus,
          dateIst,
          verificationToken: signVerificationToken({
            op: "katha_adjustment",
            shopId: ctx.shopId,
            recordId: cleanRecordId,
            adjustmentId,
            amountPaise,
            newRemainingPaise,
            iat: nowMs,
          }),
        });
      } catch {
        res.status(500).json({ error: "Could not calculate Katha adjustment." });
      }
    }
  );

  // POST /api/katha/customer/claim-request
  // Scenario 3: Walk-in customer verifies mobile via Firebase Phone Auth OTP, looks up ONLY their exact shop lock,
  // and prepares a kathaClaimRequests payload for explicit Shop Owner or Admin approval.
  app.post(
    "/api/katha/customer/claim-request",
    createRateLimiter("katha-customer-claim", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Please sign in with your VillageMart account first." });
        return;
      }

      try {
        const cleanShopId = String(req.body?.shopId || "").trim();
        if (!isValidFirestoreId(cleanShopId)) {
          res.status(400).json({ error: "Please select a valid VillageMart shop." });
          return;
        }

        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        const requestedRes = normalizeIndianMobile(String(req.body?.mobile || ""));
        const authPhoneRes = normalizeIndianMobile(authUser.phoneNumber || "");
        const profilePhoneRes = normalizeIndianMobile(String(callerProfile?.phone || ""));

        let phone10 = "";
        let otpVerifiedProvider: "firebase_phone" | "account_phone" = "firebase_phone";

        if (requestedRes.ok) {
          if (authPhoneRes.ok && authPhoneRes.normalized === requestedRes.normalized) {
            phone10 = requestedRes.normalized;
            otpVerifiedProvider = "firebase_phone";
          } else if (profilePhoneRes.ok && profilePhoneRes.normalized === requestedRes.normalized) {
            phone10 = requestedRes.normalized;
            otpVerifiedProvider = "account_phone";
          } else {
            res.status(403).json({
              code: "PHONE_MISMATCH_OR_UNVERIFIED",
              error:
                "Please enter the mobile number saved in your VillageMart Profile, or verify it via SMS OTP.",
            });
            return;
          }
        } else if (authPhoneRes.ok) {
          phone10 = authPhoneRes.normalized;
          otpVerifiedProvider = "firebase_phone";
        } else if (profilePhoneRes.ok) {
          phone10 = profilePhoneRes.normalized;
          otpVerifiedProvider = "account_phone";
        } else {
          res.status(403).json({
            code: "OTP_PHONE_REQUIRED",
            error:
              "Please save your mobile number in your VillageMart Profile or complete OTP mobile verification first.",
          });
          return;
        }

        const kathaCustomerId = `kc_${cleanShopId}_${phone10}`.slice(0, 128);
        const lockId = `${cleanShopId}_${kathaCustomerId}`.slice(0, 128);

        const [lockDoc, shopDoc] = await Promise.all([
          fetchFirestoreDocument("kathaOpenLocks", lockId, authUser.idToken),
          fetchFirestoreDocument("shops", cleanShopId, authUser.idToken),
        ]);

        if (!shopDoc) {
          res.status(404).json({ error: "Selected shop could not be found." });
          return;
        }
        if (!lockDoc || !lockDoc.recordId) {
          res.status(404).json({
            code: "NO_WALKIN_KATHA_FOUND",
            error: `No active walk-in Katha record found at ${
              shopDoc.name || "this shop"
            } for mobile +91 ${phone10}.`,
          });
          return;
        }

        // Check if this record is already linked to the signed-in customer
        const linkedRecord = await fetchFirestoreDocument(
          "kathaRecords",
          String(lockDoc.recordId),
          authUser.idToken
        );
        if (
          linkedRecord &&
          String(linkedRecord.registeredCustomerId || "") === authUser.uid &&
          linkedRecord.linkStatus !== "walkin"
        ) {
          res.status(409).json({
            code: "ALREADY_LINKED",
            error: `Katha ${lockDoc.kathaNumber || linkedRecord.kathaNumber} at ${
              shopDoc.name || "this shop"
            } is already linked to your account.`,
          });
          return;
        }

        const nowMs = Date.now();
        const claimId = `kclm_${cleanShopId}_${phone10}_${authUser.uid.slice(0, 8)}`.slice(0, 128);
        const existingClaim = await fetchFirestoreDocument(
          "kathaClaimRequests",
          claimId,
          authUser.idToken
        );
        if (existingClaim?.status === "pending_shop_approval") {
          res.status(409).json({
            code: "CLAIM_ALREADY_PENDING",
            error: "A verification request for this shop Katha is already awaiting shop approval.",
          });
          return;
        }
        if (existingClaim?.status === "approved") {
          res.status(409).json({
            code: "ALREADY_LINKED",
            error: "This shop Katha is already linked to your account.",
          });
          return;
        }

        res.json({
          ok: true,
          claimId,
          shopId: cleanShopId,
          shopName: String(shopDoc.name || "Village Shop").slice(0, 140),
          recordId: String(lockDoc.recordId),
          kathaNumber: String(lockDoc.kathaNumber || ""),
          kathaCustomerId: String(lockDoc.kathaCustomerId || kathaCustomerId),
          customerUid: authUser.uid,
          customerName: String(
            callerProfile?.name || authUser.email?.split("@")[0] || "Customer"
          ).slice(0, 120),
          customerEmailMasked: maskEmail(authUser.email),
          verifiedPhone: phone10,
          otpVerifiedProvider,
          dateIst: getIstDateString(nowMs),
          verificationToken: signVerificationToken({
            op: "katha_claim",
            claimId,
            shopId: cleanShopId,
            recordId: String(lockDoc.recordId),
            uid: authUser.uid,
            phone10,
            iat: nowMs,
          }),
        });
      } catch {
        res.status(500).json({ error: "Unable to prepare walk-in Katha claim request." });
      }
    }
  );

  // POST /api/katha/claims/review
  // Shopkeeper or Admin approves/rejects a Scenario 3 OTP-verified walk-in claim
  app.post(
    "/api/katha/claims/review",
    createRateLimiter("katha-claims-review", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { claimId, decision, decisionNote } = req.body || {};
        const cleanClaimId = String(claimId || "").trim();
        if (!isValidFirestoreId(cleanClaimId)) {
          res.status(400).json({ error: "Valid claimId is required." });
          return;
        }
        if (decision !== "approve" && decision !== "reject") {
          res.status(400).json({ error: "Decision must be approve or reject." });
          return;
        }

        const claimDoc = await fetchFirestoreDocument(
          "kathaClaimRequests",
          cleanClaimId,
          ctx.authUser.idToken
        );
        if (!claimDoc || String(claimDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Claim request not found for this shop." });
          return;
        }
        if (claimDoc.status !== "pending_shop_approval") {
          res.status(400).json({ error: "This claim request has already been reviewed." });
          return;
        }

        const cleanNote = String(decisionNote || "").trim().slice(0, 300);
        if (decision === "reject" && !cleanNote) {
          res.status(400).json({ error: "Please provide a brief reason for rejecting this claim." });
          return;
        }

        res.json({
          ok: true,
          claimId: cleanClaimId,
          decision,
          shopId: ctx.shopId,
          recordId: String(claimDoc.recordId || ""),
          kathaNumber: String(claimDoc.kathaNumber || ""),
          kathaCustomerId: String(claimDoc.kathaCustomerId || ""),
          customerUid: String(claimDoc.customerUid || ""),
          verifiedPhone: String(claimDoc.verifiedPhone || ""),
          reviewedByRole: ctx.isAdmin ? "admin" : "shopkeeper",
          decisionNote:
            cleanNote ||
            (decision === "approve"
              ? "Verified OTP phone and approved customer portal linking."
              : "Claim rejected."),
          linkedAtMs: Date.now(),
          dateIst: getIstDateString(),
        });
      } catch {
        res.status(500).json({ error: "Unable to process Katha claim decision." });
      }
    }
  );
}
