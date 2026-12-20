import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  runTransaction,
  collection,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db, sendNotification } from "./firebase";
import { roundRupees } from "./referralWalletService";

export const FIXED_MEMBERSHIP_DISCOUNT_PERCENT = 2;

export type MembershipPaymentMethod = "shop_qr" | "online" | "offline_cash";

export type MembershipApplicationStatus =
  | "submitted"
  | "payment_pending"
  | "payment_submitted"
  | "verification_pending"
  | "under_review"
  | "approved"
  | "active"
  | "rejected";

export type MembershipCardStatus = "active" | "expired" | "suspended";

export interface MembershipColorTheme {
  id: string;
  name: string;
  hex: string;
  accentHex: string;
  gradientCss: string;
  badgeBg: string;
}

export const MEMBERSHIP_COLOR_THEMES: MembershipColorTheme[] = [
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

export interface ShopMembershipSettingDoc {
  shopId: string;
  shopName: string;
  shopLogoUrl?: string;
  enabled: boolean;
  price: number;
  discountPercent: number;
  validityDays: number;
  termsText: string;
  renewalsEnabled: boolean;
  supportedPaymentMethods: MembershipPaymentMethod[];
  cardColorId: string;
  cardColorHex: string;
  upiId?: string;
  upiQrUrl?: string;
  cashInstructions?: string;
  updatedBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface MembershipApplicationDoc {
  id: string;
  applicationId: string;
  applicationReference: string;
  shopId: string;
  shopName: string;
  shopLogoUrl?: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  applicationType: "new" | "renewal";
  source: "online_application" | "offline_cash" | "renewal";
  paymentMethod: MembershipPaymentMethod;
  priceSnapshot: number;
  validityDaysSnapshot: number;
  discountPercentSnapshot: number;
  termsSnapshot: string;
  cardColorHexSnapshot: string;
  cardColorIdSnapshot?: string;
  termsAccepted?: boolean;
  status: MembershipApplicationStatus;
  rejectionReason?: string;
  paymentId?: string;
  cardId?: string;
  reviewedBy?: string;
  reviewedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface MembershipPaymentDoc {
  id: string;
  paymentId: string;
  applicationId: string;
  shopId: string;
  shopName: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: MembershipPaymentMethod;
  channel?: string;
  instrumentLabel?: string;
  verificationStatus: "pending" | "submitted" | "verified" | "rejected";
  utrNumber?: string;
  screenshotHash?: string;
  screenshotPreview?: string;
  gatewayTransactionId?: string;
  receiptReference?: string;
  verificationToken?: string;
  rejectionReason?: string;
  verifiedBy?: string;
  verifiedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface MembershipCardDoc {
  id: string;
  cardId: string;
  membershipNumber: string;
  shopId: string;
  shopName: string;
  shopLogoUrl?: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  status: MembershipCardStatus;
  discountPercent: number;
  pricePaidSnapshot: number;
  validityDaysSnapshot: number;
  termsSnapshot: string;
  cardColorId: string;
  cardColorHex: string;
  source: "online_application" | "offline_cash" | "renewal";
  receiptReference?: string;
  applicationId?: string;
  qrSignature: string;
  issuedAtMs: number;
  expiresAtMs: number;
  issuedAt?: any;
  expiresAt?: any;
  renewedCount?: number;
  usageCount?: number;
  totalDiscountSaved?: number;
  lastUsedOrderId?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface MembershipDiscountCalculation {
  isEligible: boolean;
  shopId: string;
  cardId?: string;
  membershipNumber?: string;
  discountPercent: number;
  eligibleSubtotal: number;
  discountAmount: number;
  netShopTotal: number;
}

export function makeMembershipCardDocId(shopId: string, customerId: string): string {
  return `${shopId}_${customerId}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
}

export function getMembershipThemeByIdOrHex(colorId?: string, hex?: string): MembershipColorTheme {
  if (colorId) {
    const byId = MEMBERSHIP_COLOR_THEMES.find((t) => t.id === colorId);
    if (byId) return byId;
  }
  if (hex) {
    const byHex = MEMBERSHIP_COLOR_THEMES.find(
      (t) => t.hex.toLowerCase() === String(hex).toLowerCase()
    );
    if (byHex) return byHex;
  }
  return MEMBERSHIP_COLOR_THEMES[0];
}

export function pickDeterministicThemeForShop(shopId: string): MembershipColorTheme {
  let hash = 2166136261;
  for (let i = 0; i < shopId.length; i++) {
    hash ^= shopId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = Math.abs(hash) % MEMBERSHIP_COLOR_THEMES.length;
  return MEMBERSHIP_COLOR_THEMES[idx];
}

export function isMembershipCardCurrentlyActive(
  card: Partial<MembershipCardDoc> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!card) return false;
  if (card.status !== "active") return false;
  const expiresAtMs = Number(card.expiresAtMs || 0);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return false;
  return true;
}

export function getEffectiveCardStatus(
  card: Partial<MembershipCardDoc> | null | undefined,
  nowMs: number = Date.now()
): MembershipCardStatus {
  if (!card) return "expired";
  if (card.status === "suspended") return "suspended";
  if (card.status !== "active") return "expired";
  if (Number(card.expiresAtMs || 0) <= nowMs) return "expired";
  return "active";
}

export function getDaysRemaining(expiresAtMs: number, nowMs: number = Date.now()): number {
  const diff = Number(expiresAtMs || 0) - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

/**
 * Exact paise-level fixed 2% membership discount computation.
 * Matches server-side enforcement 1:1. Applies strictly to the eligible shop subtotal.
 */
export function calculateMembershipDiscountPaise(
  eligibleShopTotalRupees: number,
  card: Partial<MembershipCardDoc> | null | undefined,
  targetShopId: string,
  nowMs: number = Date.now()
): MembershipDiscountCalculation {
  const eligiblePaise = Math.max(0, Math.round(Number(eligibleShopTotalRupees || 0) * 100));
  if (
    !card ||
    String(card.shopId || "") !== String(targetShopId || "") ||
    !isMembershipCardCurrentlyActive(card, nowMs) ||
    eligiblePaise <= 0
  ) {
    return {
      isEligible: false,
      shopId: targetShopId,
      discountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
      eligibleSubtotal: eligiblePaise / 100,
      discountAmount: 0,
      netShopTotal: eligiblePaise / 100,
    };
  }

  const discountPaise = Math.round((eligiblePaise * FIXED_MEMBERSHIP_DISCOUNT_PERCENT) / 100);
  const netPaise = Math.max(0, eligiblePaise - discountPaise);

  return {
    isEligible: discountPaise >= 0,
    shopId: targetShopId,
    cardId: String(card.cardId || card.id || makeMembershipCardDocId(targetShopId, String(card.customerId || ""))),
    membershipNumber: String(card.membershipNumber || ""),
    discountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
    eligibleSubtotal: eligiblePaise / 100,
    discountAmount: discountPaise / 100,
    netShopTotal: netPaise / 100,
  };
}

export function formatMembershipStatusLabel(status: string): string {
  switch (status) {
    case "submitted":
      return "Application Submitted";
    case "payment_pending":
      return "Payment Pending";
    case "payment_submitted":
      return "Payment Submitted";
    case "verification_pending":
      return "Payment Verification Pending";
    case "under_review":
      return "Under Shop Owner Review";
    case "approved":
      return "Approved";
    case "active":
      return "Active";
    case "rejected":
      return "Rejected";
    default:
      return String(status || "Unknown");
  }
}

export function formatMembershipDate(val: any): string {
  if (!val) return "—";
  const d =
    typeof val === "number"
      ? new Date(val)
      : val?.toDate
      ? val.toDate()
      : new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

async function sha256HexClient(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function maskEmail(email: string): string {
  const clean = String(email || "").trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return "Verified Customer";
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

function maskPhone(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return `••••••${digits.slice(-4)}`;
}

/**
 * Syncs non-PII hash-keyed customer lookup entries so Shop Owners can securely look up
 * walk-in registered customers at the shop counter for offline cash membership assignment
 * without ever exposing full user lists in Firestore.
 */
export async function syncCustomerLookupKeys(
  user: User,
  profile: { name?: string; email?: string; phone?: string; role?: string } | null
): Promise<void> {
  if (!user || !profile || profile.role !== "customer") return;
  const displayName = String(profile.name || user.displayName || "VillageMart Customer")
    .trim()
    .slice(0, 120);
  const email = String(profile.email || user.email || "").trim().toLowerCase();
  const phoneDigits = String(profile.phone || "").replace(/\D/g, "").slice(-10);

  const hints = [email ? maskEmail(email) : "", phoneDigits ? maskPhone(phoneDigits) : ""]
    .filter(Boolean)
    .join(" · ") || `ID ${user.uid.slice(0, 6)}…`;

  const writes: Array<{ keyId: string }> = [{ keyId: `uid_${user.uid}`.slice(0, 128) }];
  if (email) {
    const h = await sha256HexClient(`email:${email}`);
    writes.push({ keyId: `em_${h.slice(0, 40)}` });
  }
  if (phoneDigits.length === 10) {
    const h = await sha256HexClient(`phone:${phoneDigits}`);
    writes.push({ keyId: `ph_${h.slice(0, 40)}` });
  }

  for (const w of writes) {
    try {
      await setDoc(
        doc(db, "customerLookupKeys", w.keyId),
        {
          customerId: user.uid,
          displayName,
          maskedHint: hints.slice(0, 120),
          role: "customer",
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Non-blocking background sync
    }
  }
}

async function authedJsonPost<T = any>(
  user: User,
  url: string,
  body: Record<string, any>
): Promise<T> {
  const idToken = await user.getIdToken();
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      "X-Requested-With": "VillageMart",
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  if (!resp.ok || data?.ok === false) {
    throw new Error(data?.error || "Membership server request failed.");
  }
  return data as T;
}

export async function fetchPaletteAvailabilityApi(user: User, shopId: string) {
  const idToken = await user.getIdToken();
  const resp = await fetch(
    `/api/memberships/palette-availability?shopId=${encodeURIComponent(shopId)}`,
    {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }
  );
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Could not load membership color palette.");
  }
  return data as {
    ok: true;
    themes: MembershipColorTheme[];
    usedByOtherShops: Record<string, { shopId: string; shopName: string }>;
    recommendedTheme: MembershipColorTheme;
  };
}

export async function saveShopMembershipSettingsApi(
  user: User,
  payload: {
    shopId: string;
    shopName: string;
    shopLogoUrl?: string;
    enabled: boolean;
    price: number;
    validityDays: number;
    termsText: string;
    renewalsEnabled: boolean;
    supportedPaymentMethods: MembershipPaymentMethod[];
    cardColorId: string;
    upiId?: string;
    upiQrUrl?: string;
    cashInstructions?: string;
  }
) {
  const validated = await authedJsonPost<{
    ok: true;
    settings: ShopMembershipSettingDoc;
  }>(user, "/api/memberships/shopkeeper/settings", payload);

  const s = validated.settings;
  await setDoc(
    doc(db, "shopMembershipSettings", s.shopId),
    {
      ...s,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Cache lightweight non-sensitive shop summary on shops/{shopId}
  try {
    await setDoc(
      doc(db, "shops", s.shopId),
      {
        membershipEnabled: s.enabled,
        membershipPrice: s.price,
        membershipCardColor: s.cardColorHex,
        membershipValidityDays: s.validityDays,
        membershipDiscountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal if shop doc doesn't exist yet
  }

  return s;
}

export async function findCustomerForManualMembershipApi(
  user: User,
  shopId: string,
  lookupInput: string
) {
  return authedJsonPost<{
    ok: true;
    found: boolean;
    customer?: {
      uid: string;
      name: string;
      maskedHint: string;
      existingCardStatus: "none" | "active" | "expired" | "suspended";
      existingCardNumber?: string;
      existingExpiresAtMs?: number;
    };
  }>(user, "/api/memberships/shopkeeper/find-customer", { shopId, lookupInput });
}

export async function manualAssignMembershipCashApi(params: {
  user: User;
  shopId: string;
  targetCustomerId: string;
  targetCustomerName: string;
  targetCustomerEmail?: string;
  cashConfirmed: boolean;
  notes?: string;
}) {
  const serverRes = await authedJsonPost<{
    ok: true;
    applicationId: string;
    applicationReference: string;
    paymentId: string;
    cardId: string;
    membershipNumber: string;
    receiptReference: string;
    priceSnapshot: number;
    validityDaysSnapshot: number;
    termsSnapshot: string;
    cardColorId: string;
    cardColorHex: string;
    shopName: string;
    shopLogoUrl: string;
    issuedAtMs: number;
    expiresAtMs: number;
    qrSignature: string;
  }>(params.user, "/api/memberships/shopkeeper/manual-assign", {
    shopId: params.shopId,
    targetCustomerId: params.targetCustomerId,
    targetCustomerName: params.targetCustomerName,
    cashConfirmed: params.cashConfirmed,
    notes: params.notes || "",
  });

  await runTransaction(db, async (tx) => {
    const cardRef = doc(db, "membershipCards", serverRes.cardId);
    const existingCard = await tx.get(cardRef);
    const existingData = existingCard.exists() ? existingCard.data() : null;
    if (
      existingData &&
      existingData.status === "active" &&
      Number(existingData.expiresAtMs || 0) > Date.now()
    ) {
      throw new Error("Customer already has an active unexpired membership card for this shop.");
    }

    const appRef = doc(db, "membershipApplications", serverRes.applicationId);
    const payRef = doc(db, "membershipPayments", serverRes.paymentId);
    const auditRef = doc(collection(db, "membershipAuditLogs"));

    tx.set(payRef, {
      paymentId: serverRes.paymentId,
      applicationId: serverRes.applicationId,
      shopId: params.shopId,
      shopName: serverRes.shopName,
      customerId: params.targetCustomerId,
      customerName: params.targetCustomerName.slice(0, 120),
      amount: serverRes.priceSnapshot,
      paymentMethod: "offline_cash",
      channel: "cash",
      instrumentLabel: params.notes
        ? `Cash Counter · ${params.notes.slice(0, 60)}`
        : "Cash Paid at Shop Counter",
      verificationStatus: "verified",
      receiptReference: serverRes.receiptReference,
      verifiedBy: params.user.uid,
      verifiedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(appRef, {
      applicationId: serverRes.applicationId,
      applicationReference: serverRes.applicationReference,
      shopId: params.shopId,
      shopName: serverRes.shopName,
      shopLogoUrl: serverRes.shopLogoUrl || "",
      customerId: params.targetCustomerId,
      customerName: params.targetCustomerName.slice(0, 120),
      customerEmail: (params.targetCustomerEmail || "").slice(0, 200),
      applicationType: existingData ? "renewal" : "new",
      source: "offline_cash",
      paymentMethod: "offline_cash",
      priceSnapshot: serverRes.priceSnapshot,
      validityDaysSnapshot: serverRes.validityDaysSnapshot,
      discountPercentSnapshot: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
      termsSnapshot: serverRes.termsSnapshot,
      cardColorHexSnapshot: serverRes.cardColorHex,
      cardColorIdSnapshot: serverRes.cardColorId,
      termsAccepted: true,
      status: "active",
      paymentId: serverRes.paymentId,
      cardId: serverRes.cardId,
      reviewedBy: params.user.uid,
      reviewedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(cardRef, {
      cardId: serverRes.cardId,
      membershipNumber: serverRes.membershipNumber,
      shopId: params.shopId,
      shopName: serverRes.shopName,
      shopLogoUrl: serverRes.shopLogoUrl || "",
      customerId: params.targetCustomerId,
      customerName: params.targetCustomerName.slice(0, 120),
      customerEmail: (params.targetCustomerEmail || "").slice(0, 200),
      status: "active",
      discountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
      pricePaidSnapshot: serverRes.priceSnapshot,
      validityDaysSnapshot: serverRes.validityDaysSnapshot,
      termsSnapshot: serverRes.termsSnapshot,
      cardColorId: serverRes.cardColorId,
      cardColorHex: serverRes.cardColorHex,
      source: "offline_cash",
      receiptReference: serverRes.receiptReference,
      applicationId: serverRes.applicationId,
      qrSignature: serverRes.qrSignature,
      issuedAtMs: serverRes.issuedAtMs,
      expiresAtMs: serverRes.expiresAtMs,
      issuedAt: serverTimestamp(),
      renewedCount: Number(existingData?.renewedCount || 0) + (existingData ? 1 : 0),
      usageCount: Number(existingData?.usageCount || 0),
      totalDiscountSaved: roundRupees(Number(existingData?.totalDiscountSaved || 0)),
      createdAt: existingData?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(auditRef, {
      logId: auditRef.id,
      shopId: params.shopId,
      actorUid: params.user.uid,
      actorRole: "shopkeeper",
      targetCustomerId: params.targetCustomerId,
      action: "manual_cash_assignment",
      summary: `Offline cash membership assigned to ${params.targetCustomerName} (₹${serverRes.priceSnapshot}, Receipt ${serverRes.receiptReference})`,
      metadata: `${serverRes.membershipNumber}${params.notes ? ` · ${params.notes}` : ""}`.slice(0, 950),
      createdAt: serverTimestamp(),
    });
  });

  await sendNotification({
    userId: params.targetCustomerId,
    title: `${serverRes.shopName} Membership Activated!`,
    message: `Your paid digital membership card (${serverRes.membershipNumber}) is now active via offline cash receipt ${serverRes.receiptReference}. Enjoy 2% OFF on eligible items at ${serverRes.shopName}.`,
    type: "payment",
  });

  return serverRes;
}

export async function reviewMembershipApplicationApi(params: {
  user: User;
  application: MembershipApplicationDoc;
  decision: "approve" | "reject";
  rejectionReason?: string;
}) {
  const serverRes = await authedJsonPost<{
    ok: true;
    decision: "approve" | "reject";
    cardId?: string;
    membershipNumber?: string;
    issuedAtMs?: number;
    expiresAtMs?: number;
    qrSignature?: string;
    receiptReference?: string;
    rejectionReason?: string;
  }>(params.user, "/api/memberships/shopkeeper/review-decision", {
    applicationId: params.application.applicationId || params.application.id,
    shopId: params.application.shopId,
    decision: params.decision,
    rejectionReason: params.rejectionReason || "",
  });

  const appId = params.application.applicationId || params.application.id;

  await runTransaction(db, async (tx) => {
    const appRef = doc(db, "membershipApplications", appId);
    const appSnap = await tx.get(appRef);
    if (!appSnap.exists()) throw new Error("Application not found.");
    const appData = appSnap.data() as MembershipApplicationDoc;

    const payId = appData.paymentId;
    const payRef = payId ? doc(db, "membershipPayments", payId) : null;
    const cardId = serverRes.cardId || makeMembershipCardDocId(appData.shopId, appData.customerId);
    const cardRef = doc(db, "membershipCards", cardId);
    const existingCardSnap = serverRes.decision === "approve" ? await tx.get(cardRef) : null;
    const auditRef = doc(collection(db, "membershipAuditLogs"));

    if (serverRes.decision === "approve") {
      if (payRef) {
        tx.update(payRef, {
          verificationStatus: "verified",
          verifiedBy: params.user.uid,
          verifiedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(appRef, {
        status: "active",
        cardId,
        reviewedBy: params.user.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const existingCard = existingCardSnap?.exists() ? existingCardSnap.data() : null;
      tx.set(cardRef, {
        cardId,
        membershipNumber: serverRes.membershipNumber,
        shopId: appData.shopId,
        shopName: appData.shopName,
        shopLogoUrl: appData.shopLogoUrl || "",
        customerId: appData.customerId,
        customerName: appData.customerName,
        customerEmail: appData.customerEmail || "",
        status: "active",
        discountPercent: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
        pricePaidSnapshot: appData.priceSnapshot,
        validityDaysSnapshot: appData.validityDaysSnapshot,
        termsSnapshot: appData.termsSnapshot || "",
        cardColorId: appData.cardColorIdSnapshot || "emerald_forest",
        cardColorHex: appData.cardColorHexSnapshot || "#065F46",
        source: appData.applicationType === "renewal" ? "renewal" : "online_application",
        receiptReference: serverRes.receiptReference || appData.applicationReference,
        applicationId: appId,
        qrSignature: serverRes.qrSignature,
        issuedAtMs: serverRes.issuedAtMs,
        expiresAtMs: serverRes.expiresAtMs,
        issuedAt: serverTimestamp(),
        renewedCount:
          Number(existingCard?.renewedCount || 0) +
          (appData.applicationType === "renewal" ? 1 : 0),
        usageCount: Number(existingCard?.usageCount || 0),
        totalDiscountSaved: roundRupees(Number(existingCard?.totalDiscountSaved || 0)),
        createdAt: existingCard?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        logId: auditRef.id,
        shopId: appData.shopId,
        actorUid: params.user.uid,
        actorRole: "shopkeeper",
        targetCustomerId: appData.customerId,
        action: appData.applicationType === "renewal" ? "renewal_approved" : "application_approved",
        summary: `Approved ${appData.customerName}'s membership (${serverRes.membershipNumber}) for ₹${appData.priceSnapshot}`,
        metadata: `App ${appData.applicationReference}`,
        createdAt: serverTimestamp(),
      });
    } else {
      if (payRef) {
        tx.update(payRef, {
          verificationStatus: "rejected",
          rejectionReason: serverRes.rejectionReason || "Rejected by Shop Owner",
          verifiedBy: params.user.uid,
          verifiedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(appRef, {
        status: "rejected",
        rejectionReason: serverRes.rejectionReason || "Rejected by Shop Owner",
        reviewedBy: params.user.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        logId: auditRef.id,
        shopId: appData.shopId,
        actorUid: params.user.uid,
        actorRole: "shopkeeper",
        targetCustomerId: appData.customerId,
        action: "application_rejected",
        summary: `Rejected ${appData.customerName}'s membership application`,
        metadata: (serverRes.rejectionReason || "").slice(0, 400),
        createdAt: serverTimestamp(),
      });
    }
  });

  if (serverRes.decision === "approve") {
    await sendNotification({
      userId: params.application.customerId,
      title: `${params.application.shopName} Membership Active!`,
      message: `Your membership card (${serverRes.membershipNumber}) has been approved! Enjoy a fixed 2% OFF on eligible items from ${params.application.shopName}.`,
      type: "payment",
    });
  } else {
    await sendNotification({
      userId: params.application.customerId,
      title: `${params.application.shopName} Membership Update`,
      message: `Your membership application (${params.application.applicationReference}) was rejected: ${serverRes.rejectionReason || "Please contact the shop owner."}`,
      type: "shop",
    });
  }

  return serverRes;
}

export async function submitCustomerMembershipApplicationApi(params: {
  user: User;
  customerName: string;
  customerEmail: string;
  settings: ShopMembershipSettingDoc;
  applicationType: "new" | "renewal";
  paymentMethod: "shop_qr" | "online";
  qrProof?: {
    utrNumber: string;
    screenshotHash: string;
    screenshotPreview: string;
    extractedAmount: number | null;
    transactionStatus: string;
    amountMatchStatus: string;
    isPaymentScreenshot: boolean;
  };
  onlineChannel?: {
    channel: "upi" | "card" | "netbanking";
    instrumentLabel: string;
  };
}) {
  const { user, settings, applicationType, paymentMethod } = params;
  const appId = `memapp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const payId = `mempay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const appRefCode = `APP-${settings.shopId.slice(0, 4).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

  let verificationToken = "";
  let utrClaimId = "";
  let hashClaimId = "";
  let normalizedUtr = "";
  let gatewayTxnId = "";
  let instrumentLabel = "";

  if (paymentMethod === "shop_qr") {
    if (!params.qrProof) {
      throw new Error("Please upload your shop UPI payment screenshot before submitting.");
    }
    const qrRes = await authedJsonPost<{
      ok: true;
      normalizedUtr: string;
      utrClaimId: string;
      hashClaimId: string;
      verificationToken: string;
      serverAmount: number;
    }>(user, "/api/memberships/validate-qr-payment", {
      shopId: settings.shopId,
      applicationId: appId,
      applicationType,
      utrNumber: params.qrProof.utrNumber,
      screenshotHash: params.qrProof.screenshotHash,
      extractedAmount: params.qrProof.extractedAmount,
      transactionStatus: params.qrProof.transactionStatus,
      amountMatchStatus: params.qrProof.amountMatchStatus,
      isPaymentScreenshot: params.qrProof.isPaymentScreenshot,
    });
    verificationToken = qrRes.verificationToken;
    utrClaimId = qrRes.utrClaimId;
    hashClaimId = qrRes.hashClaimId;
    normalizedUtr = qrRes.normalizedUtr;
    instrumentLabel = `Shop UPI QR · UTR ${normalizedUtr}`;
  } else {
    if (!params.onlineChannel) {
      throw new Error("Please select an online payment option.");
    }
    const onlineRes = await authedJsonPost<{
      ok: true;
      transactionId: string;
      verificationToken: string;
      serverAmount: number;
      instrumentLabel: string;
    }>(user, "/api/memberships/verify-online-payment", {
      shopId: settings.shopId,
      applicationId: appId,
      applicationType,
      channel: params.onlineChannel.channel,
      instrumentLabel: params.onlineChannel.instrumentLabel,
    });
    gatewayTxnId = onlineRes.transactionId;
    verificationToken = onlineRes.verificationToken;
    instrumentLabel = onlineRes.instrumentLabel;
  }

  // Atomic Firestore write claiming payment proof & creating pending/review application
  await runTransaction(db, async (tx) => {
    if (paymentMethod === "shop_qr" && utrClaimId && hashClaimId) {
      const utrRef = doc(db, "paymentClaims", utrClaimId);
      const hashRef = doc(db, "paymentClaims", hashClaimId);
      const [uSnap, hSnap] = await Promise.all([tx.get(utrRef), tx.get(hashRef)]);
      if (uSnap.exists()) {
        throw new Error("This UTR reference has already been used for another payment.");
      }
      if (hSnap.exists()) {
        throw new Error("This payment screenshot has already been used.");
      }
      tx.set(utrRef, {
        claimType: "utr",
        value: normalizedUtr,
        orderId: appId,
        shopId: settings.shopId,
        customerId: user.uid,
        amount: settings.price,
        claimScope: "membership",
        createdAt: serverTimestamp(),
      });
      tx.set(hashRef, {
        claimType: "screenshot_hash",
        value: params.qrProof!.screenshotHash,
        orderId: appId,
        shopId: settings.shopId,
        customerId: user.uid,
        amount: settings.price,
        claimScope: "membership",
        createdAt: serverTimestamp(),
      });
    }

    const appDocRef = doc(db, "membershipApplications", appId);
    const payDocRef = doc(db, "membershipPayments", payId);
    const auditRef = doc(collection(db, "membershipAuditLogs"));

    tx.set(payDocRef, {
      paymentId: payId,
      applicationId: appId,
      shopId: settings.shopId,
      shopName: settings.shopName,
      customerId: user.uid,
      customerName: params.customerName.slice(0, 120),
      amount: settings.price,
      paymentMethod,
      channel: paymentMethod === "shop_qr" ? "qr" : params.onlineChannel?.channel || "online",
      instrumentLabel: instrumentLabel.slice(0, 120),
      verificationStatus: "submitted",
      utrNumber: normalizedUtr,
      screenshotHash: params.qrProof?.screenshotHash || "",
      screenshotPreview: params.qrProof?.screenshotPreview || "",
      gatewayTransactionId: gatewayTxnId,
      receiptReference: normalizedUtr || gatewayTxnId || appRefCode,
      verificationToken,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(appDocRef, {
      applicationId: appId,
      applicationReference: appRefCode,
      shopId: settings.shopId,
      shopName: settings.shopName,
      shopLogoUrl: settings.shopLogoUrl || "",
      customerId: user.uid,
      customerName: params.customerName.slice(0, 120),
      customerEmail: params.customerEmail.slice(0, 200),
      applicationType,
      source: applicationType === "renewal" ? "renewal" : "online_application",
      paymentMethod,
      priceSnapshot: settings.price,
      validityDaysSnapshot: settings.validityDays,
      discountPercentSnapshot: FIXED_MEMBERSHIP_DISCOUNT_PERCENT,
      termsSnapshot: settings.termsText,
      cardColorHexSnapshot: settings.cardColorHex,
      cardColorIdSnapshot: settings.cardColorId,
      termsAccepted: true,
      status: "under_review",
      paymentId: payId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(auditRef, {
      logId: auditRef.id,
      shopId: settings.shopId,
      actorUid: user.uid,
      actorRole: "customer",
      targetCustomerId: user.uid,
      action:
        applicationType === "renewal"
          ? "renewal_application_submitted"
          : "application_submitted",
      summary: `${params.customerName} submitted a paid membership application (${appRefCode}) for ₹${settings.price}`,
      metadata: instrumentLabel.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  });

  // Notify Shop Owner & Customer
  await Promise.allSettled([
    sendNotification({
      userId: settings.shopId,
      title: "New Membership Application",
      message: `${params.customerName} applied for a ${settings.shopName} digital membership (₹${settings.price}) via ${
        paymentMethod === "shop_qr" ? "Shop UPI QR" : "Online Payment"
      }. Review & approve in Memberships.`,
      type: "payment",
    }),
    sendNotification({
      userId: user.uid,
      title: "Membership Application Submitted",
      message: `Your application (${appRefCode}) for ${settings.shopName} is under Shop Owner review. Your card & 2% discount activate once approved.`,
      type: "shop",
    }),
  ]);

  return { applicationId: appId, applicationReference: appRefCode, paymentId: payId };
}

export async function verifyMembershipQrApi(user: User, qrPayloadText: string) {
  return authedJsonPost<{
    ok: true;
    valid: boolean;
    reason?: string;
    card?: MembershipCardDoc;
  }>(user, "/api/memberships/verify-qr", { qrPayload: qrPayloadText });
}

/**
 * Generates and downloads a clean high-resolution PNG card image locally via HTML5 Canvas
 * using the card's exact shop color theme and membership snapshot.
 */
export async function downloadDigitalMembershipCardPng(
  card: MembershipCardDoc,
  qrDataUrl?: string
): Promise<void> {
  const theme = getMembershipThemeByIdOrHex(card.cardColorId, card.cardColorHex);
  const effectiveStatus = getEffectiveCardStatus(card);

  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering unavailable.");

  // Rounded card background
  const r = 36;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(canvas.width - r, 0);
  ctx.quadraticCurveTo(canvas.width, 0, canvas.width, r);
  ctx.lineTo(canvas.width, canvas.height - r);
  ctx.quadraticCurveTo(canvas.width, canvas.height, canvas.width - r, canvas.height);
  ctx.lineTo(r, canvas.height);
  ctx.quadraticCurveTo(0, canvas.height, 0, canvas.height - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, theme.hex);
  grad.addColorStop(1, theme.accentHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle decorative circles
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.arc(820, 90, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(140, 500, 170, 0, Math.PI * 2);
  ctx.fill();

  // Brand + Shop Name
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.font = "600 20px sans-serif";
  ctx.fillText("VILLAGEMART · SHOP DIGITAL MEMBERSHIP CARD", 48, 64);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 40px sans-serif";
  ctx.fillText(String(card.shopName || "Village Shop").slice(0, 32), 48, 120);

  // Status badge
  const statusLabel = effectiveStatus === "active" ? "ACTIVE • 2% OFF" : "EXPIRED";
  ctx.fillStyle = effectiveStatus === "active" ? "#10B981" : "#EF4444";
  ctx.fillRect(48, 146, 220, 42);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 20px sans-serif";
  ctx.fillText(statusLabel, 68, 174);

  // Member Name & Card Number
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "600 18px sans-serif";
  ctx.fillText("CARDHOLDER", 48, 255);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 32px sans-serif";
  ctx.fillText(String(card.customerName || "Member").slice(0, 28), 48, 296);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "600 18px sans-serif";
  ctx.fillText("MEMBERSHIP NUMBER", 48, 358);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 28px monospace";
  ctx.fillText(String(card.membershipNumber || ""), 48, 396);

  // Dates & Fee Paid
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "600 18px sans-serif";
  ctx.fillText(
    `Issued: ${formatMembershipDate(card.issuedAtMs)}   •   Valid Until: ${formatMembershipDate(
      card.expiresAtMs
    )}   •   Fee Paid: ₹${card.pricePaidSnapshot}`,
    48,
    468
  );

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "500 16px sans-serif";
  ctx.fillText(
    "Valid ONLY for eligible products purchased from this issuing shop. Not transferable.",
    48,
    512
  );

  // Draw QR box on right if provided
  if (qrDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(686, 206, 222, 222);
        ctx.drawImage(img, 698, 218, 198, 198);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = qrDataUrl;
    });
  }

  const link = document.createElement("a");
  link.download = `${card.membershipNumber || "membership-card"}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
