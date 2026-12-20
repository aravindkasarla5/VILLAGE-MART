import crypto from "node:crypto";
import type { Express, Request, Response } from "express";

export const SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT = 2;

export interface ServerMembershipTheme {
  id: string;
  name: string;
  hex: string;
  accentHex: string;
  gradientCss: string;
  badgeBg: string;
}

export const SERVER_MEMBERSHIP_COLOR_THEMES: ServerMembershipTheme[] = [
  {
    id: "emerald_forest",
    name: "Emerald Forest",
    hex: "#065F46",
    accentHex: "#10B981",
    gradientCss: "linear-gradient(135deg, #064E3B 0%, #059669 100%)",
    badgeBg: "#ECFDF5",
  },
  {
    id: "royal_sapphire",
    name: "Royal Sapphire",
    hex: "#1E3A8A",
    accentHex: "#3B82F6",
    gradientCss: "linear-gradient(135deg, #172554 0%, #1D4ED8 100%)",
    badgeBg: "#EFF6FF",
  },
  {
    id: "deep_amethyst",
    name: "Deep Amethyst",
    hex: "#581C87",
    accentHex: "#A855F7",
    gradientCss: "linear-gradient(135deg, #3B0764 0%, #7E22CE 100%)",
    badgeBg: "#FAF5FF",
  },
  {
    id: "crimson_velvet",
    name: "Crimson Velvet",
    hex: "#881337",
    accentHex: "#F43F5E",
    gradientCss: "linear-gradient(135deg, #4C0519 0%, #BE123C 100%)",
    badgeBg: "#FFF1F2",
  },
  {
    id: "burnt_amber",
    name: "Burnt Amber",
    hex: "#78350F",
    accentHex: "#F59E0B",
    gradientCss: "linear-gradient(135deg, #451A03 0%, #B45309 100%)",
    badgeBg: "#FFFBEB",
  },
  {
    id: "teal_lagoon",
    name: "Teal Lagoon",
    hex: "#115E59",
    accentHex: "#14B8A6",
    gradientCss: "linear-gradient(135deg, #042F2E 0%, #0F766E 100%)",
    badgeBg: "#F0FDFA",
  },
  {
    id: "indigo_slate",
    name: "Indigo Slate",
    hex: "#312E81",
    accentHex: "#6366F1",
    gradientCss: "linear-gradient(135deg, #1E1B4B 0%, #4338CA 100%)",
    badgeBg: "#EEF2FF",
  },
  {
    id: "copper_rose",
    name: "Copper Terracotta",
    hex: "#7C2D12",
    accentHex: "#F97316",
    gradientCss: "linear-gradient(135deg, #431407 0%, #C2410C 100%)",
    badgeBg: "#FFF7ED",
  },
  {
    id: "charcoal_gold",
    name: "Charcoal Gold",
    hex: "#1F2937",
    accentHex: "#EAB308",
    gradientCss: "linear-gradient(135deg, #111827 0%, #374151 100%)",
    badgeBg: "#FEFCE8",
  },
  {
    id: "ocean_cyan",
    name: "Ocean Cyan",
    hex: "#164E63",
    accentHex: "#06B6D4",
    gradientCss: "linear-gradient(135deg, #083344 0%, #0E7490 100%)",
    badgeBg: "#ECFEFF",
  },
];

export interface MembershipRouteDeps {
  firebaseConfig: {
    projectId: string;
    apiKey: string;
    firestoreDatabaseId: string;
  };
  createRateLimiter: (bucketName: string, maxRequests: number, windowMs: number) => any;
  verifyFirebaseBearerToken: (
    req: Request
  ) => Promise<{ uid: string; email: string; idToken: string } | null>;
  fetchFirestoreDocument: (
    collectionPath: string,
    docId: string,
    idToken: string
  ) => Promise<Record<string, any> | null>;
  fetchPublicFirestoreDocument: (
    collectionPath: string,
    docId: string
  ) => Promise<Record<string, any> | null>;
  isVerifiedAdmin: (authUser: { uid: string; email: string; idToken: string }) => Promise<boolean>;
  signVerificationToken: (payload: Record<string, unknown>) => string;
  signingSecret: string;
  roundRupees: (val: number) => number;
  normalizeUtr: (raw: string) => string;
  isValidPlausibleUtr: (raw: string, hint?: string) => boolean;
  makeUtrClaimDocId: (utr: string) => string;
  makeHashClaimDocId: (sha256Hex: string) => string;
  computeAuthoritativeShopTotal: (
    shopId: string,
    cartItems: any[],
    idToken: string,
    customerUid?: string
  ) => Promise<{
    ok: boolean;
    total: number;
    comboOriginalTotal: number;
    comboDiscountTotal: number;
    comboSnapshots: any[];
    membershipDiscountAmount?: number;
    membershipOriginalTotal?: number;
    membershipCardId?: string;
    membershipNumber?: string;
    error?: string;
  }>;
}

function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function isValidFirestoreId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function parseFirestoreVal(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(parseFirestoreVal)
      : [];
  }
  if ("mapValue" in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreVal(v);
    }
    return out;
  }
  return undefined;
}

async function listFirestoreCollection(
  collectionPath: string,
  idToken: string,
  firebaseConfig: MembershipRouteDeps["firebaseConfig"]
): Promise<Array<Record<string, any>>> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(collectionPath)) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId
  )}/documents/${encodeURIComponent(collectionPath)}?pageSize=200`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { documents?: Array<{ name: string; fields?: any }> };
    if (!Array.isArray(data.documents)) return [];
    return data.documents.map((d) => {
      const id = String(d.name || "").split("/").pop() || "";
      const out: Record<string, any> = { id };
      if (d.fields) {
        for (const [k, v] of Object.entries(d.fields)) {
          out[k] = parseFirestoreVal(v);
        }
      }
      return out;
    });
  } catch {
    return [];
  }
}

function verifyHmacToken(token: string, signingSecret: string): Record<string, any> | null {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", signingSecret).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return decoded && typeof decoded === "object" ? decoded : null;
  } catch {
    return null;
  }
}

export function calculateAuthoritativeMembershipDiscount(
  eligibleSubtotalRupees: number,
  cardDoc: Record<string, any> | null,
  shopId: string,
  customerUid: string,
  nowMs: number = Date.now()
): {
  isMember: boolean;
  cardId: string;
  membershipNumber: string;
  discountPercent: number;
  eligibleSubtotal: number;
  discountAmount: number;
  netShopTotal: number;
} {
  const eligiblePaise = Math.max(0, Math.round(Number(eligibleSubtotalRupees || 0) * 100));
  const invalidBase = {
    isMember: false,
    cardId: "",
    membershipNumber: "",
    discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
    eligibleSubtotal: eligiblePaise / 100,
    discountAmount: 0,
    netShopTotal: eligiblePaise / 100,
  };

  if (!cardDoc || eligiblePaise <= 0) return invalidBase;
  if (String(cardDoc.status || "") !== "active") return invalidBase;
  if (String(cardDoc.shopId || "") !== String(shopId || "")) return invalidBase;
  if (String(cardDoc.customerId || "") !== String(customerUid || "")) return invalidBase;

  const expiresAtMs = Number(cardDoc.expiresAtMs || 0);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return invalidBase;

  const discountPaise = Math.round((eligiblePaise * SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT) / 100);
  const netPaise = Math.max(0, eligiblePaise - discountPaise);

  return {
    isMember: true,
    cardId: String(cardDoc.cardId || `${shopId}_${customerUid}`),
    membershipNumber: String(cardDoc.membershipNumber || ""),
    discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
    eligibleSubtotal: eligiblePaise / 100,
    discountAmount: discountPaise / 100,
    netShopTotal: netPaise / 100,
  };
}

function makeMembershipCardNumber(shopId: string): string {
  const clean = shopId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const shopCode = (clean.slice(0, 4) || "SHOP").padEnd(4, "X");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `VM-MEM-${shopCode}-${rand}`;
}

export function registerMembershipRoutes(app: Express, deps: MembershipRouteDeps) {
  const {
    firebaseConfig,
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    fetchPublicFirestoreDocument,
    isVerifiedAdmin,
    signVerificationToken,
    signingSecret,
    roundRupees,
    normalizeUtr,
    isValidPlausibleUtr,
    makeUtrClaimDocId,
    makeHashClaimDocId,
    computeAuthoritativeShopTotal,
  } = deps;

  // GET /api/memberships/palette-availability?shopId=...
  // Returns curated themes, which themes are already taken by other shops, and an unused recommendation.
  app.get(
    "/api/memberships/palette-availability",
    createRateLimiter("membership-palette", 40, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const currentShopId = String(req.query.shopId || authUser.uid).trim();
        if (!isValidFirestoreId(currentShopId)) {
          res.status(400).json({ error: "Valid shopId is required." });
          return;
        }
        const allSettings = await listFirestoreCollection(
          "shopMembershipSettings",
          authUser.idToken,
          firebaseConfig
        );

        const usedByOtherShops: Record<string, { shopId: string; shopName: string }> = {};
        for (const doc of allSettings) {
          const sId = String(doc.shopId || doc.id || "");
          const cId = String(doc.cardColorId || "");
          if (sId && cId && sId !== currentShopId) {
            usedByOtherShops[cId] = {
              shopId: sId,
              shopName: String(doc.shopName || "Another Shop").slice(0, 80),
            };
          }
        }

        const recommendedTheme =
          SERVER_MEMBERSHIP_COLOR_THEMES.find((t) => !usedByOtherShops[t.id]) ||
          SERVER_MEMBERSHIP_COLOR_THEMES[
            Math.abs(
              currentShopId.split("").reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)
            ) % SERVER_MEMBERSHIP_COLOR_THEMES.length
          ];

        res.json({
          ok: true,
          themes: SERVER_MEMBERSHIP_COLOR_THEMES,
          usedByOtherShops,
          recommendedTheme,
        });
      } catch {
        res.status(500).json({ error: "Could not load membership palette availability." });
      }
    }
  );

  // POST /api/memberships/shopkeeper/settings
  // Enforces Shop Owner ownership, paid-only price >= ₹1, fixed 2% discount, distinct card color & isolated payment methods.
  app.post(
    "/api/memberships/shopkeeper/settings",
    createRateLimiter("membership-shopkeeper-settings", 25, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const body = (req.body || {}) as {
          shopId?: string;
          shopName?: string;
          shopLogoUrl?: string;
          enabled?: boolean;
          price?: number;
          validityDays?: number;
          termsText?: string;
          renewalsEnabled?: boolean;
          supportedPaymentMethods?: string[];
          cardColorId?: string;
          upiId?: string;
          upiQrUrl?: string;
          cashInstructions?: string;
        };

        const cleanShopId = String(body.shopId || authUser.uid).trim();
        if (!isValidFirestoreId(cleanShopId)) {
          res.status(400).json({ error: "Valid shopId is required." });
          return;
        }

        const admin = await isVerifiedAdmin(authUser);
        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerProfile?.isBlocked === true) {
          res.status(403).json({
            code: "ACCOUNT_BLOCKED",
            error: "Your account is currently suspended.",
          });
          return;
        }
        if (!admin && (callerProfile?.role !== "shopkeeper" || cleanShopId !== authUser.uid)) {
          res.status(403).json({
            code: "SHOP_OWNERSHIP_REQUIRED",
            error: "You can only configure membership settings for your own shop.",
          });
          return;
        }

        const price = roundRupees(Number(body.price ?? 0));
        if (!Number.isFinite(price) || price < 1 || price > 50000) {
          res.status(400).json({
            code: "FREE_MEMBERSHIP_BLOCKED",
            error: "Memberships must always be paid. Set a price between ₹1 and ₹50,000.",
          });
          return;
        }

        const validityDays = Math.floor(Number(body.validityDays ?? 30));
        if (!Number.isFinite(validityDays) || validityDays < 1 || validityDays > 3650) {
          res.status(400).json({ error: "Validity duration must be between 1 and 3,650 days." });
          return;
        }

        const rawMethods = Array.isArray(body.supportedPaymentMethods)
          ? body.supportedPaymentMethods
          : [];
        const allowedMethods = ["shop_qr", "online", "offline_cash"] as const;
        const cleanMethods = Array.from(
          new Set(rawMethods.filter((m): m is (typeof allowedMethods)[number] => (allowedMethods as readonly string[]).includes(m)))
        );
        if (cleanMethods.length === 0) {
          res.status(400).json({ error: "Select at least one supported membership payment method." });
          return;
        }

        const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
        const resolvedUpiId = String(body.upiId ?? shopDoc?.upiId ?? "").trim().slice(0, 120);
        const resolvedUpiQr = String(body.upiQrUrl ?? shopDoc?.upiQrUrl ?? "").trim().slice(0, 150000);

        if (cleanMethods.includes("shop_qr") && !resolvedUpiId && !resolvedUpiQr) {
          res.status(400).json({
            code: "SHOP_UPI_REQUIRED",
            error:
              "To accept Shop UPI QR for memberships, configure your shop's UPI ID or upload your Shop UPI QR code.",
          });
          return;
        }

        // Enforce distinct primary card color when unused colors remain
        const requestedColorId = String(body.cardColorId || "").trim();
        const selectedTheme =
          SERVER_MEMBERSHIP_COLOR_THEMES.find((t) => t.id === requestedColorId) ||
          SERVER_MEMBERSHIP_COLOR_THEMES[0];

        const allSettings = await listFirestoreCollection(
          "shopMembershipSettings",
          authUser.idToken,
          firebaseConfig
        );
        const takenByOther = allSettings.filter(
          (s) => String(s.shopId || s.id || "") !== cleanShopId && s.cardColorId
        );
        const usedColorIds = new Set(takenByOther.map((s) => String(s.cardColorId)));
        const hasUnusedColors = SERVER_MEMBERSHIP_COLOR_THEMES.some((t) => !usedColorIds.has(t.id));
        if (hasUnusedColors && usedColorIds.has(selectedTheme.id)) {
          const conflicting = takenByOther.find((s) => String(s.cardColorId) === selectedTheme.id);
          res.status(409).json({
            code: "DUPLICATE_SHOP_COLOR",
            error: `"${selectedTheme.name}" is already in use by ${
              conflicting?.shopName || "another shop"
            }. Please choose an unused color so customers can distinguish your shop card.`,
          });
          return;
        }

        const resolvedShopName = String(body.shopName || shopDoc?.name || "Village Shop")
          .trim()
          .slice(0, 140);
        const resolvedShopLogo = String(body.shopLogoUrl || shopDoc?.logoUrl || "")
          .trim()
          .slice(0, 150000);
        const termsText =
          String(body.termsText || "")
            .trim()
            .slice(0, 2000) ||
          `Valid only at ${resolvedShopName} for ${validityDays} days. Fixed 2% discount on eligible shop items.`;

        res.json({
          ok: true,
          settings: {
            shopId: cleanShopId,
            shopName: resolvedShopName,
            shopLogoUrl: resolvedShopLogo,
            enabled: Boolean(body.enabled),
            price,
            discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
            validityDays,
            termsText,
            renewalsEnabled: Boolean(body.renewalsEnabled),
            supportedPaymentMethods: cleanMethods,
            cardColorId: selectedTheme.id,
            cardColorHex: selectedTheme.hex,
            upiId: resolvedUpiId,
            upiQrUrl: resolvedUpiQr,
            cashInstructions: String(body.cashInstructions || "")
              .trim()
              .slice(0, 400),
            updatedBy: authUser.uid,
          },
        });
      } catch {
        res.status(500).json({ error: "Could not validate membership settings." });
      }
    }
  );

  // POST /api/memberships/validate-qr-payment
  // Validates shop-specific UPI QR screenshot & UTR strictly against THAT issuing shop's settings.
  app.post(
    "/api/memberships/validate-qr-payment",
    createRateLimiter("membership-validate-qr", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const {
          shopId,
          applicationId,
          applicationType,
          utrNumber,
          screenshotHash,
          extractedAmount,
          transactionStatus,
          amountMatchStatus,
          isPaymentScreenshot,
        } = (req.body || {}) as {
          shopId?: string;
          applicationId?: string;
          applicationType?: "new" | "renewal";
          utrNumber?: string;
          screenshotHash?: string;
          extractedAmount?: number | null;
          transactionStatus?: string;
          amountMatchStatus?: string;
          isPaymentScreenshot?: boolean;
        };

        const cleanShopId = String(shopId || "").trim();
        const cleanAppId = String(applicationId || "").trim();
        if (!isValidFirestoreId(cleanShopId) || !isValidFirestoreId(cleanAppId)) {
          res.status(400).json({ error: "Valid shopId and applicationId are required." });
          return;
        }

        const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerDoc?.isBlocked === true) {
          res.status(403).json({ error: "Your account is currently suspended." });
          return;
        }

        // Strict shop isolation: ONLY read target shop's settings
        const settingsDoc = await fetchFirestoreDocument(
          "shopMembershipSettings",
          cleanShopId,
          authUser.idToken
        );
        if (!settingsDoc || !settingsDoc.enabled) {
          res.status(400).json({ error: "This shop is not accepting membership applications right now." });
          return;
        }

        const methods = Array.isArray(settingsDoc.supportedPaymentMethods)
          ? settingsDoc.supportedPaymentMethods
          : [];
        if (!methods.includes("shop_qr")) {
          res.status(400).json({
            code: "SHOP_METHOD_NOT_ENABLED",
            error: "This shop does not accept Shop UPI QR for membership payments.",
          });
          return;
        }

        const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
        const upiId = String(settingsDoc.upiId || shopDoc?.upiId || "").trim();
        const upiQr = String(settingsDoc.upiQrUrl || shopDoc?.upiQrUrl || "").trim();
        if (!upiId && !upiQr) {
          res.status(400).json({
            code: "SHOP_QR_UNCONFIGURED",
            error: "This shop has not configured its UPI QR/ID for memberships.",
          });
          return;
        }

        const authoritativePrice = roundRupees(Number(settingsDoc.price || 0));
        if (!Number.isFinite(authoritativePrice) || authoritativePrice < 1) {
          res.status(400).json({ error: "Invalid shop membership price configuration." });
          return;
        }

        // Block duplicate active card for new apps; check renewal toggle for renewals
        const cardId = `${cleanShopId}_${authUser.uid}`.slice(0, 128);
        const existingCard = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);
        const isActiveCard =
          existingCard &&
          existingCard.status === "active" &&
          Number(existingCard.expiresAtMs || 0) > Date.now();
        if (applicationType === "renewal") {
          if (!settingsDoc.renewalsEnabled) {
            res.status(400).json({ error: "Renewals are disabled by this shop owner." });
            return;
          }
        } else if (isActiveCard) {
          res.status(409).json({
            code: "ALREADY_ACTIVE_MEMBER",
            error: "You already have an active membership card for this shop.",
          });
          return;
        }

        if (!screenshotHash || !/^[a-f0-9]{64}$/.test(screenshotHash)) {
          res.status(400).json({ error: "Please upload your payment screenshot." });
          return;
        }
        if (isPaymentScreenshot === false) {
          res.status(400).json({ error: "Uploaded screenshot does not look like a valid UPI receipt." });
          return;
        }
        if (transactionStatus === "failed" || transactionStatus === "cancelled") {
          res.status(400).json({ error: "Failed or cancelled payment screenshots cannot be used." });
          return;
        }

        const normUtr = normalizeUtr(utrNumber || "");
        if (!isValidPlausibleUtr(normUtr, cleanAppId)) {
          res.status(400).json({
            error: "Please enter a valid 8–35 character UTR / UPI transaction reference number.",
          });
          return;
        }

        if (
          typeof extractedAmount === "number" &&
          Number.isFinite(extractedAmount) &&
          extractedAmount > 0 &&
          Math.abs(extractedAmount - authoritativePrice) > 0.01
        ) {
          res.status(400).json({
            error: `Screenshot amount (₹${extractedAmount}) does not match this shop's membership price (₹${authoritativePrice}).`,
          });
          return;
        }

        const utrClaimId = makeUtrClaimDocId(normUtr);
        const hashClaimId = makeHashClaimDocId(screenshotHash);
        const [existingUtr, existingHash] = await Promise.all([
          fetchFirestoreDocument("paymentClaims", utrClaimId, authUser.idToken),
          fetchFirestoreDocument("paymentClaims", hashClaimId, authUser.idToken),
        ]);
        if (existingUtr || existingHash) {
          res.status(409).json({
            code: "DUPLICATE_PAYMENT_PROOF",
            error: "This UTR or payment screenshot has already been used. Upload a fresh payment proof.",
          });
          return;
        }

        const verificationToken = signVerificationToken({
          purpose: "membership_qr",
          uid: authUser.uid,
          shopId: cleanShopId,
          applicationId: cleanAppId,
          amount: authoritativePrice,
          utr: normUtr,
          hash: screenshotHash,
          amountMatchStatus: amountMatchStatus || "matched",
          iat: Date.now(),
        });

        res.json({
          ok: true,
          normalizedUtr: normUtr,
          utrClaimId,
          hashClaimId,
          serverAmount: authoritativePrice,
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not validate shop membership QR payment." });
      }
    }
  );

  // POST /api/memberships/verify-online-payment
  // Server-authoritative verification for online membership channel using ONLY target shop's configured price.
  app.post(
    "/api/memberships/verify-online-payment",
    createRateLimiter("membership-verify-online", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopId, applicationId, applicationType, channel, instrumentLabel } = (req.body || {}) as {
          shopId?: string;
          applicationId?: string;
          applicationType?: "new" | "renewal";
          channel?: string;
          instrumentLabel?: string;
        };

        const cleanShopId = String(shopId || "").trim();
        const cleanAppId = String(applicationId || "").trim();
        if (!isValidFirestoreId(cleanShopId) || !isValidFirestoreId(cleanAppId)) {
          res.status(400).json({ error: "Valid shopId and applicationId are required." });
          return;
        }
        if (!channel || !["upi", "card", "netbanking"].includes(channel)) {
          res.status(400).json({ error: "Unsupported online payment channel." });
          return;
        }

        const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerDoc?.isBlocked === true) {
          res.status(403).json({ error: "Your account is currently suspended." });
          return;
        }

        const settingsDoc = await fetchFirestoreDocument(
          "shopMembershipSettings",
          cleanShopId,
          authUser.idToken
        );
        if (!settingsDoc || !settingsDoc.enabled) {
          res.status(400).json({ error: "This shop is not accepting membership applications right now." });
          return;
        }
        const methods = Array.isArray(settingsDoc.supportedPaymentMethods)
          ? settingsDoc.supportedPaymentMethods
          : [];
        if (!methods.includes("online")) {
          res.status(400).json({ error: "Online gateway payment is not enabled for this shop's membership." });
          return;
        }

        const serverAmount = roundRupees(Number(settingsDoc.price || 0));
        if (!Number.isFinite(serverAmount) || serverAmount < 1) {
          res.status(400).json({ error: "Invalid shop membership pricing." });
          return;
        }

        const cardId = `${cleanShopId}_${authUser.uid}`.slice(0, 128);
        const existingCard = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);
        const isActiveCard =
          existingCard &&
          existingCard.status === "active" &&
          Number(existingCard.expiresAtMs || 0) > Date.now();
        if (applicationType === "renewal") {
          if (!settingsDoc.renewalsEnabled) {
            res.status(400).json({ error: "Renewals are disabled by this shop owner." });
            return;
          }
        } else if (isActiveCard) {
          res.status(409).json({
            code: "ALREADY_ACTIVE_MEMBER",
            error: "You already have an active membership card for this shop.",
          });
          return;
        }

        const prefix = channel === "upi" ? "UPI" : channel === "card" ? "CRD" : "NBK";
        const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
        const transactionId = `VM-MEM-${prefix}-${rand}`;
        const verificationToken = signVerificationToken({
          purpose: "membership_online",
          uid: authUser.uid,
          shopId: cleanShopId,
          applicationId: cleanAppId,
          transactionId,
          amount: serverAmount,
          iat: Date.now(),
        });

        res.json({
          ok: true,
          transactionId,
          serverAmount,
          instrumentLabel: String(instrumentLabel || `Online ${channel.toUpperCase()}`).slice(0, 120),
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not verify online membership payment." });
      }
    }
  );

  // POST /api/memberships/shopkeeper/review-decision
  // Strictly verifies Shop Owner ownership of application & payment before signing activation/rejection.
  app.post(
    "/api/memberships/shopkeeper/review-decision",
    createRateLimiter("membership-review", 30, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { applicationId, shopId, decision, rejectionReason } = (req.body || {}) as {
          applicationId?: string;
          shopId?: string;
          decision?: "approve" | "reject";
          rejectionReason?: string;
        };

        const cleanAppId = String(applicationId || "").trim();
        const cleanShopId = String(shopId || authUser.uid).trim();
        if (!isValidFirestoreId(cleanAppId) || !isValidFirestoreId(cleanShopId)) {
          res.status(400).json({ error: "Valid applicationId and shopId are required." });
          return;
        }
        if (decision !== "approve" && decision !== "reject") {
          res.status(400).json({ error: "Decision must be 'approve' or 'reject'." });
          return;
        }

        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerProfile?.isBlocked === true) {
          res.status(403).json({
            code: "ACCOUNT_BLOCKED",
            error: "Your account is currently suspended.",
          });
          return;
        }
        const admin = await isVerifiedAdmin(authUser);
        if (!admin && cleanShopId !== authUser.uid) {
          res.status(403).json({
            code: "CROSS_SHOP_FORBIDDEN",
            error: "You can only review membership applications submitted to your own shop.",
          });
          return;
        }

        const appDoc = await fetchFirestoreDocument(
          "membershipApplications",
          cleanAppId,
          authUser.idToken
        );
        if (!appDoc) {
          res.status(404).json({ error: "Membership application not found." });
          return;
        }
        if (String(appDoc.shopId || "") !== cleanShopId) {
          res.status(403).json({
            code: "CROSS_SHOP_FORBIDDEN",
            error: "Application does not belong to your shop.",
          });
          return;
        }
        if (appDoc.status === "active" || appDoc.status === "rejected") {
          res.status(409).json({
            error: `Application has already been ${appDoc.status}.`,
          });
          return;
        }

        if (decision === "reject") {
          const cleanReason = String(rejectionReason || "").trim();
          if (cleanReason.length < 4 || cleanReason.length > 400) {
            res.status(400).json({
              error: "Please provide a clear rejection reason (4–400 characters).",
            });
            return;
          }
          res.json({ ok: true, decision: "reject", rejectionReason: cleanReason });
          return;
        }

        // Verify associated payment record exists and matches amount
        const paymentId = String(appDoc.paymentId || "").trim();
        const paymentDoc = paymentId
          ? await fetchFirestoreDocument("membershipPayments", paymentId, authUser.idToken)
          : null;
        if (
          !paymentDoc ||
          String(paymentDoc.shopId || "") !== cleanShopId ||
          Number(paymentDoc.amount || 0) <= 0
        ) {
          res.status(400).json({
            code: "PAYMENT_REQUIRED",
            error: "Cannot approve membership without a valid payment record for your shop.",
          });
          return;
        }

        const customerId = String(appDoc.customerId || "");
        const cardId = `${cleanShopId}_${customerId}`.slice(0, 128);
        const existingCard = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);

        const nowMs = Date.now();
        const validityDays = Math.max(1, Math.min(3650, Math.floor(Number(appDoc.validityDaysSnapshot || 30))));
        const baseStartMs =
          existingCard &&
          existingCard.status === "active" &&
          Number(existingCard.expiresAtMs || 0) > nowMs
            ? Number(existingCard.expiresAtMs)
            : nowMs;
        const expiresAtMs = baseStartMs + validityDays * 24 * 60 * 60 * 1000;
        const membershipNumber =
          String(existingCard?.membershipNumber || "") || makeMembershipCardNumber(cleanShopId);

        const qrSignature = signVerificationToken({
          v: 1,
          cardId,
          membershipNumber,
          shopId: cleanShopId,
          customerId,
          discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
          issuedAtMs: nowMs,
          expiresAtMs,
        });

        res.json({
          ok: true,
          decision: "approve",
          cardId,
          membershipNumber,
          issuedAtMs: nowMs,
          expiresAtMs,
          qrSignature,
          receiptReference: String(
            paymentDoc.receiptReference ||
              paymentDoc.utrNumber ||
              paymentDoc.gatewayTransactionId ||
              appDoc.applicationReference ||
              cardId
          ).slice(0, 120),
        });
      } catch {
        res.status(500).json({ error: "Could not process membership review decision." });
      }
    }
  );

  // POST /api/memberships/shopkeeper/find-customer
  // Privacy-preserving customer lookup for offline cash manual assignment (hash-keyed single doc gets + referral code lookup).
  app.post(
    "/api/memberships/shopkeeper/find-customer",
    createRateLimiter("membership-find-customer", 30, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopId, lookupInput } = (req.body || {}) as {
          shopId?: string;
          lookupInput?: string;
        };

        const cleanShopId = String(shopId || authUser.uid).trim();
        const rawInput = String(lookupInput || "").trim();
        if (!isValidFirestoreId(cleanShopId) || !rawInput || rawInput.length > 160) {
          res.status(400).json({ error: "Enter a customer's Email, 10-digit Phone, Referral Code, or User ID." });
          return;
        }

        const admin = await isVerifiedAdmin(authUser);
        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerProfile?.isBlocked === true) {
          res.status(403).json({
            code: "ACCOUNT_BLOCKED",
            error: "Your account is currently suspended.",
          });
          return;
        }
        if (!admin && (callerProfile?.role !== "shopkeeper" || cleanShopId !== authUser.uid)) {
          res.status(403).json({ error: "Only the owning Shopkeeper can look up customers for this shop." });
          return;
        }

        let foundUid = "";
        let foundName = "";
        let maskedHint = "";

        const lower = rawInput.toLowerCase();
        const digits10 = rawInput.replace(/\D/g, "").slice(-10);

        if (lower.includes("@")) {
          const emKey = `em_${sha256Hex(`email:${lower}`).slice(0, 40)}`;
          const docRes = await fetchFirestoreDocument("customerLookupKeys", emKey, authUser.idToken);
          if (docRes?.customerId) {
            foundUid = String(docRes.customerId);
            foundName = String(docRes.displayName || "Customer");
            maskedHint = String(docRes.maskedHint || "");
          }
        }

        if (!foundUid && digits10.length === 10) {
          const phKey = `ph_${sha256Hex(`phone:${digits10}`).slice(0, 40)}`;
          const docRes = await fetchFirestoreDocument("customerLookupKeys", phKey, authUser.idToken);
          if (docRes?.customerId) {
            foundUid = String(docRes.customerId);
            foundName = String(docRes.displayName || "Customer");
            maskedHint = String(docRes.maskedHint || "");
          }
        }

        if (!foundUid && /^[A-Za-z0-9]{4,24}$/.test(rawInput.toUpperCase())) {
          const refDoc = await fetchPublicFirestoreDocument(
            "referralCodes",
            rawInput.toUpperCase()
          );
          if (refDoc?.ownerUid) {
            foundUid = String(refDoc.ownerUid);
            foundName = String(refDoc.ownerName || "VillageMart Customer");
            maskedHint = `Referral ${rawInput.toUpperCase()}`;
          }
        }

        if (!foundUid && isValidFirestoreId(rawInput)) {
          const uidKey = `uid_${rawInput}`.slice(0, 128);
          const docRes = await fetchFirestoreDocument("customerLookupKeys", uidKey, authUser.idToken);
          if (docRes?.customerId) {
            foundUid = String(docRes.customerId);
            foundName = String(docRes.displayName || "Customer");
            maskedHint = String(docRes.maskedHint || "");
          } else if (admin) {
            const uDoc = await fetchFirestoreDocument("users", rawInput, authUser.idToken);
            if (uDoc?.role === "customer") {
              foundUid = rawInput;
              foundName = String(uDoc.name || "Customer");
              maskedHint = String(uDoc.email || rawInput);
            }
          }
        }

        if (!foundUid) {
          res.json({ ok: true, found: false });
          return;
        }

        const cardId = `${cleanShopId}_${foundUid}`.slice(0, 128);
        const existingCard = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);
        let existingCardStatus: "none" | "active" | "expired" | "suspended" = "none";
        if (existingCard) {
          if (existingCard.status === "suspended") existingCardStatus = "suspended";
          else if (
            existingCard.status === "active" &&
            Number(existingCard.expiresAtMs || 0) > Date.now()
          ) {
            existingCardStatus = "active";
          } else {
            existingCardStatus = "expired";
          }
        }

        res.json({
          ok: true,
          found: true,
          customer: {
            uid: foundUid,
            name: foundName,
            maskedHint: maskedHint || `ID ${foundUid.slice(0, 6)}…`,
            existingCardStatus,
            existingCardNumber: existingCard?.membershipNumber || undefined,
            existingExpiresAtMs: existingCard?.expiresAtMs || undefined,
          },
        });
      } catch {
        res.status(500).json({ error: "Customer lookup failed." });
      }
    }
  );

  // POST /api/memberships/shopkeeper/manual-assign
  // Offline cash assignment by Shop Owner with mandatory cash confirmation, receipt ref, QR signature & anti-duplicate guard.
  app.post(
    "/api/memberships/shopkeeper/manual-assign",
    createRateLimiter("membership-manual-assign", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopId, targetCustomerId, targetCustomerName, cashConfirmed } = (req.body || {}) as {
          shopId?: string;
          targetCustomerId?: string;
          targetCustomerName?: string;
          cashConfirmed?: boolean;
        };

        const cleanShopId = String(shopId || authUser.uid).trim();
        const cleanCustomerId = String(targetCustomerId || "").trim();
        if (!isValidFirestoreId(cleanShopId) || !isValidFirestoreId(cleanCustomerId)) {
          res.status(400).json({ error: "Valid shopId and customer ID are required." });
          return;
        }
        if (cashConfirmed !== true) {
          res.status(400).json({
            error: "You must confirm that the exact cash membership fee has been received.",
          });
          return;
        }
        if (cleanCustomerId === cleanShopId) {
          res.status(400).json({ error: "A Shop Owner cannot assign a membership card to themselves." });
          return;
        }

        const admin = await isVerifiedAdmin(authUser);
        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (callerProfile?.isBlocked === true) {
          res.status(403).json({
            code: "ACCOUNT_BLOCKED",
            error: "Your account is currently suspended.",
          });
          return;
        }
        if (!admin && (callerProfile?.role !== "shopkeeper" || cleanShopId !== authUser.uid)) {
          res.status(403).json({
            code: "SHOP_OWNERSHIP_REQUIRED",
            error: "You can only assign offline memberships for your own shop.",
          });
          return;
        }

        const settingsDoc = await fetchFirestoreDocument(
          "shopMembershipSettings",
          cleanShopId,
          authUser.idToken
        );
        if (!settingsDoc) {
          res.status(400).json({
            error: "Please save your Shop Membership Settings (price, validity, color) before assigning memberships.",
          });
          return;
        }

        const priceSnapshot = roundRupees(Number(settingsDoc.price || 0));
        if (!Number.isFinite(priceSnapshot) || priceSnapshot < 1) {
          res.status(400).json({ error: "Membership price must be at least ₹1 (free memberships are not allowed)." });
          return;
        }

        const cardId = `${cleanShopId}_${cleanCustomerId}`.slice(0, 128);
        const existingCard = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);
        const nowMs = Date.now();
        if (
          existingCard &&
          existingCard.status === "active" &&
          Number(existingCard.expiresAtMs || 0) > nowMs
        ) {
          res.status(409).json({
            code: "DUPLICATE_ACTIVE_CARD",
            error: `${
              targetCustomerName || "This customer"
            } already holds an active unexpired membership card (${existingCard.membershipNumber}) for your shop.`,
          });
          return;
        }

        const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
        const shopName = String(settingsDoc.shopName || shopDoc?.name || "Village Shop").slice(0, 140);
        const shopLogoUrl = String(settingsDoc.shopLogoUrl || shopDoc?.logoUrl || "").slice(0, 150000);
        const validityDays = Math.max(1, Math.min(3650, Math.floor(Number(settingsDoc.validityDays || 30))));
        const expiresAtMs = nowMs + validityDays * 24 * 60 * 60 * 1000;

        const randHex = crypto.randomBytes(4).toString("hex").toUpperCase();
        const nowDate = new Date(nowMs);
        const yymmdd = `${nowDate.getFullYear().toString().slice(-2)}${String(
          nowDate.getMonth() + 1
        ).padStart(2, "0")}${String(nowDate.getDate()).padStart(2, "0")}`;

        const applicationId = `memapp_cash_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const applicationReference = `CASH-APP-${randHex}`;
        const paymentId = `mempay_cash_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptReference = `CASH-MEM-${yymmdd}-${randHex}`;
        const membershipNumber =
          String(existingCard?.membershipNumber || "") || makeMembershipCardNumber(cleanShopId);

        const cardColorId = String(settingsDoc.cardColorId || "emerald_forest");
        const cardColorHex = String(settingsDoc.cardColorHex || "#065F46");
        const termsSnapshot = String(
          settingsDoc.termsText || `Valid only at ${shopName} for eligible products.`
        ).slice(0, 2000);

        const qrSignature = signVerificationToken({
          v: 1,
          cardId,
          membershipNumber,
          shopId: cleanShopId,
          customerId: cleanCustomerId,
          discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
          issuedAtMs: nowMs,
          expiresAtMs,
        });

        res.json({
          ok: true,
          applicationId,
          applicationReference,
          paymentId,
          cardId,
          membershipNumber,
          receiptReference,
          priceSnapshot,
          validityDaysSnapshot: validityDays,
          termsSnapshot,
          cardColorId,
          cardColorHex,
          shopName,
          shopLogoUrl,
          issuedAtMs: nowMs,
          expiresAtMs,
          qrSignature,
        });
      } catch {
        res.status(500).json({ error: "Offline cash membership assignment failed." });
      }
    }
  );

  // POST /api/memberships/calculate-cart-discounts
  // Multi-shop authoritative 2% discount calculator enforcing strict per-shop membership boundaries.
  app.post(
    "/api/memberships/calculate-cart-discounts",
    createRateLimiter("membership-cart-discounts", 40, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopItemsByShop } = (req.body || {}) as {
          shopItemsByShop?: Record<string, any[]>;
        };
        if (!shopItemsByShop || typeof shopItemsByShop !== "object") {
          res.status(400).json({ error: "shopItemsByShop is required." });
          return;
        }
        const shopIds = Object.keys(shopItemsByShop);
        if (shopIds.length === 0 || shopIds.length > 25) {
          res.status(400).json({ error: "Invalid number of shops." });
          return;
        }

        const perShop: Record<
          string,
          {
            isMember: boolean;
            cardId: string;
            membershipNumber: string;
            discountPercent: number;
            eligibleSubtotal: number;
            discountAmount: number;
            netShopTotal: number;
          }
        > = {};
        let totalDiscount = 0;
        let grandTotalBeforeMembership = 0;
        let grandTotalAfterMembership = 0;

        for (const sId of shopIds) {
          const calc = await computeAuthoritativeShopTotal(
            sId,
            shopItemsByShop[sId],
            authUser.idToken,
            authUser.uid
          );
          if (!calc.ok) {
            res.status(400).json({ error: calc.error || "Could not validate shop items." });
            return;
          }

          const origSubtotal = roundRupees(Number(calc.membershipOriginalTotal ?? calc.total));
          const discountAmt = roundRupees(Number(calc.membershipDiscountAmount ?? 0));
          const netTotal = roundRupees(Number(calc.total));

          perShop[sId] = {
            isMember: Boolean(calc.membershipCardId && discountAmt > 0),
            cardId: calc.membershipCardId || "",
            membershipNumber: calc.membershipNumber || "",
            discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
            eligibleSubtotal: origSubtotal,
            discountAmount: discountAmt,
            netShopTotal: netTotal,
          };

          grandTotalBeforeMembership = roundRupees(grandTotalBeforeMembership + origSubtotal);
          totalDiscount = roundRupees(totalDiscount + discountAmt);
          grandTotalAfterMembership = roundRupees(grandTotalAfterMembership + netTotal);
        }

        res.json({
          ok: true,
          discountPercent: SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
          grandTotalBeforeMembership,
          totalDiscount,
          grandTotalAfterMembership,
          perShop,
        });
      } catch {
        res.status(500).json({ error: "Could not calculate membership discounts." });
      }
    }
  );

  // POST /api/memberships/verify-qr
  // Verifies HMAC-signed QR payload and live Firestore card validity.
  app.post(
    "/api/memberships/verify-qr",
    createRateLimiter("membership-verify-qr", 40, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { qrPayload } = (req.body || {}) as { qrPayload?: string };
        const raw = String(qrPayload || "").trim();
        if (!raw || raw.length > 2000) {
          res.status(400).json({ ok: true, valid: false, reason: "Invalid or empty QR payload." });
          return;
        }

        let sigToken = raw;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.sig === "string") {
            sigToken = parsed.sig;
          }
        } catch {
          // Allow direct signed token string
        }

        const verified = verifyHmacToken(sigToken, signingSecret);
        if (!verified || !verified.cardId || !verified.shopId || !verified.customerId) {
          res.json({
            ok: true,
            valid: false,
            reason: "QR verification signature failed or card payload has been tampered with.",
          });
          return;
        }

        const cardId = String(verified.cardId);
        if (!isValidFirestoreId(cardId)) {
          res.json({
            ok: true,
            valid: false,
            reason: "QR verification signature failed or card payload has been tampered with.",
          });
          return;
        }
        const cardDoc = await fetchFirestoreDocument("membershipCards", cardId, authUser.idToken);
        if (!cardDoc) {
          res.json({
            ok: true,
            valid: false,
            reason: "No active membership card found in the database (or you lack access to inspect this shop card).",
          });
          return;
        }
        if (
          String(verified.shopId) !== String(cardDoc.shopId || "") ||
          String(verified.customerId) !== String(cardDoc.customerId || "")
        ) {
          res.json({
            ok: true,
            valid: false,
            reason: "QR verification payload does not match the stored membership card.",
          });
          return;
        }

        const admin = await isVerifiedAdmin(authUser);
        const isOwner = cardDoc.customerId === authUser.uid || cardDoc.shopId === authUser.uid;
        if (!admin && !isOwner) {
          res.status(403).json({ error: "You are not authorized to verify this shop's membership card." });
          return;
        }

        if (cardDoc.status !== "active") {
          res.json({
            ok: true,
            valid: false,
            reason: `Card status is ${cardDoc.status}.`,
            card: cardDoc,
          });
          return;
        }
        if (Number(cardDoc.expiresAtMs || 0) <= Date.now()) {
          res.json({
            ok: true,
            valid: false,
            reason: "This shop membership card has expired.",
            card: cardDoc,
          });
          return;
        }

        res.json({
          ok: true,
          valid: true,
          card: cardDoc,
        });
      } catch {
        res.status(500).json({ error: "Could not verify membership QR code." });
      }
    }
  );
}
