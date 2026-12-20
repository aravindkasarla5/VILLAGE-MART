import QRCode from "qrcode";
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { auth, db, sendNotification } from "./firebase";
import { triggerAdminPushEvent } from "./pushNotificationService";

export type OcrVerdict =
  | "valid"
  | "wrong_screenshot"
  | "failed_transaction"
  | "unreadable"
  | "amount_mismatch"
  | "duplicate"
  | "manual_review";

export interface OcrAnalysisResult {
  ok: boolean;
  verdict: OcrVerdict;
  userMessage: string;
  isPaymentScreenshot: boolean;
  readable: boolean;
  paymentApp: string;
  transactionStatus: "success" | "failed" | "cancelled" | "pending" | "unknown";
  utrNumber: string;
  candidateReferences: string[];
  needsCandidateSelection: boolean;
  extractedAmount: number | null;
  expectedAmount: number;
  amountMatchStatus: "matched" | "mismatch" | "unreadable";
  transactionDate: string;
  recipientInfo: string;
  summaryReason: string;
  screenshotHash: string;
  duplicateUtr: boolean;
  duplicateScreenshot: boolean;
  isSuspicious: boolean;
  suspiciousReasons: string[];
  recentFailedAttempts: number;
  shopQrVerified: boolean;
  shopName: string;
}

export interface ServerSubmissionValidation {
  ok: boolean;
  validated: boolean;
  serverTotal: number;
  normalizedUtr: string;
  utrClaimId: string;
  hashClaimId: string;
  requiresManualReview: boolean;
  verificationToken: string;
}

export interface QrShopProofState {
  shopId: string;
  shopName: string;
  expectedAmount: number;
  screenshotPreviewUrl: string;
  storageScreenshotUrl: string;
  screenshotHash: string;
  utrNumber: string;
  ocrResult: OcrAnalysisResult | null;
  analyzing: boolean;
  uploadedSuccess: boolean;
  manualUtrMode: boolean;
  shopQrAvailable: boolean;
}

export interface OnlineServerVerification {
  ok: boolean;
  verified: boolean;
  transactionId: string;
  serverTotal: number;
  channel: "upi" | "card" | "netbanking";
  instrumentLabel: string;
  signature: string;
}

export function isValidDisplayQrUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  );
}

export function normalizeUtrClient(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/^#/, "")
    .toUpperCase();
}

export function isValidPlausibleUtrClient(raw: string): boolean {
  const clean = normalizeUtrClient(raw);
  if (clean.length < 8 || clean.length > 35) return false;
  if (!/^[A-Z0-9_-]+$/.test(clean)) return false;
  const digits = clean.replace(/\D/g, "");
  if (digits.length < 6) return false;
  if (/^(\d)\1{7,}$/.test(digits)) return false;
  if (/^[6-9]\d{9}$/.test(clean)) return false;
  return true;
}

export async function generateDynamicUpiQrDataUrl(
  upiId: string,
  shopName: string,
  amount: number
): Promise<string> {
  const cleanUpi = upiId.trim();
  const cleanName = (shopName || "VillageMart Shop").trim().slice(0, 50);
  const formattedAmount = (Math.round(amount * 100) / 100).toFixed(2);
  const upiUri = `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(
    cleanName
  )}&am=${encodeURIComponent(formattedAmount)}&cu=INR&tn=${encodeURIComponent(
    `VillageMart ${cleanName}`
  )}`;

  return QRCode.toDataURL(upiUri, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#151412",
      light: "#ffffff",
    },
  });
}

export async function prepareProofImages(file: File): Promise<{
  ocrDataUrl: string;
  storageDataUrl: string;
}> {
  const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
  const maxBytes = 6 * 1024 * 1024;

  if (!allowedTypes.has(file.type.toLowerCase())) {
    throw new Error("Please upload a JPG, JPEG, PNG, or WEBP payment screenshot.");
  }
  if (file.size <= 0 || file.size > maxBytes) {
    throw new Error("Screenshot must be under 6 MB. Please select a valid image.");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });

  // Load into an Image to verify it decodes as a real raster image and build both OCR & Firestore storage variants
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onerror = () => reject(new Error("The selected file is not a readable image."));
    el.onload = () => resolve(el);
    el.src = rawDataUrl;
  });

  if (img.width < 20 || img.height < 20) {
    throw new Error("Image is too small to read payment details.");
  }

  // High-resolution copy for server-side OCR (keeps crisp small UTR digits, under ~1.8 MB)
  const ocrScale = Math.min(1, 1400 / Math.max(img.width, img.height));
  const ocrCanvas = document.createElement("canvas");
  ocrCanvas.width = Math.max(1, Math.round(img.width * ocrScale));
  ocrCanvas.height = Math.max(1, Math.round(img.height * ocrScale));
  const ocrCtx = ocrCanvas.getContext("2d");
  if (!ocrCtx) throw new Error("Unable to process image in browser.");
  ocrCtx.fillStyle = "#ffffff";
  ocrCtx.fillRect(0, 0, ocrCanvas.width, ocrCanvas.height);
  ocrCtx.drawImage(img, 0, 0, ocrCanvas.width, ocrCanvas.height);
  const ocrDataUrl =
    file.size <= 2 * 1024 * 1024 && rawDataUrl.startsWith("data:image/")
      ? rawDataUrl
      : ocrCanvas.toDataURL("image/jpeg", 0.9);

  // Compact Firestore storage copy (<= 135,000 chars) so Shopkeeper & Admin can inspect screenshot securely
  const maxChars = 135000;
  let width = Math.min(img.width, 640);
  let height = Math.max(1, Math.round((img.height / img.width) * width));
  let storageDataUrl = "";

  for (let pass = 0; pass < 4; pass++) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of [0.8, 0.68, 0.56, 0.44, 0.34]) {
      const candidate = canvas.toDataURL("image/jpeg", q);
      if (candidate.length <= maxChars) {
        storageDataUrl = candidate;
        break;
      }
    }
    if (storageDataUrl) break;
    width = Math.max(240, Math.round(width * 0.78));
    height = Math.max(240, Math.round((img.height / img.width) * width));
  }

  return {
    ocrDataUrl,
    storageDataUrl: storageDataUrl || ocrCanvas.toDataURL("image/jpeg", 0.3).slice(0, maxChars),
  };
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in to verify your payment.");
  }
  const token = await currentUser.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export async function analyzePaymentScreenshotApi(params: {
  imageDataUrl: string;
  shopId: string;
  cartItems?: Array<{
    itemType?: "product" | "combo";
    productId?: string;
    comboId?: string;
    quantity: number;
  }>;
  expectedAmount?: number;
  orderId?: string;
  purpose?: "order" | "membership";
}): Promise<OcrAnalysisResult> {
  const headers = await getBearerHeaders();
  const resp = await fetch("/api/payment/analyze-screenshot", {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err: any = new Error(
      data?.error || "Unable to read payment details. Please upload a clearer screenshot."
    );
    err.code = data?.code || "OCR_FAILED";
    err.serverAmount = data?.serverAmount;
    throw err;
  }
  return data as OcrAnalysisResult;
}

export async function validatePaymentSubmissionApi(params: {
  shopId: string;
  cartItems?: Array<{
    itemType?: "product" | "combo";
    productId?: string;
    comboId?: string;
    quantity: number;
  }>;
  orderId?: string;
  utrNumber: string;
  screenshotHash: string;
  extractedAmount: number | null;
  transactionStatus: string;
  amountMatchStatus: string;
  isPaymentScreenshot: boolean;
  idempotencyKey: string;
}): Promise<ServerSubmissionValidation> {
  const headers = await getBearerHeaders();
  const resp = await fetch("/api/payment/validate-submission", {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err: any = new Error(
      data?.error || "Payment validation failed. Please review your payment screenshot."
    );
    err.code = data?.code || "VALIDATION_FAILED";
    throw err;
  }
  return data as ServerSubmissionValidation;
}

export async function verifyOnlinePaymentApi(params: {
  channel: "upi" | "card" | "netbanking";
  instrumentLabel: string;
  shopItemsByShop?: Record<
    string,
    Array<{
      itemType?: "product" | "combo";
      productId?: string;
      comboId?: string;
      quantity: number;
    }>
  >;
  orderId?: string;
}): Promise<OnlineServerVerification> {
  const headers = await getBearerHeaders();
  const resp = await fetch("/api/payment/verify-online", {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || "Online payment verification failed. Please try again.");
  }
  return data as OnlineServerVerification;
}

export async function claimPaymentUniqueness(params: {
  utrClaimId: string;
  hashClaimId: string;
  normalizedUtr: string;
  screenshotHash: string;
  orderId: string;
  shopId: string;
  customerId: string;
  amount: number;
}): Promise<void> {
  const {
    utrClaimId,
    hashClaimId,
    normalizedUtr,
    screenshotHash,
    orderId,
    shopId,
    customerId,
    amount,
  } = params;

  await setDoc(doc(db, "paymentClaims", utrClaimId), {
    claimType: "utr",
    value: normalizedUtr.slice(0, 120),
    orderId,
    shopId,
    customerId,
    amount,
    createdAt: serverTimestamp(),
  });

  await setDoc(doc(db, "paymentClaims", hashClaimId), {
    claimType: "screenshot_hash",
    value: screenshotHash.slice(0, 64),
    orderId,
    shopId,
    customerId,
    amount,
    createdAt: serverTimestamp(),
  });
}

export type SuspiciousAlertType =
  | "amount_mismatch"
  | "duplicate_utr"
  | "reused_screenshot"
  | "failed_transaction"
  | "invalid_screenshot"
  | "unreadable_screenshot"
  | "utr_inconsistency"
  | "repeated_failures"
  | "shop_qr_mismatch"
  | "order_mismatch"
  | "manual_review";

export async function logSuspiciousPaymentAlert(params: {
  orderId?: string;
  shopId: string;
  shopName: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  orderAmount: number;
  extractedAmount?: number | null;
  extractedUtr?: string;
  screenshotHash?: string;
  paymentScreenshotUrl?: string;
  alertType: SuspiciousAlertType;
  severity: "low" | "medium" | "high" | "critical";
  reason: string;
  paymentStatus?: string;
  notifyShopkeeper?: boolean;
}): Promise<void> {
  try {
    const alertRef = await addDoc(collection(db, "paymentAlerts"), {
      orderId: (params.orderId || "").slice(0, 128),
      shopId: params.shopId,
      shopName: (params.shopName || "Village Shop").slice(0, 140),
      customerId: params.customerId,
      customerName: (params.customerName || "Customer").slice(0, 120),
      customerEmail: (params.customerEmail || "").slice(0, 200),
      orderAmount: Number(params.orderAmount || 0),
      extractedAmount:
        typeof params.extractedAmount === "number" && Number.isFinite(params.extractedAmount)
          ? params.extractedAmount
          : null,
      extractedUtr: (params.extractedUtr || "").slice(0, 120),
      screenshotHash: (params.screenshotHash || "").slice(0, 64),
      paymentScreenshotUrl: (params.paymentScreenshotUrl || "").slice(0, 150000),
      alertType: params.alertType,
      severity: params.severity,
      reason: params.reason.slice(0, 500),
      paymentStatus: (params.paymentStatus || "flagged").slice(0, 40),
      resolved: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (alertRef?.id && auth.currentUser) {
      triggerAdminPushEvent(auth.currentUser, {
        eventType: "admin_suspicious_payment",
        alertId: alertRef.id,
      });
    }

    if (params.notifyShopkeeper) {
      await sendNotification({
        userId: params.shopId,
        title: "Suspicious Payment Proof Alert",
        message: `${params.customerName} (${params.shopName}) triggered a payment check for ₹${params.orderAmount}: ${params.reason}`.slice(
          0,
          480
        ),
        type: "payment",
        orderId: params.orderId,
      });
    }
  } catch {
    // Non-blocking audit logging
  }
}
