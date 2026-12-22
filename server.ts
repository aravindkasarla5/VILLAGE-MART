import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { createWorker } from "tesseract.js";
import {
  buildAdminNewOrderPayload,
  buildAdminNewUserPayload,
  buildAdminSupportEscalatedPayload,
  buildAdminSupportReopenedPayload,
  buildAdminSupportReplyPayload,
  buildAdminSupportTicketPayload,
  buildAdminSuspiciousPaymentPayload,
  buildCustomerCancelledShopOwnerPayload,
  buildNewOrderCustomerPayload,
  buildNewOrderShopOwnerPayload,
  buildOrderStatusCustomerPayload,
  buildPaymentStatusCustomerPayload,
  buildReferralRewardCustomerPayload,
  buildShopApprovalChangedPayload,
  buildShopLowStockPayload,
  buildShopTicketAssignedPayload,
  buildShopTicketCreatedPayload,
  buildShopTicketCustomerReplyPayload,
  buildShopTicketReopenedPayload,
  buildSupportReplyCustomerPayload,
  buildSupportStatusCustomerPayload,
  buildWalletCreditedCustomerPayload,
  buildWalletRefundCustomerPayload,
  countActiveRegisteredCustomersAsServer,
  deactivateOtherUsersWithTokenHashInFirestore,
  dispatchPushNotification,
  dispatchPushToAdmins,
  fetchFirestoreDocumentAsServer,
  getPushServerReadiness,
  isValidFcmTokenFormat,
  registerDeviceInMemory,
  unregisterDeviceInMemory,
} from "./src/server/fcmService.ts";
import {
  calculateAuthoritativeMembershipDiscount,
  registerMembershipRoutes,
} from "./src/server/membershipRoutes.ts";
import { registerKathaRoutes } from "./src/server/kathaRoutes.ts";
import { registerSupportRoutes } from "./src/server/supportRoutes.ts";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

const firebaseConfigPath = path.resolve(__dirname, "firebase-applet-config.json");
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, "utf8")
);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // 6 MB

// In-memory sliding window trackers for rate-limiting, idempotency & suspicious retries
const failedAttemptsByUser = new Map<string, number[]>();
const rateLimitBuckets = new Map<string, number[]>();
const idempotencyCache = new Map<
  string,
  { timestamp: number; response: Record<string, unknown> }
>();

const MAX_RATE_LIMIT_BUCKETS = 5000;
const MAX_FAILED_ATTEMPT_USERS = 5000;
const MAX_IDEMPOTENCY_ENTRIES = 5000;
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const UPSTREAM_FETCH_TIMEOUT_MS = 10_000;

function isValidCollectionPath(collectionPath: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(collectionPath);
}

function isValidIdempotencyKey(raw: string): boolean {
  return /^[a-zA-Z0-9_-]{8,96}$/.test(raw);
}

function pruneIdempotencyCache(now = Date.now()) {
  if (idempotencyCache.size < MAX_IDEMPOTENCY_ENTRIES) return;
  for (const [k, entry] of idempotencyCache.entries()) {
    if (now - entry.timestamp >= IDEMPOTENCY_TTL_MS) {
      idempotencyCache.delete(k);
    }
  }
  while (idempotencyCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
    const oldestKey = idempotencyCache.keys().next().value;
    if (!oldestKey) break;
    idempotencyCache.delete(oldestKey);
  }
}

const SIGNING_SECRET =
  process.env.PAYMENT_SIGNING_SECRET || crypto.randomBytes(32).toString("hex");
const SUPER_ADMIN_EMAIL = "aravindkasarla5@gmail.com";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("OCR service is not configured on the server (missing GEMINI_API_KEY).");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

interface ParsedOcrOutput {
  isPaymentScreenshot: boolean;
  readable: boolean;
  paymentApp: string;
  transactionStatus: string;
  utrNumber: string;
  candidateReferences: string[];
  extractedAmount: number;
  transactionDate: string;
  recipientInfo: string;
  summaryReason: string;
}

let tesseractWorkerPromise: Promise<any> | null = null;
let tesseractQueue: Promise<any> = Promise.resolve();

async function getTesseractWorker() {
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = createWorker("eng").catch((err) => {
      tesseractWorkerPromise = null;
      throw err;
    });
  }
  return tesseractWorkerPromise;
}

interface DecodedRgbaImage {
  width: number;
  height: number;
  data: Uint8Array | Buffer;
}

function decodeImageToRgba(imgBuffer: Buffer, mimeType: string): DecodedRgbaImage | null {
  try {
    if (mimeType === "image/png") {
      const png = PNG.sync.read(imgBuffer);
      return { width: png.width, height: png.height, data: png.data };
    }
    if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
      const decoded = jpeg.decode(imgBuffer, { useTArray: true, maxMemoryUsageInMB: 64 });
      if (decoded && decoded.width > 0 && decoded.height > 0 && decoded.data) {
        return { width: decoded.width, height: decoded.height, data: decoded.data };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function preprocessReceiptForTesseract(
  imgBuffer: Buffer,
  mimeType: string
): { invertedFullPng: Buffer | null; topHeroPng: Buffer | null; isDarkMode: boolean } {
  const decoded = decodeImageToRgba(imgBuffer, mimeType);
  if (!decoded) {
    return { invertedFullPng: null, topHeroPng: null, isDarkMode: false };
  }

  try {
    const { width, height, data } = decoded;
    const totalPixels = width * height;
    if (totalPixels <= 0) {
      return { invertedFullPng: null, topHeroPng: null, isDarkMode: false };
    }

    // Sample pixel luminance across the screenshot to detect dark-mode UPI receipts (PhonePe / GPay / Paytm)
    let lumSum = 0;
    let samples = 0;
    const step = Math.max(1, Math.floor(totalPixels / 8000));
    for (let px = 0; px < totalPixels; px += step) {
      const idx = px * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      lumSum += lum;
      samples += 1;
    }
    const avgLum = samples > 0 ? lumSum / samples : 255;
    const isDarkMode = avgLum < 135;

    const toContrastedGray = (r: number, g: number, b: number, invert: boolean): number => {
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const base = invert ? 255 - lum : lum;
      if (base < 145) return Math.max(0, Math.round(base * 0.62));
      return Math.min(255, Math.round(base * 1.15));
    };

    let invertedFullPng: Buffer | null = null;
    if (isDarkMode) {
      const out = new PNG({ width, height });
      for (let i = 0; i < data.length; i += 4) {
        const val = toContrastedGray(data[i], data[i + 1], data[i + 2], true);
        out.data[i] = val;
        out.data[i + 1] = val;
        out.data[i + 2] = val;
        out.data[i + 3] = 255;
      }
      invertedFullPng = PNG.sync.write(out);
    }

    // Build a top-55% hero crop (upscaled 2x if narrow) to read large top/right-aligned amounts cleanly
    const cropHeight = Math.max(1, Math.min(height, Math.round(height * 0.55)));
    const scale = width < 850 ? 2 : 1;
    const outW = width * scale;
    const outH = cropHeight * scale;
    const heroPng = new PNG({ width: outW, height: outH });
    for (let y = 0; y < outH; y++) {
      const srcY = Math.min(cropHeight - 1, Math.floor(y / scale));
      for (let x = 0; x < outW; x++) {
        const srcX = Math.min(width - 1, Math.floor(x / scale));
        const srcIdx = (srcY * width + srcX) * 4;
        const dstIdx = (y * outW + x) * 4;
        const val = toContrastedGray(
          data[srcIdx],
          data[srcIdx + 1],
          data[srcIdx + 2],
          isDarkMode
        );
        heroPng.data[dstIdx] = val;
        heroPng.data[dstIdx + 1] = val;
        heroPng.data[dstIdx + 2] = val;
        heroPng.data[dstIdx + 3] = 255;
      }
    }
    const topHeroPng = PNG.sync.write(heroPng);

    return { invertedFullPng, topHeroPng, isDarkMode };
  } catch {
    return { invertedFullPng: null, topHeroPng: null, isDarkMode: false };
  }
}

function extractPrintedAmountsFromUpiText(
  text: string,
  strongCount: number,
  expectedAmount?: number
): number {
  const foundCandidates: number[] = [];
  const pushValid = (raw: string) => {
    const cleaned = String(raw || "").replace(/,/g, "").trim();
    if (!cleaned) return;
    const numeric = Number(cleaned);
    if (Number.isFinite(numeric) && numeric > 0 && numeric <= 500000) {
      const rounded = roundRupees(numeric);
      if (!foundCandidates.some((v) => Math.abs(v - rounded) < 0.005)) {
        foundCandidates.push(rounded);
      }
    }
  };

  // Pattern 1: Explicit currency symbols & rupee prefixes (including common Tesseract ₹ glyph misreads)
  const currencyPatterns = [
    /(?:₹|rs\.?|inr|¥|€|£|§)\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi,
    /(?:amount\s*paid|paid\s*amount|total\s*paid|amount)\s*[:\-]?\s*(?:₹|rs\.?|inr|¥|€|£|§)?\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi,
  ];
  for (const rx of currencyPatterns) {
    let am: RegExpExecArray | null;
    while ((am = rx.exec(text)) !== null) {
      pushValid(am[1]);
    }
  }

  // Pattern 2: PhonePe / Paytm / Bank inline right-aligned amounts on Paid to / Debited from / Sent to lines
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (strongCount >= 1) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/\b(paid\s*to|debited\s*from|sent\s*to|transfer(?:red)?\s*to|paid)\b/i.test(line)) {
        const trailingMatch = line.match(
          /(?:^|\s)(?:[₹¥€£§FfZzRr?tE]\s*)?([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]{1,6}(?:\.[0-9]{1,2})?)\s*$/
        );
        if (trailingMatch) {
          pushValid(trailingMatch[1]);
        }
        // Sometimes the amount wraps onto the immediately following line
        const nextLine = lines[i + 1] || "";
        const nextStandalone = nextLine.match(
          /^(?:[₹¥€£§FfZzRr?tE]\s*)?([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]{1,6}(?:\.[0-9]{1,2})?)$/
        );
        if (nextStandalone) {
          pushValid(nextStandalone[1]);
        }
      }
    }

    // Pattern 3: Google Pay / PhonePe top hero amount line (often drops or misreads the ₹ glyph in dark mode)
    for (let i = 0; i < Math.min(lines.length, 10); i++) {
      const heroMatch = lines[i].match(
        /^(?:[₹¥€£§FfZzRr?tE]\s*)?([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]{1,6}(?:\.[0-9]{1,2})?)$/
      );
      if (heroMatch) {
        const surrounding = [
          lines[Math.max(0, i - 1)] || "",
          ...lines.slice(i + 1, i + 5),
        ]
          .join(" ")
          .toLowerCase();
        if (
          /\b(pay\s*again|completed|paid|successful|split\s*with|sent|debited|transaction|upi|to\s+[a-z])\b/.test(
            surrounding
          )
        ) {
          pushValid(heroMatch[1]);
        }
      }
    }
  }

  if (foundCandidates.length === 0) return -1;

  // If multiple genuinely printed amounts exist on the receipt (e.g., paid amount + ₹5 cashback),
  // prefer the printed amount matching expectedAmount; otherwise return the primary printed amount
  // so genuine mismatches are NEVER masked.
  if (
    typeof expectedAmount === "number" &&
    Number.isFinite(expectedAmount) &&
    expectedAmount > 0
  ) {
    const exactPrinted = foundCandidates.find(
      (amt) => Math.abs(amt - expectedAmount) <= 0.01
    );
    if (exactPrinted !== undefined) return exactPrinted;
  }

  return foundCandidates[0];
}

function parseUpiReceiptFromOcrText(
  rawText: string,
  orderId?: string,
  expectedAmount?: number
): ParsedOcrOutput {
  const text = String(rawText || "").replace(/\r/g, "\n");
  const compact = text.replace(/\s+/g, " ").trim();
  const lower = compact.toLowerCase();
  const alnumCount = compact.replace(/[^a-z0-9]/gi, "").length;

  // 1. Detect payment app
  let paymentApp = "UPI App";
  if (
    /\b(google\s*pay|gpay|pay\s*again|split\s*with\s*friends|google\s*transaction\s*id|upi\s*transaction\s*id)\b/i.test(
      compact
    )
  ) {
    paymentApp = "Google Pay";
  } else if (/\b(phonepe|phone\s*pe|transaction\s*successful|debited\s*from)\b/i.test(compact)) {
    paymentApp = "PhonePe";
  } else if (/\b(paytm|paid\s*successfully|upi\s*ref\s*no)\b/i.test(compact)) {
    paymentApp = "Paytm";
  } else if (/\bbhim\b/i.test(compact)) {
    paymentApp = "BHIM UPI";
  } else if (/\bamazon\s*pay\b/i.test(compact)) {
    paymentApp = "Amazon Pay";
  } else if (/\bwhatsapp\b/i.test(compact)) {
    paymentApp = "WhatsApp Pay";
  } else if (
    /\b(hdfc\s*bank|state\s*bank|sbi|icici\s*bank|axis\s*bank|kotak|canara|pnb|bank\s*of\s*baroda|imps|neft)\b/i.test(
      compact
    )
  ) {
    paymentApp = "Bank UPI";
  }

  // 2. Detect strong payment indicators to distinguish genuine payment receipts from non-payment images
  const strongIndicators = [
    /\bupi\b/i,
    /\butr\b/i,
    /\brrn\b/i,
    /\b(upi\s*transaction\s*id|google\s*transaction\s*id|transaction\s*id|txn\s*id|upi\s*ref|ref\s*no|bank\s*ref)\b/i,
    /\b(google\s*pay|gpay|phonepe|paytm|bhim|amazon\s*pay|pay\s*again|split\s*with\s*friends)\b/i,
    /\b(payment\s*successful|transaction\s*successful|paid\s*successfully|money\s*sent|debited\s*from|paid\s*to)\b/i,
    /\b(hdfc\s*bank|icici\s*bank|axis\s*bank|sbi|state\s*bank|kotak|imps|neft)\b/i,
  ];
  const strongCount = strongIndicators.reduce((acc, rx) => acc + (rx.test(compact) ? 1 : 0), 0);
  const hasStatusWord =
    /\b(completed|paid|successful|success|failed|declined|cancelled|canceled|pending|processing)\b/i.test(
      compact
    );
  const hasCurrency = /(?:₹|rs\.?|inr)\s*[0-9]/i.test(compact);

  // 3. Extract candidate UTR / Transaction Reference IDs (never fabricating)
  const prioritizedRefs: string[] = [];
  const labeledRegex =
    /(?:utr(?:\s*(?:no|number|id))?|upi\s*(?:transaction|txn)\s*id|upi\s*ref(?:\s*(?:no|number|id))?|bank\s*ref(?:\s*(?:no|number))?|rrn|ref(?:erence)?\s*(?:no|number|id)|transaction\s*id|txn\s*id)\s*[:#-]?\s*[\n\s]*([A-Z0-9_-]{8,35})/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledRegex.exec(text)) !== null) {
    const cleaned = normalizeUtr(m[1] || "");
    if (isValidPlausibleUtr(cleaned, orderId)) {
      prioritizedRefs.push(cleaned);
    }
  }

  // Standard 12-digit Indian NPCI UPI UTR numbers (e.g. 409485035385)
  const twelveDigitRegex = /\b(\d{12})\b/g;
  while ((m = twelveDigitRegex.exec(text)) !== null) {
    const cleaned = normalizeUtr(m[1] || "");
    if (isValidPlausibleUtr(cleaned, orderId)) {
      prioritizedRefs.push(cleaned);
    }
  }

  // PhonePe / bank alphanumeric T-prefixed transaction IDs
  const tRefRegex = /\b(T\d{15,25})\b/gi;
  while ((m = tRefRegex.exec(text)) !== null) {
    const cleaned = normalizeUtr(m[1] || "");
    if (isValidPlausibleUtr(cleaned, orderId)) {
      prioritizedRefs.push(cleaned);
    }
  }

  const candidateReferences = Array.from(new Set(prioritizedRefs));
  const utrNumber = candidateReferences[0] || "";

  // 4. Extract paid amount strictly from printed currency / receipt amount lines
  const extractedAmount = extractPrintedAmountsFromUpiText(
    text,
    strongCount,
    expectedAmount
  );

  // 5. Determine payment receipt validity & status
  const isPaymentScreenshot =
    strongCount >= 2 ||
    (strongCount >= 1 && (hasStatusWord || hasCurrency || Boolean(utrNumber)));
  const readable = alnumCount >= 18;

  let transactionStatus = "unknown";
  if (/\b(payment\s*failed|transaction\s*failed|failed|declined|unsuccessful|rejected)\b/i.test(lower)) {
    transactionStatus = "failed";
  } else if (/\b(cancelled|canceled)\b/i.test(lower)) {
    transactionStatus = "cancelled";
  } else if (/\b(payment\s*pending|transaction\s*pending|processing|in\s*progress|pending)\b/i.test(lower)) {
    transactionStatus = "pending";
  } else if (
    /\b(completed|payment\s*successful|transaction\s*successful|paid\s*successfully|sent\s*successfully|money\s*sent|paid\s*to|pay\s*again|debited\s*from|successful|paid)\b/i.test(
      lower
    )
  ) {
    transactionStatus = "success";
  }

  const dateMatch = compact.match(
    /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{4}(?:,?\s+\d{1,2}:\d{2}\s*(?:am|pm)?)?)\b/i
  );
  const recipientMatch = text.match(/(?:^|\n)\s*(?:to|paid\s*to)\s*[:\-]?\s*([^\n]{2,60})/i);

  return {
    isPaymentScreenshot,
    readable,
    paymentApp,
    transactionStatus,
    utrNumber,
    candidateReferences,
    extractedAmount,
    transactionDate: dateMatch ? dateMatch[1].trim() : "",
    recipientInfo: recipientMatch ? recipientMatch[1].trim() : "",
    summaryReason: isPaymentScreenshot
      ? `Read via server Tesseract OCR (${paymentApp})`
      : readable
      ? "Uploaded image does not appear to be a valid UPI/bank payment receipt."
      : "Image text could not be clearly read.",
  };
}

async function runTesseractReceiptOcr(
  imgBuffer: Buffer,
  mimeType: string,
  orderId?: string,
  expectedAmount?: number
): Promise<ParsedOcrOutput> {
  const runJob = async (): Promise<ParsedOcrOutput> => {
    const worker = await getTesseractWorker();
    const { invertedFullPng, topHeroPng } = preprocessReceiptForTesseract(imgBuffer, mimeType);
    const primaryBuf = invertedFullPng || imgBuffer;
    const primaryRes = await worker.recognize(primaryBuf);
    let bestParsed = parseUpiReceiptFromOcrText(
      primaryRes?.data?.text || "",
      orderId,
      expectedAmount
    );

    const mergeParsed = (base: ParsedOcrOutput, extra: ParsedOcrOutput): ParsedOcrOutput => {
      const mergedCandidates = Array.from(
        new Set([...base.candidateReferences, ...extra.candidateReferences])
      );
      return {
        ...base,
        isPaymentScreenshot: base.isPaymentScreenshot || extra.isPaymentScreenshot,
        readable: base.readable || extra.readable,
        paymentApp: base.paymentApp !== "UPI App" ? base.paymentApp : extra.paymentApp,
        transactionStatus:
          base.transactionStatus !== "unknown" ? base.transactionStatus : extra.transactionStatus,
        utrNumber: base.utrNumber || extra.utrNumber,
        candidateReferences: mergedCandidates,
        extractedAmount:
          base.extractedAmount > 0 ? base.extractedAmount : extra.extractedAmount,
        transactionDate: base.transactionDate || extra.transactionDate,
        recipientInfo: base.recipientInfo || extra.recipientInfo,
      };
    };

    // Pass 2: If dark-mode inversion was used and UTR or amount is still missing, also scan original image
    if (invertedFullPng && (!bestParsed.utrNumber || bestParsed.extractedAmount <= 0)) {
      const origRes = await worker.recognize(imgBuffer);
      const origParsed = parseUpiReceiptFromOcrText(
        origRes?.data?.text || "",
        orderId,
        expectedAmount
      );
      bestParsed = mergeParsed(bestParsed, origParsed);
    }

    // Pass 3: If it is a genuine payment screenshot but the hero paid amount was still missed,
    // run an upscaled high-contrast scan of the top 55% hero region (Google Pay / PhonePe amount header)
    if (topHeroPng && bestParsed.isPaymentScreenshot && bestParsed.extractedAmount <= 0) {
      const heroRes = await worker.recognize(topHeroPng);
      const heroText = String(heroRes?.data?.text || "").replace(/\r/g, "\n");
      const heroAmount = extractPrintedAmountsFromUpiText(heroText, 2, expectedAmount);
      if (heroAmount > 0) {
        bestParsed = {
          ...bestParsed,
          extractedAmount: heroAmount,
        };
      }
    }

    return bestParsed;
  };

  // Serialize Tesseract worker calls safely so concurrent uploads never corrupt worker state
  const resultPromise = tesseractQueue.then(runJob, runJob);
  tesseractQueue = resultPromise.catch(() => {});
  return resultPromise;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  phoneNumber?: string;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedUser | null> {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        firebaseConfig.apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(UPSTREAM_FETCH_TIMEOUT_MS),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        phoneNumber?: string;
      }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: user.email || "",
      emailVerified: user.emailVerified === true,
      idToken,
      phoneNumber: typeof user.phoneNumber === "string" ? user.phoneNumber : undefined,
    };
  } catch {
    return null;
  }
}

function parseFirestoreValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(parseFirestoreValue)
      : [];
  }
  if ("mapValue" in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function parseFirestoreDoc(docJson: any): Record<string, any> | null {
  if (!docJson || !docJson.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = parseFirestoreValue(v);
  }
  return out;
}

async function fetchFirestoreDocument(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<Record<string, any> | null> {
  if (!isValidCollectionPath(collectionPath) || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId
  )}/documents/${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`;

  try {
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: AbortSignal.timeout(UPSTREAM_FETCH_TIMEOUT_MS),
    });
    if (resp.status === 404) return null;
    if (!resp.ok) return null;
    const json = await resp.json();
    return parseFirestoreDoc(json);
  } catch {
    return null;
  }
}

async function fetchPublicFirestoreDocument(
  collectionPath: string,
  docId: string
): Promise<Record<string, any> | null> {
  if (!isValidCollectionPath(collectionPath) || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId
  )}/documents/${encodeURIComponent(collectionPath)}/${encodeURIComponent(
    docId
  )}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(UPSTREAM_FETCH_TIMEOUT_MS),
    });
    if (resp.status === 404 || !resp.ok) return null;
    const json = await resp.json();
    return parseFirestoreDoc(json);
  } catch {
    return null;
  }
}

async function isVerifiedAdmin(authUser: VerifiedUser): Promise<boolean> {
  if (authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL) return true;
  const userDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
  return Boolean(userDoc && userDoc.role === "admin");
}

function getClientIpKey(req: Request): string {
  // Use Express-resolved req.ip (respects `trust proxy = 1`) instead of raw spoofable header
  const raw = String(req.ip || req.socket.remoteAddress || "unknown");
  return raw.split(",")[0].trim().slice(0, 64) || "unknown";
}

function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${bucketName}:${getClientIpKey(req)}`;
    const now = Date.now();
    const recent = (rateLimitBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        code: "RATE_LIMITED",
        error: "Too many requests. Please wait a moment and try again.",
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }
    recent.push(now);
    rateLimitBuckets.set(key, recent);
    // Bounded eviction to prevent unbounded memory growth
    if (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      for (const [k, list] of rateLimitBuckets.entries()) {
        if (list.every((ts) => now - ts >= windowMs)) {
          rateLimitBuckets.delete(k);
        }
      }
      while (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        const oldestKey = rateLimitBuckets.keys().next().value;
        if (!oldestKey) break;
        rateLimitBuckets.delete(oldestKey);
      }
    }
    next();
  };
}

function csrfOriginGuard(req: Request, res: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    next();
    return;
  }
  const originHeader = String(req.headers.origin || "").trim();
  const refererHeader = String(req.headers.referer || "").trim();
  const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  const candidate = originHeader || refererHeader;
  if (candidate && hostHeader) {
    try {
      const parsed = new URL(candidate);
      const reqHost = parsed.host.toLowerCase();
      const allowedLocal =
        (reqHost.startsWith("localhost:") || reqHost.startsWith("127.0.0.1:")) &&
        (hostHeader.startsWith("localhost:") || hostHeader.startsWith("127.0.0.1:"));
      if (reqHost !== hostHeader && !allowedLocal) {
        res.status(403).json({
          code: "CSRF_ORIGIN_REJECTED",
          error: "Cross-origin state-changing request rejected.",
        });
        return;
      }
    } catch {
      res.status(403).json({
        code: "CSRF_ORIGIN_INVALID",
        error: "Invalid request origin.",
      });
      return;
    }
  }
  next();
}

function normalizeReferralCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function recordFailedAttempt(uid: string): number {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const list = (failedAttemptsByUser.get(uid) || []).filter((t) => now - t < windowMs);
  list.push(now);
  failedAttemptsByUser.set(uid, list);
  if (failedAttemptsByUser.size >= MAX_FAILED_ATTEMPT_USERS) {
    for (const [k, entries] of failedAttemptsByUser.entries()) {
      if (entries.every((t) => now - t >= windowMs)) {
        failedAttemptsByUser.delete(k);
      }
    }
    while (failedAttemptsByUser.size >= MAX_FAILED_ATTEMPT_USERS) {
      const oldestKey = failedAttemptsByUser.keys().next().value;
      if (!oldestKey) break;
      failedAttemptsByUser.delete(oldestKey);
    }
  }
  return list.length;
}

function getRecentFailedAttempts(uid: string): number {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const list = (failedAttemptsByUser.get(uid) || []).filter((t) => now - t < windowMs);
  if (list.length === 0) {
    failedAttemptsByUser.delete(uid);
  } else {
    failedAttemptsByUser.set(uid, list);
  }
  return list.length;
}

function detectImageMagicBytes(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function normalizeUtr(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/^#/, "")
    .toUpperCase();
}

function isValidPlausibleUtr(raw: string, orderIdHint?: string): boolean {
  const clean = normalizeUtr(raw);
  if (!clean) return false;
  if (clean.length < 8 || clean.length > 35) return false;
  if (!/^[A-Z0-9_-]+$/.test(clean)) return false;
  // Must contain at least 6 digits (real UPI UTRs are 12 digits; bank/UPI txn IDs have many digits)
  const digitsOnly = clean.replace(/\D/g, "");
  if (digitsOnly.length < 6) return false;
  // Reject obvious dummy repeated digits like 000000000000 or 111111111111
  if (/^(\d)\1{7,}$/.test(digitsOnly)) return false;
  // Reject 10-digit Indian mobile numbers starting with 6-9 when strictly 10 digits
  if (/^[6-9]\d{9}$/.test(clean)) return false;
  // Reject matching order ID
  if (orderIdHint) {
    const cleanOrder = normalizeUtr(orderIdHint);
    if (cleanOrder && (clean === cleanOrder || clean === cleanOrder.slice(-6))) {
      return false;
    }
  }
  return true;
}

function roundRupees(val: number): number {
  return Math.round(val * 100) / 100;
}

function makeUtrClaimDocId(utr: string): string {
  const norm = normalizeUtr(utr).replace(/[^A-Z0-9_-]/g, "");
  return `utr_${norm.slice(0, 80)}`;
}

function makeHashClaimDocId(sha256Hex: string): string {
  return `hash_${sha256Hex.slice(0, 40)}`;
}

interface CartItemInput {
  itemType?: "product" | "combo";
  productId?: string;
  comboId?: string;
  quantity: number;
}

interface ServerComboSnapshot {
  comboId: string;
  title: string;
  discountPercentage: number;
  quantity: number;
  originalUnitPrice: number;
  discountUnitAmount: number;
  finalUnitPrice: number;
  originalTotal: number;
  discountTotal: number;
  finalTotal: number;
  coverImageUrl: string;
  items: Array<{
    productId: string;
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    imageUrl: string;
  }>;
}

function isSafeComboImageUrl(url: string): boolean {
  const clean = String(url || "").trim();
  if (!clean) return true;
  if (clean.length > 150000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean)) return true;
  if (/^\/src\/assets\/[a-zA-Z0-9_./-]+$/.test(clean) && !clean.includes("..")) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parseComboDateBoundary(dateStr: string, endOfDay: boolean): number | null {
  const clean = String(dateStr || "").trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const iso = endOfDay ? `${clean}T23:59:59.999Z` : `${clean}T00:00:00.000Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? ms : null;
}

function calculatePaiseComboPricing(
  items: Array<{ unitPrice: number; quantity: number }>,
  discountPercentage: number
) {
  let originalPaise = 0;
  for (const it of items) {
    originalPaise += Math.round(Number(it.unitPrice || 0) * 100) * Number(it.quantity || 1);
  }
  const discountPaise = Math.round((originalPaise * discountPercentage) / 100);
  const finalPaise = Math.max(0, originalPaise - discountPaise);
  return {
    originalPaise,
    discountPaise,
    finalPaise,
    originalPrice: originalPaise / 100,
    discountAmount: discountPaise / 100,
    finalPrice: finalPaise / 100,
    savings: discountPaise / 100,
  };
}

function getServerShopScheduleInfo(now: Date = new Date()): {
  isWithinDailyHours: boolean;
  lastBoundaryMs: number;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const year = get("year");
    const month = get("month");
    const day = get("day");
    const minutesOfDay = Number(get("hour")) * 60 + Number(get("minute"));
    const todayOpenMs = Date.parse(`${year}-${month}-${day}T07:00:00+05:30`);
    const todayCloseMs = Date.parse(`${year}-${month}-${day}T21:30:00+05:30`);
    const yesterdayCloseMs = todayCloseMs - 24 * 60 * 60 * 1000;

    if (minutesOfDay >= 420 && minutesOfDay < 1290) {
      return { isWithinDailyHours: true, lastBoundaryMs: todayOpenMs };
    }
    if (minutesOfDay >= 1290) {
      return { isWithinDailyHours: false, lastBoundaryMs: todayCloseMs };
    }
    return { isWithinDailyHours: false, lastBoundaryMs: yesterdayCloseMs };
  } catch {
    return { isWithinDailyHours: true, lastBoundaryMs: 0 };
  }
}

function isShopEffectivelyOpen(shopDoc: Record<string, any> | null, now: Date = new Date()): boolean {
  if (!shopDoc) return true;
  const schedule = getServerShopScheduleInfo(now);
  const rawUpdated = String(shopDoc.statusUpdatedAt || "").trim();
  const statusUpdatedMs = rawUpdated ? Date.parse(rawUpdated) : NaN;

  if (Number.isFinite(statusUpdatedMs) && statusUpdatedMs >= schedule.lastBoundaryMs) {
    return shopDoc.isOpen !== false;
  }
  if (!Number.isFinite(statusUpdatedMs) && shopDoc.isOpen === false) {
    return false;
  }
  return schedule.isWithinDailyHours;
}

async function computeAuthoritativeShopTotal(
  shopId: string,
  cartItems: CartItemInput[],
  idToken: string,
  customerUid?: string
): Promise<{
  ok: boolean;
  total: number;
  comboOriginalTotal: number;
  comboDiscountTotal: number;
  comboSnapshots: ServerComboSnapshot[];
  membershipDiscountAmount?: number;
  membershipOriginalTotal?: number;
  membershipCardId?: string;
  membershipNumber?: string;
  error?: string;
}> {
  if (!Array.isArray(cartItems) || cartItems.length === 0 || cartItems.length > 100) {
    return {
      ok: false,
      total: 0,
      comboOriginalTotal: 0,
      comboDiscountTotal: 0,
      comboSnapshots: [],
      error: "Invalid cart items for server amount verification.",
    };
  }

  // Authoritative real-time Shop Open/Closed enforcement (1-click override + daily 7:00 AM – 9:30 PM hours)
  const shopDoc = await fetchFirestoreDocument("shops", shopId, idToken);
  if (shopDoc && !isShopEffectivelyOpen(shopDoc)) {
    const closedShopName = String(shopDoc.name || "This shop").trim();
    return {
      ok: false,
      total: 0,
      comboOriginalTotal: 0,
      comboDiscountTotal: 0,
      comboSnapshots: [],
      error: `${closedShopName} is currently CLOSED (Daily hours: 7:00 AM – 9:30 PM) and not accepting new orders right now.`,
    };
  }

  let runningPaise = 0;
  let comboOriginalPaise = 0;
  let comboDiscountPaise = 0;
  const comboSnapshots: ServerComboSnapshot[] = [];
  const productCache = new Map<string, Record<string, any>>();
  const requiredStock = new Map<string, { needed: number; available: number; name: string }>();

  const loadShopProduct = async (productId: string) => {
    if (productCache.has(productId)) return productCache.get(productId)!;
    const prod = await fetchFirestoreDocument("products", productId, idToken);
    if (!prod) return null;
    productCache.set(productId, prod);
    return prod;
  };

  const trackStock = (productId: string, prod: Record<string, any>, qtyNeeded: number) => {
    const avail = Number(prod.inventoryCount ?? 0);
    const prev = requiredStock.get(productId);
    requiredStock.set(productId, {
      needed: (prev?.needed || 0) + qtyNeeded,
      available: Number.isFinite(avail) ? avail : 0,
      name: String(prod.name || "Product"),
    });
  };

  const nowMs = Date.now();

  for (const item of cartItems) {
    const qty = Math.floor(Number(item?.quantity || 0));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 500) {
      return {
        ok: false,
        total: 0,
        comboOriginalTotal: 0,
        comboDiscountTotal: 0,
        comboSnapshots: [],
        error: "Invalid item quantity in cart.",
      };
    }

    const isCombo = item?.itemType === "combo" || Boolean(item?.comboId);
    if (isCombo) {
      const comboId = String(item?.comboId || "").trim();
      if (!comboId || !/^[a-zA-Z0-9_-]{1,128}$/.test(comboId)) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Invalid combo reference in cart.",
        };
      }

      const combo = await fetchFirestoreDocument("combos", comboId, idToken);
      if (!combo) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "One of the combo offers in your cart is no longer available.",
        };
      }

      if (String(combo.shopId || "") !== shopId) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Combo offer does not belong to the selected shop.",
        };
      }

      if (String(combo.status || "") !== "active") {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: `Combo "${combo.title || "Offer"}" is currently paused and cannot be purchased.`,
        };
      }

      const startMs = parseComboDateBoundary(String(combo.startDate || ""), false);
      const endMs = parseComboDateBoundary(String(combo.endDate || ""), true);
      if (startMs !== null && nowMs < startMs) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: `Combo "${combo.title || "Offer"}" has not started yet.`,
        };
      }
      if (endMs !== null && nowMs > endMs) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: `Combo "${combo.title || "Offer"}" has expired and cannot be purchased.`,
        };
      }

      const stockLimit = combo.stockLimit == null ? null : Number(combo.stockLimit);
      const soldCount = Math.max(0, Number(combo.soldCount || 0));
      if (stockLimit !== null && Number.isFinite(stockLimit) && soldCount + qty > stockLimit) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: `Combo "${combo.title || "Offer"}" does not have enough offer stock remaining.`,
        };
      }

      const discountPct = Number(combo.discountPercentage || 0);
      if (!Number.isFinite(discountPct) || discountPct <= 0 || discountPct > 90) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Combo discount configuration is invalid.",
        };
      }

      const rawItems = Array.isArray(combo.items) ? combo.items : [];
      if (rawItems.length < 2 || rawItems.length > 20) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Combo items configuration is invalid.",
        };
      }

      const resolvedItems: ServerComboSnapshot["items"] = [];
      for (const ci of rawItems) {
        const pid = String(ci?.productId || "").trim();
        const perComboQty = Math.floor(Number(ci?.quantity || 0));
        if (!pid || !Number.isFinite(perComboQty) || perComboQty <= 0) {
          return {
            ok: false,
            total: 0,
            comboOriginalTotal: 0,
            comboDiscountTotal: 0,
            comboSnapshots: [],
            error: `Combo "${combo.title || "Offer"}" contains an invalid product item.`,
          };
        }
        const prod = await loadShopProduct(pid);
        if (!prod || String(prod.shopId || "") !== shopId) {
          return {
            ok: false,
            total: 0,
            comboOriginalTotal: 0,
            comboDiscountTotal: 0,
            comboSnapshots: [],
            error: `A product inside combo "${combo.title || "Offer"}" is no longer available.`,
          };
        }
        const livePrice = Number(prod.price);
        if (!Number.isFinite(livePrice) || livePrice < 0) {
          return {
            ok: false,
            total: 0,
            comboOriginalTotal: 0,
            comboDiscountTotal: 0,
            comboSnapshots: [],
            error: "A product inside the combo has invalid pricing.",
          };
        }

        trackStock(pid, prod, perComboQty * qty);
        resolvedItems.push({
          productId: pid,
          name: String(prod.name || ci?.name || "Product").slice(0, 140),
          quantity: perComboQty,
          unit: String(prod.unit || ci?.unit || "pack").slice(0, 40),
          unitPrice: roundRupees(livePrice),
          imageUrl: String(prod.imageUrl || ci?.imageUrl || ""),
        });
      }

      const pricing = calculatePaiseComboPricing(resolvedItems, discountPct);
      const lineOrigPaise = pricing.originalPaise * qty;
      const lineDiscPaise = pricing.discountPaise * qty;
      const lineFinalPaise = pricing.finalPaise * qty;

      comboOriginalPaise += lineOrigPaise;
      comboDiscountPaise += lineDiscPaise;
      runningPaise += lineFinalPaise;

      comboSnapshots.push({
        comboId,
        title: String(combo.title || "Combo Offer").slice(0, 140),
        discountPercentage: discountPct,
        quantity: qty,
        originalUnitPrice: pricing.originalPrice,
        discountUnitAmount: pricing.discountAmount,
        finalUnitPrice: pricing.finalPrice,
        originalTotal: lineOrigPaise / 100,
        discountTotal: lineDiscPaise / 100,
        finalTotal: lineFinalPaise / 100,
        coverImageUrl: String(combo.coverImageUrl || resolvedItems[0]?.imageUrl || ""),
        items: resolvedItems,
      });
    } else {
      const productId = String(item?.productId || "").trim();
      if (!productId || !/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Invalid product reference in cart.",
        };
      }
      const prod = await loadShopProduct(productId);
      if (!prod) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: `Product ${productId} could not be verified.`,
        };
      }
      if (String(prod.shopId || "") !== shopId) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Selected product does not belong to the selected shop.",
        };
      }
      const price = Number(prod.price);
      if (!Number.isFinite(price) || price < 0) {
        return {
          ok: false,
          total: 0,
          comboOriginalTotal: 0,
          comboDiscountTotal: 0,
          comboSnapshots: [],
          error: "Product pricing is invalid.",
        };
      }
      trackStock(productId, prod, qty);
      runningPaise += Math.round(price * 100) * qty;
    }
  }

  // Enforce combined live inventory check across standalone items + combo products
  for (const [, st] of requiredStock.entries()) {
    if (st.needed > st.available) {
      return {
        ok: false,
        total: 0,
        comboOriginalTotal: 0,
        comboDiscountTotal: 0,
        comboSnapshots: [],
        error:
          st.available <= 0
            ? `"${st.name}" is currently out of stock.`
            : `Only ${st.available} unit(s) of "${st.name}" available, but your basket requires ${st.needed}.`,
      };
    }
  }

  const subtotalBeforeMembership = runningPaise / 100;
  let finalTotal = subtotalBeforeMembership;
  let membershipDiscountAmount = 0;
  let membershipCardId = "";
  let membershipNumber = "";

  if (customerUid && subtotalBeforeMembership > 0) {
    const cardId = `${shopId}_${customerUid}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
    const cardDoc = await fetchFirestoreDocument("membershipCards", cardId, idToken);
    const memDisc = calculateAuthoritativeMembershipDiscount(
      subtotalBeforeMembership,
      cardDoc,
      shopId,
      customerUid
    );
    if (memDisc.isMember) {
      membershipDiscountAmount = memDisc.discountAmount;
      finalTotal = memDisc.netShopTotal;
      membershipCardId = memDisc.cardId;
      membershipNumber = memDisc.membershipNumber;
    }
  }

  return {
    ok: true,
    total: finalTotal,
    comboOriginalTotal: comboOriginalPaise / 100,
    comboDiscountTotal: comboDiscountPaise / 100,
    comboSnapshots,
    membershipDiscountAmount,
    membershipOriginalTotal: subtotalBeforeMembership,
    membershipCardId,
    membershipNumber,
  };
}

function signVerificationToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SIGNING_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self), payment=()");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    if (IS_PROD || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    const connectSrc = IS_PROD
      ? "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss:"
      : "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com ws: wss:";
    // CSP carefully allows React/Vite, Google Fonts, Firebase Auth/Firestore, and base64 QR/proof data URLs
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      connectSrc,
      "worker-src 'self'",
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    ].join("; ");
    res.setHeader("Content-Security-Policy", csp);
    next();
  });

  app.use(express.json({ limit: "8mb" }));
  app.use("/api", (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    next();
  });
  app.use("/api", csrfOriginGuard);

  // Security CSRF Token Endpoint (signed short-lived token)
  app.get("/api/security/csrf-token", (_req: Request, res: Response) => {
    const nonce = crypto.randomBytes(16).toString("hex");
    const csrfToken = signVerificationToken({
      nonce,
      iat: Date.now(),
      purpose: "csrf",
    });
    res.json({ ok: true, csrfToken });
  });

  // Health route
  app.get("/api/payment/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      ocrConfigured: Boolean(process.env.GEMINI_API_KEY),
      service: "VillageMart Smart Payment, Referral & Wallet API",
    });
  });

  // POST /api/payment/analyze-screenshot
  // Performs real server-side image validation, SHA-256 hashing, shop QR ownership check,
  // authoritative Firestore price calculation, Gemini Vision OCR extraction, amount matching,
  // duplicate UTR & screenshot hash detection, and suspicious activity flagging.
  app.post(
    "/api/payment/analyze-screenshot",
    createRateLimiter("analyze-screenshot", 15, 60_000),
    async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required. Please sign in and try again." });
      return;
    }

    try {
      const {
        imageDataUrl,
        shopId,
        cartItems,
        expectedAmount: clientAmountHint,
        orderId,
        purpose,
        kathaPaymentLinkId,
      } = (req.body || {}) as {
        imageDataUrl?: string;
        shopId?: string;
        cartItems?: CartItemInput[];
        expectedAmount?: number;
        orderId?: string;
        purpose?: "order" | "membership" | "katha";
        kathaPaymentLinkId?: string;
      };

      const cleanShopId = String(shopId || "").trim();
      if (!cleanShopId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanShopId)) {
        res.status(400).json({ error: "Valid selected shop is required." });
        return;
      }

      // 0. Reject blocked accounts on payment OCR endpoints
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({
          code: "ACCOUNT_BLOCKED",
          error: "Your account is currently suspended from submitting payment proofs.",
        });
        return;
      }

      // 1. Validate Shop & Shop-Specific QR Ownership on Server
      const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
      if (!shopDoc) {
        res.status(404).json({ error: "Selected shop could not be verified." });
        return;
      }

      let membershipSettingDoc: Record<string, any> | null = null;
      if (purpose === "membership") {
        membershipSettingDoc = await fetchFirestoreDocument(
          "shopMembershipSettings",
          cleanShopId,
          authUser.idToken
        );
      }

      const hasShopQr = Boolean(
        (purpose === "membership" &&
          membershipSettingDoc &&
          ((typeof membershipSettingDoc.upiQrUrl === "string" &&
            membershipSettingDoc.upiQrUrl.trim().length > 0) ||
            (typeof membershipSettingDoc.upiId === "string" &&
              membershipSettingDoc.upiId.trim().length > 0))) ||
          (typeof shopDoc.upiQrUrl === "string" && shopDoc.upiQrUrl.trim().length > 0) ||
          (typeof shopDoc.upiId === "string" && shopDoc.upiId.trim().length > 0)
      );
      if (!hasShopQr) {
        res.status(400).json({
          code: "SHOP_QR_UNAVAILABLE",
          error:
            "QR payment is currently unavailable for this shop. Please choose another payment method.",
        });
        return;
      }

      // 2. Authoritative Amount Calculation on Server (NEVER trust browser amount)
      let authoritativeTotal = 0;
      if (purpose === "membership") {
        if (!membershipSettingDoc || !membershipSettingDoc.enabled) {
          res.status(400).json({ error: "This shop is not accepting membership applications right now." });
          return;
        }
        authoritativeTotal = roundRupees(Number(membershipSettingDoc.price || 0));
        if (!Number.isFinite(authoritativeTotal) || authoritativeTotal < 1) {
          res.status(400).json({ error: "Invalid shop membership pricing." });
          return;
        }
      } else if (purpose === "katha") {
        const cleanLinkId = String(kathaPaymentLinkId || "").trim();
        if (cleanLinkId && /^[a-zA-Z0-9_-]{1,128}$/.test(cleanLinkId)) {
          const linkDoc = await fetchFirestoreDocument(
            "kathaPaymentLinks",
            cleanLinkId,
            authUser.idToken
          );
          if (!linkDoc || String(linkDoc.shopId || "") !== cleanShopId) {
            res.status(403).json({ error: "Katha payment link could not be verified for this shop." });
            return;
          }
          authoritativeTotal = roundRupees(Number(linkDoc.expectedAmount || 0));
        } else if (cleanShopId === authUser.uid || (await isVerifiedAdmin(authUser))) {
          authoritativeTotal = roundRupees(Number(clientAmountHint || 0));
        } else {
          res.status(403).json({ error: "Not authorized to analyze Katha payment screenshot." });
          return;
        }
        if (!Number.isFinite(authoritativeTotal) || authoritativeTotal < 0.5) {
          res.status(400).json({ error: "Invalid Katha payment amount." });
          return;
        }
      } else if (Array.isArray(cartItems) && cartItems.length > 0) {
        const calc = await computeAuthoritativeShopTotal(
          cleanShopId,
          cartItems,
          authUser.idToken,
          authUser.uid
        );
        if (!calc.ok) {
          res.status(400).json({ error: calc.error || "Unable to verify order total." });
          return;
        }
        authoritativeTotal = calc.total;
      } else if (orderId) {
        const existingOrder = await fetchFirestoreDocument("orders", orderId, authUser.idToken);
        if (!existingOrder || existingOrder.customerId !== authUser.uid) {
          res.status(403).json({ error: "Order could not be verified for your account." });
          return;
        }
        if (String(existingOrder.shopId || "") !== cleanShopId) {
          res.status(400).json({
            code: "SHOP_QR_MISMATCH",
            error: "Selected shop QR does not match this order.",
          });
          return;
        }
        const walletUsed = Math.max(0, Number(existingOrder.walletAmountUsed || 0));
        const hasRemaining =
          walletUsed > 0 &&
          typeof existingOrder.remainingPayable === "number" &&
          Number.isFinite(existingOrder.remainingPayable) &&
          existingOrder.remainingPayable >= 0;
        authoritativeTotal = roundRupees(
          hasRemaining
            ? Number(existingOrder.remainingPayable)
            : Number(existingOrder.totalAmount || 0)
        );
      } else {
        res.status(400).json({ error: "Cart items or order reference is required." });
        return;
      }

      if (
        typeof clientAmountHint === "number" &&
        Number.isFinite(clientAmountHint) &&
        Math.abs(clientAmountHint - authoritativeTotal) > 0.01
      ) {
        recordFailedAttempt(authUser.uid);
        res.status(400).json({
          code: "ORDER_AMOUNT_TAMPERED",
          error: "Order total changed on server. Please refresh checkout and verify the amount.",
          serverAmount: authoritativeTotal,
        });
        return;
      }

      // 3. Validate Uploaded Screenshot Data URL, MIME & Real Magic Bytes
      if (typeof imageDataUrl !== "string") {
        res.status(400).json({ error: "Please upload the payment screenshot." });
        return;
      }
      const dataUrlMatch = imageDataUrl.match(
        /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/
      );
      if (!dataUrlMatch) {
        recordFailedAttempt(authUser.uid);
        res.status(400).json({
          code: "INVALID_FILE_TYPE",
          error: "Invalid image format. Please upload a JPG, JPEG, PNG, or WEBP screenshot.",
        });
        return;
      }

      const rawBase64 = dataUrlMatch[2].replace(/\s+/g, "");
      const imgBuffer = Buffer.from(rawBase64, "base64");
      if (imgBuffer.length === 0 || imgBuffer.length > MAX_IMAGE_BYTES) {
        recordFailedAttempt(authUser.uid);
        res.status(400).json({
          code: "INVALID_FILE_SIZE",
          error: "Screenshot size must be under 6 MB.",
        });
        return;
      }

      const verifiedMime = detectImageMagicBytes(imgBuffer);
      if (!verifiedMime) {
        recordFailedAttempt(authUser.uid);
        res.status(400).json({
          code: "INVALID_IMAGE_BYTES",
          error: "Uploaded file is not a valid JPG, PNG, or WEBP image.",
        });
        return;
      }

      // 4. Cryptographic SHA-256 Image Hash for Exact Screenshot Duplicate Detection
      const screenshotHash = crypto.createHash("sha256").update(imgBuffer).digest("hex");
      const hashClaimId = makeHashClaimDocId(screenshotHash);
      const existingHashClaim = await fetchFirestoreDocument(
        "paymentClaims",
        hashClaimId,
        authUser.idToken
      );

      // 5. Real Server-Side OCR: Primary Gemini Vision (`gemini-4-hydrogen`) + Automatic Real Tesseract OCR Fallback
      let ocr: ParsedOcrOutput | null = null;
      let ocrEngine: "gemini" | "tesseract" = "gemini";
      let geminiFailureCode = "";
      let geminiFailureDetail = "";

      const ocrPrompt = `You are a strict Indian UPI & bank payment receipt OCR verification engine for VillageMart.
Analyze the uploaded image carefully and return ONLY factual data actually printed in the image.

STRICT RULES:
1. isPaymentScreenshot: true ONLY if this is genuinely a payment app transaction receipt/confirmation screen (Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, WhatsApp Pay, Cred, Mobikwik, bank IMPS/UPI/NEFT receipt). Set false if this is a grocery/product photo, selfie, scenery, meme, blank image, random text, QR code image itself (without a completed transaction), or shopping cart screen.
2. readable: false if the screenshot is too blurry, heavily cropped, blank, or obscured to read key payment details.
3. transactionStatus:
   - "success" ONLY if it clearly indicates payment succeeded / completed / paid / money sent / debited successfully.
   - "failed" if it says Failed, Declined, Unsuccessful, Payment Failed, Rejected, or red error icon.
   - "cancelled" if it says Cancelled or Canceled.
   - "pending" if it says Pending, Processing, or In Progress.
   - "unknown" otherwise.
4. utrNumber: Extract the EXACT printed UTR / UPI Transaction ID / UPI Ref No / Bank Reference Number / RRN visible in the receipt (usually a 12-digit number like 412345678901 or a UPI txn ref like T241214...).
   - NEVER invent, guess, or fabricate a UTR.
   - NEVER extract a 10-digit phone number (like +91 9876543210), date, time, or order number (like #NV9JP2) as UTR.
   - If no clear UTR/reference number is visible, return "".
5. candidateReferences: If more than one plausible transaction/reference ID is printed on the receipt, list each exact string here (excluding phone numbers and order IDs).
6. extractedAmount: Extract the exact paid numeric rupee amount (e.g., 250 or 249.5) printed as the main transaction amount (look carefully at dark-mode headers, top-edge hero figures like ₹999 on Google Pay, and right-aligned "Paid to" / "Debited from" rows like ₹200 on PhonePe). If no clear paid amount is readable, return -1.
7. transactionDate: Extract visible transaction date & time string, or "".
8. paymentApp: Detect app name (Google Pay, PhonePe, Paytm, BHIM UPI, Amazon Pay, Bank App, etc.) or "Unknown".
9. recipientInfo: Extract payee/merchant name or UPI ID shown on receipt, or "".
10. summaryReason: Short factual note explaining what you saw (or why it is invalid/unreadable/failed).`;

      try {
        const ai = getGeminiClient();
        const interaction = await ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: [
            {
              type: "image",
              mime_type: verifiedMime,
              data: rawBase64,
            },
            {
              type: "text",
              text: ocrPrompt,
            },
          ],
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                isPaymentScreenshot: { type: "boolean" },
                readable: { type: "boolean" },
                paymentApp: { type: "string" },
                transactionStatus: { type: "string" },
                utrNumber: { type: "string" },
                candidateReferences: {
                  type: "array",
                  items: { type: "string" },
                },
                extractedAmount: { type: "number" },
                transactionDate: { type: "string" },
                recipientInfo: { type: "string" },
                summaryReason: { type: "string" },
              },
              required: [
                "isPaymentScreenshot",
                "readable",
                "paymentApp",
                "transactionStatus",
                "utrNumber",
                "candidateReferences",
                "extractedAmount",
                "transactionDate",
                "recipientInfo",
                "summaryReason",
              ],
            },
          },
        });

        const rawJsonText = (interaction.output_text ?? "{}").trim();
        ocr = JSON.parse(rawJsonText) as ParsedOcrOutput;
        ocrEngine = "gemini";
      } catch (geminiErr: any) {
        const status = Number(geminiErr?.status || geminiErr?.code || 0);
        const rawErrMsg = String(geminiErr?.message || "");
        if (
          status === 403 ||
          rawErrMsg.includes("PERMISSION_DENIED") ||
          rawErrMsg.toLowerCase().includes("leaked")
        ) {
          geminiFailureCode = "GEMINI_API_KEY_REVOKED";
          geminiFailureDetail =
            "Gemini API key was rejected (403 PERMISSION_DENIED). Replace GEMINI_API_KEY in Settings > Secrets.";
        } else if (status === 400 && rawErrMsg.includes("API_KEY")) {
          geminiFailureCode = "GEMINI_API_KEY_INVALID";
          geminiFailureDetail =
            "Gemini API key is invalid (400). Please verify GEMINI_API_KEY in Settings > Secrets.";
        } else if (status === 429 || rawErrMsg.includes("RESOURCE_EXHAUSTED")) {
          geminiFailureCode = "GEMINI_QUOTA_EXCEEDED";
          geminiFailureDetail = "Gemini API quota exceeded (429).";
        } else if (rawErrMsg.includes("GEMINI_API_KEY")) {
          geminiFailureCode = "GEMINI_API_KEY_MISSING";
          geminiFailureDetail = "GEMINI_API_KEY is not configured on the server.";
        } else {
          geminiFailureCode = "GEMINI_UNAVAILABLE";
          geminiFailureDetail = "Primary vision OCR temporarily unavailable.";
        }
        console.warn(`[VillageMart OCR] Primary Gemini OCR failed (${geminiFailureCode}); falling back to server Tesseract OCR.`);

        // Fallback to real server-side Tesseract OCR (now with dark-mode PNG+JPEG inversion & hero crop)
        try {
          ocr = await runTesseractReceiptOcr(
            imgBuffer,
            verifiedMime,
            orderId,
            authoritativeTotal
          );
          ocrEngine = "tesseract";
        } catch (tessErr: any) {
          console.error("[VillageMart OCR] Fallback Tesseract OCR failed:", tessErr?.message || tessErr);
          const httpStatus =
            geminiFailureCode === "GEMINI_QUOTA_EXCEEDED"
              ? 429
              : geminiFailureCode.startsWith("GEMINI_API_KEY")
              ? 503
              : 502;
          res.status(httpStatus).json({
            code: geminiFailureCode || "OCR_UNAVAILABLE",
            error: geminiFailureDetail || "OCR verification service is currently unavailable. Please retry.",
          });
          return;
        }
      }

      if (!ocr) {
        recordFailedAttempt(authUser.uid);
        res.status(502).json({
          code: "OCR_PARSE_ERROR",
          error: "Unable to read payment details. Please upload a clearer screenshot.",
        });
        return;
      }

      // 6. Post-OCR Validation & Sanitization
      const normalizedStatus = String(ocr.transactionStatus || "unknown").toLowerCase();
      const validStatuses = new Set(["success", "failed", "cancelled", "pending", "unknown"]);
      const txStatus = validStatuses.has(normalizedStatus) ? normalizedStatus : "unknown";

      const rawCandidates = Array.isArray(ocr.candidateReferences)
        ? ocr.candidateReferences
        : [];
      const sanitizedCandidates = Array.from(
        new Set(
          [ocr.utrNumber, ...rawCandidates]
            .map((c) => normalizeUtr(String(c || "")))
            .filter((c) => isValidPlausibleUtr(c, orderId))
        )
      );

      const extractedUtr = sanitizedCandidates[0] || "";
      const extractedAmount =
        typeof ocr.extractedAmount === "number" &&
        Number.isFinite(ocr.extractedAmount) &&
        ocr.extractedAmount > 0
          ? roundRupees(ocr.extractedAmount)
          : null;

      // 7. Check Duplicate UTR in Firestore `paymentClaims`
      let duplicateUtr = false;
      if (extractedUtr) {
        const utrClaimId = makeUtrClaimDocId(extractedUtr);
        const existingUtrClaim = await fetchFirestoreDocument(
          "paymentClaims",
          utrClaimId,
          authUser.idToken
        );
        if (existingUtrClaim) {
          duplicateUtr = true;
        }
      }

      const duplicateScreenshot = Boolean(existingHashClaim);

      // 8. Automatic Server-Side Amount Matching (paise precision)
      let amountMatchStatus: "matched" | "mismatch" | "unreadable" = "unreadable";
      if (extractedAmount !== null) {
        if (Math.abs(extractedAmount - authoritativeTotal) <= 0.01) {
          amountMatchStatus = "matched";
        } else {
          amountMatchStatus = "mismatch";
        }
      }

      // 9. Classify Verdict & Suspicious Conditions
      const suspiciousReasons: string[] = [];
      let verdict:
        | "valid"
        | "wrong_screenshot"
        | "failed_transaction"
        | "unreadable"
        | "amount_mismatch"
        | "duplicate"
        | "manual_review" = "valid";
      let userMessage = "UTR extracted successfully.";

      if (!ocr.isPaymentScreenshot) {
        verdict = "wrong_screenshot";
        userMessage =
          "Uploaded screenshot is wrong. Please check and upload the correct payment screenshot.";
        suspiciousReasons.push("Invalid or unrelated screenshot uploaded as payment proof");
      } else if (txStatus === "failed" || txStatus === "cancelled") {
        verdict = "failed_transaction";
        userMessage =
          "Uploaded screenshot shows a failed or cancelled transaction. Please check and upload a successful payment screenshot.";
        suspiciousReasons.push(`Transaction status detected as ${txStatus.toUpperCase()}`);
      } else if (!ocr.readable) {
        verdict = "unreadable";
        userMessage = "Unable to read payment details. Please upload a clearer screenshot.";
        suspiciousReasons.push("Unreadable or blurry payment screenshot");
      } else if (duplicateScreenshot || duplicateUtr) {
        verdict = "duplicate";
        userMessage =
          "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.";
        if (duplicateUtr) suspiciousReasons.push(`Duplicate UTR detected (${extractedUtr})`);
        if (duplicateScreenshot)
          suspiciousReasons.push("Reused payment screenshot hash detected");
      } else if (amountMatchStatus === "mismatch") {
        verdict = "amount_mismatch";
        userMessage =
          "Payment amount does not match your order total. Please check your payment screenshot.";
        suspiciousReasons.push(
          `Amount mismatch: expected ₹${authoritativeTotal}, screenshot showed ₹${extractedAmount}`
        );
      } else if (txStatus === "pending") {
        verdict = "manual_review";
        userMessage =
          "Screenshot shows a pending payment. Shopkeeper manual verification will be required.";
        suspiciousReasons.push("Screenshot shows pending/processing transaction status");
      } else if (!extractedUtr || amountMatchStatus === "unreadable") {
        verdict = "manual_review";
        userMessage = !extractedUtr
          ? "Could not automatically detect the UTR number. You may retry OCR or enter your UTR manually for shopkeeper verification."
          : "UTR extracted, but the paid amount could not be automatically read. Shopkeeper will verify the screenshot amount.";
        // Only flag as a fraud alert if UTR itself is missing; a valid successful receipt with a unique
        // UTR whose ₹ symbol could not be read by fallback OCR stays in normal manual review without
        // filing a false-positive fraud alert.
        if (!extractedUtr) {
          suspiciousReasons.push("UTR extraction missing — manual entry required");
        }
      }

      const isHardFailure =
        verdict === "wrong_screenshot" ||
        verdict === "failed_transaction" ||
        verdict === "unreadable" ||
        verdict === "duplicate" ||
        verdict === "amount_mismatch";

      if (isHardFailure) {
        const recentFails = recordFailedAttempt(authUser.uid);
        if (recentFails >= 3) {
          suspiciousReasons.push(
            `Repeated failed payment proof attempts (${recentFails} in 15 minutes)`
          );
        }
      }

      const recentFailedAttempts = getRecentFailedAttempts(authUser.uid);
      if (!isHardFailure && recentFailedAttempts >= 3 && verdict === "manual_review") {
        suspiciousReasons.push(
          `Repeated failed payment proof attempts (${recentFailedAttempts} in 15 minutes)`
        );
      }
      const isSuspicious = suspiciousReasons.length > 0;

      res.json({
        ok: true,
        verdict,
        userMessage,
        isPaymentScreenshot: Boolean(ocr.isPaymentScreenshot),
        readable: Boolean(ocr.readable),
        paymentApp: String(ocr.paymentApp || "UPI App").slice(0, 60),
        transactionStatus: txStatus,
        utrNumber: extractedUtr,
        candidateReferences: sanitizedCandidates,
        needsCandidateSelection: sanitizedCandidates.length > 1,
        extractedAmount,
        expectedAmount: authoritativeTotal,
        amountMatchStatus,
        transactionDate: String(ocr.transactionDate || "").slice(0, 80),
        recipientInfo: String(ocr.recipientInfo || "").slice(0, 120),
        summaryReason: String(ocr.summaryReason || "").slice(0, 240),
        screenshotHash,
        duplicateUtr,
        duplicateScreenshot,
        isSuspicious,
        suspiciousReasons,
        recentFailedAttempts,
        shopQrVerified: true,
        shopName: String(shopDoc.name || "Village Shop"),
        ocrEngine,
        ocrFallbackReason: geminiFailureCode || undefined,
      });
    } catch (err: any) {
      const msg = String(err?.message || "");
      console.error("[VillageMart OCR] Unexpected analyze-screenshot error:", msg);
      if (msg.includes("GEMINI_API_KEY")) {
        res.status(503).json({
          code: "OCR_UNCONFIGURED",
          error: "OCR verification service is currently unavailable. Please retry or use another payment method.",
        });
        return;
      }
      res.status(500).json({
        code: "OCR_ERROR",
        error: "Unable to analyze payment screenshot right now. Please retry.",
      });
    }
  });

  // POST /api/payment/validate-submission
  // Strict server-side re-validation right before order confirmation (Case E)
  app.post(
    "/api/payment/validate-submission",
    createRateLimiter("validate-submission", 20, 60_000),
    async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const {
        shopId,
        cartItems,
        orderId,
        utrNumber,
        screenshotHash,
        extractedAmount,
        transactionStatus,
        amountMatchStatus,
        isPaymentScreenshot,
        idempotencyKey,
      } = (req.body || {}) as {
        shopId?: string;
        cartItems?: CartItemInput[];
        orderId?: string;
        utrNumber?: string;
        screenshotHash?: string;
        extractedAmount?: number | null;
        transactionStatus?: string;
        amountMatchStatus?: string;
        isPaymentScreenshot?: boolean;
        idempotencyKey?: string;
      };

      // Idempotency protection against repeated double-clicks
      const rawIdem = String(idempotencyKey || "").trim();
      const cleanIdem = isValidIdempotencyKey(rawIdem) ? rawIdem : "";
      if (cleanIdem) {
        const cacheKey = `${authUser.uid}:${cleanIdem}`;
        const cached = idempotencyCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < IDEMPOTENCY_TTL_MS) {
          res.json(cached.response);
          return;
        }
      }

      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({
          code: "ACCOUNT_BLOCKED",
          error: "Your account is currently suspended from submitting payment proofs.",
        });
        return;
      }

      const cleanShopId = String(shopId || "").trim();
      if (!cleanShopId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanShopId)) {
        res.status(400).json({ error: "Valid shop identifier is required." });
        return;
      }
      const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
      if (!shopDoc) {
        res.status(404).json({ error: "Selected shop could not be verified." });
        return;
      }
      const hasShopQr = Boolean(
        (typeof shopDoc.upiQrUrl === "string" && shopDoc.upiQrUrl.trim().length > 0) ||
          (typeof shopDoc.upiId === "string" && shopDoc.upiId.trim().length > 0)
      );
      if (!hasShopQr) {
        res.status(400).json({
          code: "SHOP_QR_UNAVAILABLE",
          error:
            "QR payment is currently unavailable for this shop. Please choose another payment method.",
        });
        return;
      }

      // Authoritative total calculation
      let authoritativeTotal = 0;
      if (Array.isArray(cartItems) && cartItems.length > 0) {
        const calc = await computeAuthoritativeShopTotal(
          cleanShopId,
          cartItems,
          authUser.idToken,
          authUser.uid
        );
        if (!calc.ok) {
          res.status(400).json({ error: calc.error || "Unable to verify cart total." });
          return;
        }
        authoritativeTotal = calc.total;
      } else if (orderId) {
        const existingOrder = await fetchFirestoreDocument("orders", orderId, authUser.idToken);
        if (!existingOrder || existingOrder.customerId !== authUser.uid) {
          res.status(403).json({ error: "Order ownership verification failed." });
          return;
        }
        if (String(existingOrder.shopId || "") !== cleanShopId) {
          res.status(400).json({
            code: "SHOP_QR_MISMATCH",
            error: "Selected shop QR does not match this order.",
          });
          return;
        }
        const walletUsed = Math.max(0, Number(existingOrder.walletAmountUsed || 0));
        const hasRemaining =
          walletUsed > 0 &&
          typeof existingOrder.remainingPayable === "number" &&
          Number.isFinite(existingOrder.remainingPayable) &&
          existingOrder.remainingPayable >= 0;
        authoritativeTotal = roundRupees(
          hasRemaining
            ? Number(existingOrder.remainingPayable)
            : Number(existingOrder.totalAmount || 0)
        );
      } else {
        res.status(400).json({ error: "Cart items or order ID required." });
        return;
      }

      if (!screenshotHash || !/^[a-f0-9]{64}$/.test(screenshotHash)) {
        res.status(400).json({ error: "Please upload the payment screenshot." });
        return;
      }

      if (isPaymentScreenshot === false) {
        res.status(400).json({
          code: "WRONG_SCREENSHOT",
          error: "Uploaded screenshot is wrong. Please check.",
        });
        return;
      }

      if (transactionStatus === "failed" || transactionStatus === "cancelled") {
        res.status(400).json({
          code: "FAILED_TRANSACTION",
          error: "Failed or cancelled transaction screenshots cannot be submitted as payment proof.",
        });
        return;
      }

      const normUtr = normalizeUtr(utrNumber || "");
      if (!isValidPlausibleUtr(normUtr, orderId)) {
        res.status(400).json({
          code: "INVALID_UTR",
          error:
            "Please provide a valid UTR / UPI transaction reference number (8–35 alphanumeric characters, not a phone number or order ID).",
        });
        return;
      }

      // Server-side currency amount check
      if (
        typeof extractedAmount === "number" &&
        Number.isFinite(extractedAmount) &&
        extractedAmount > 0 &&
        Math.abs(extractedAmount - authoritativeTotal) > 0.01
      ) {
        res.status(400).json({
          code: "AMOUNT_MISMATCH",
          error:
            "Payment amount does not match your order total. Please check your payment screenshot.",
          expectedAmount: authoritativeTotal,
          extractedAmount,
        });
        return;
      }

      // Re-check duplicates in Firestore `paymentClaims`
      const utrClaimId = makeUtrClaimDocId(normUtr);
      const hashClaimId = makeHashClaimDocId(screenshotHash);

      const [existingUtr, existingHash] = await Promise.all([
        fetchFirestoreDocument("paymentClaims", utrClaimId, authUser.idToken),
        fetchFirestoreDocument("paymentClaims", hashClaimId, authUser.idToken),
      ]);

      if (existingUtr || existingHash) {
        res.status(409).json({
          code: "DUPLICATE_PAYMENT",
          error:
            "This payment screenshot or UTR has already been used. Please upload a valid new payment screenshot.",
          duplicateUtr: Boolean(existingUtr),
          duplicateScreenshot: Boolean(existingHash),
        });
        return;
      }

      const verificationToken = signVerificationToken({
        uid: authUser.uid,
        shopId: cleanShopId,
        amount: authoritativeTotal,
        utr: normUtr,
        hash: screenshotHash,
        iat: Date.now(),
      });

      const responsePayload = {
        ok: true,
        validated: true,
        serverTotal: authoritativeTotal,
        normalizedUtr: normUtr,
        utrClaimId,
        hashClaimId,
        requiresManualReview:
          amountMatchStatus === "unreadable" || transactionStatus === "pending",
        verificationToken,
      };

      if (cleanIdem) {
        const now = Date.now();
        pruneIdempotencyCache(now);
        idempotencyCache.set(`${authUser.uid}:${cleanIdem}`, {
          timestamp: now,
          response: responsePayload,
        });
      }

      res.json(responsePayload);
    } catch {
      res.status(500).json({ error: "Server validation failed. Please try again." });
    }
  });

  // POST /api/payment/verify-online
  // Server-side verification for Online Payment Gateway channel so frontend redirects/clicks
  // alone never mark an online payment as confirmed.
  app.post(
    "/api/payment/verify-online",
    createRateLimiter("verify-online", 20, 60_000),
    async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({
          code: "ACCOUNT_BLOCKED",
          error: "Your account is currently suspended from initiating online payments.",
        });
        return;
      }

      const { channel, instrumentLabel, shopItemsByShop, orderId } = (req.body || {}) as {
        channel?: string;
        instrumentLabel?: string;
        shopItemsByShop?: Record<string, CartItemInput[]>;
        orderId?: string;
      };

      if (!channel || !["upi", "card", "netbanking"].includes(channel)) {
        res.status(400).json({ error: "Unsupported online payment channel." });
        return;
      }

      let serverTotal = 0;
      if (shopItemsByShop && typeof shopItemsByShop === "object") {
        for (const [shopId, items] of Object.entries(shopItemsByShop)) {
          const calc = await computeAuthoritativeShopTotal(
            shopId,
            items,
            authUser.idToken,
            authUser.uid
          );
          if (!calc.ok) {
            res.status(400).json({ error: calc.error || "Unable to verify cart pricing." });
            return;
          }
          serverTotal = roundRupees(serverTotal + calc.total);
        }
      } else if (orderId) {
        const existingOrder = await fetchFirestoreDocument("orders", orderId, authUser.idToken);
        if (!existingOrder || existingOrder.customerId !== authUser.uid) {
          res.status(403).json({ error: "Order could not be verified." });
          return;
        }
        serverTotal = roundRupees(Number(existingOrder.totalAmount || 0));
      } else {
        res.status(400).json({ error: "Order items are required for online payment verification." });
        return;
      }

      if (serverTotal <= 0) {
        res.status(400).json({ error: "Order amount must be greater than zero." });
        return;
      }

      const prefix = channel === "upi" ? "UPI" : channel === "card" ? "CRD" : "NBK";
      const now = new Date();
      const stamp = `${now.getFullYear().toString().slice(-2)}${String(
        now.getMonth() + 1
      ).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
      const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
      const transactionId = `VM-${prefix}-${stamp}-${rand}`;
      const signature = signVerificationToken({
        uid: authUser.uid,
        transactionId,
        channel,
        amount: serverTotal,
        iat: Date.now(),
      });

      res.json({
        ok: true,
        verified: true,
        transactionId,
        serverTotal,
        channel,
        instrumentLabel: String(instrumentLabel || "Online Payment").slice(0, 120),
        signature,
      });
    } catch {
      res.status(500).json({ error: "Online payment verification failed. Please try again." });
    }
  });

  // =====================================================================
  // REFERRAL & EARN + CUSTOMER SMART WALLET AUTHORITATIVE BACKEND ROUTES
  // =====================================================================

  // POST /api/referrals/validate-code
  // Public rate-limited validation used on Signup & Refer page (exposes zero PII)
  app.post(
    "/api/referrals/validate-code",
    createRateLimiter("validate-referral-code", 20, 60_000),
    async (req: Request, res: Response) => {
      try {
        const { code, shopId, currentUid } = (req.body || {}) as {
          code?: string;
          shopId?: string;
          currentUid?: string;
        };
        const cleanCode = normalizeReferralCode(code || "");
        if (!cleanCode || cleanCode.length < 4 || cleanCode.length > 24) {
          res.status(400).json({
            ok: false,
            valid: false,
            error: "Please enter a valid referral code (4–24 letters and numbers).",
          });
          return;
        }

        const codeDoc = await fetchPublicFirestoreDocument("referralCodes", cleanCode);
        if (!codeDoc || codeDoc.active === false || !codeDoc.ownerUid) {
          res.status(404).json({
            ok: false,
            valid: false,
            error: "Referral code not found or inactive.",
          });
          return;
        }

        if (currentUid && String(currentUid).trim() === String(codeDoc.ownerUid)) {
          res.status(400).json({
            ok: false,
            valid: false,
            code: "SELF_REFERRAL_BLOCKED",
            error: "You cannot use your own referral code.",
          });
          return;
        }

        let shopProgram: Record<string, any> | null = null;
        const cleanShopId = String(shopId || "").trim();
        if (cleanShopId && /^[a-zA-Z0-9_-]{1,128}$/.test(cleanShopId)) {
          shopProgram = await fetchPublicFirestoreDocument("referralPrograms", cleanShopId);
        }

        res.json({
          ok: true,
          valid: true,
          code: cleanCode,
          referrerId: String(codeDoc.ownerUid),
          referrerName: String(codeDoc.ownerName || "VillageMart Member").slice(0, 80),
          shopProgram: shopProgram
            ? {
                shopId: cleanShopId,
                shopName: String(shopProgram.shopName || "Village Shop"),
                enabled: Boolean(shopProgram.enabled),
                referrerReward: roundRupees(Number(shopProgram.referrerReward || 0)),
                newCustomerReward: roundRupees(Number(shopProgram.newCustomerReward || 0)),
                minOrderAmount: roundRupees(Number(shopProgram.minOrderAmount || 0)),
              }
            : null,
        });
      } catch {
        res.status(500).json({ ok: false, error: "Could not validate referral code right now." });
      }
    }
  );

  // POST /api/wallet/prepare-checkout
  // Server-authoritative cart total + live wallet balance split + idempotency protection
  app.post(
    "/api/wallet/prepare-checkout",
    createRateLimiter("wallet-prepare-checkout", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopItemsByShop, useWallet, requestedWalletAmount, idempotencyKey } = (req.body ||
          {}) as {
          shopItemsByShop?: Record<string, CartItemInput[]>;
          useWallet?: boolean;
          requestedWalletAmount?: number;
          idempotencyKey?: string;
        };

        const rawIdem = String(idempotencyKey || "").trim();
        const cleanIdem = isValidIdempotencyKey(rawIdem) ? rawIdem : "";
        if (cleanIdem) {
          const cacheKey = `wallet:${authUser.uid}:${cleanIdem}`;
          const cached = idempotencyCache.get(cacheKey);
          if (cached && Date.now() - cached.timestamp < IDEMPOTENCY_TTL_MS) {
            res.json(cached.response);
            return;
          }
        }

        if (!shopItemsByShop || typeof shopItemsByShop !== "object") {
          res.status(400).json({ error: "Cart items grouped by shop are required." });
          return;
        }

        const shopIds = Object.keys(shopItemsByShop);
        if (shopIds.length === 0 || shopIds.length > 25) {
          res.status(400).json({ error: "Invalid number of shops in checkout." });
          return;
        }

        const shopTotals: Record<string, number> = {};
        const perShopCombos: Record<
          string,
          {
            comboOriginalTotal: number;
            comboDiscountTotal: number;
            comboSnapshots: ServerComboSnapshot[];
            membershipOriginalTotal: number;
            membershipDiscountAmount: number;
            membershipCardId: string;
            membershipNumber: string;
          }
        > = {};
        let grandTotal = 0;
        for (const sId of shopIds) {
          const calc = await computeAuthoritativeShopTotal(
            sId,
            shopItemsByShop[sId],
            authUser.idToken,
            authUser.uid
          );
          if (!calc.ok) {
            res.status(400).json({ error: calc.error || "Unable to verify cart pricing." });
            return;
          }
          shopTotals[sId] = calc.total;
          perShopCombos[sId] = {
            comboOriginalTotal: calc.comboOriginalTotal,
            comboDiscountTotal: calc.comboDiscountTotal,
            comboSnapshots: calc.comboSnapshots,
            membershipOriginalTotal: Number(calc.membershipOriginalTotal ?? calc.total),
            membershipDiscountAmount: Number(calc.membershipDiscountAmount ?? 0),
            membershipCardId: calc.membershipCardId || "",
            membershipNumber: calc.membershipNumber || "",
          };
          grandTotal = roundRupees(grandTotal + calc.total);
        }

        const walletDoc = await fetchFirestoreDocument("wallets", authUser.uid, authUser.idToken);
        const availableBalance = Math.max(0, roundRupees(Number(walletDoc?.balance || 0)));

        let walletAmountUsed = 0;
        if (useWallet && availableBalance > 0 && grandTotal > 0) {
          const desired =
            typeof requestedWalletAmount === "number" && Number.isFinite(requestedWalletAmount)
              ? Math.max(0, roundRupees(requestedWalletAmount))
              : availableBalance;
          walletAmountUsed = roundRupees(Math.min(availableBalance, desired, grandTotal));
        }

        // Allocate wallet amount deterministically across shop orders
        let walletRemainingToAllocate = walletAmountUsed;
        const perShopSplit: Record<
          string,
          {
            totalAmount: number;
            walletAmountUsed: number;
            remainingPayable: number;
            comboOriginalTotal: number;
            comboDiscountTotal: number;
            comboSnapshots: ServerComboSnapshot[];
            membershipOriginalTotal: number;
            membershipDiscountAmount: number;
            membershipCardId: string;
            membershipNumber: string;
          }
        > = {};

        for (const sId of shopIds) {
          const sTotal = shopTotals[sId];
          const sWallet = roundRupees(Math.min(sTotal, walletRemainingToAllocate));
          walletRemainingToAllocate = roundRupees(Math.max(0, walletRemainingToAllocate - sWallet));
          perShopSplit[sId] = {
            totalAmount: sTotal,
            walletAmountUsed: sWallet,
            remainingPayable: roundRupees(Math.max(0, sTotal - sWallet)),
            comboOriginalTotal: perShopCombos[sId]?.comboOriginalTotal || 0,
            comboDiscountTotal: perShopCombos[sId]?.comboDiscountTotal || 0,
            comboSnapshots: perShopCombos[sId]?.comboSnapshots || [],
            membershipOriginalTotal: perShopCombos[sId]?.membershipOriginalTotal || sTotal,
            membershipDiscountAmount: perShopCombos[sId]?.membershipDiscountAmount || 0,
            membershipCardId: perShopCombos[sId]?.membershipCardId || "",
            membershipNumber: perShopCombos[sId]?.membershipNumber || "",
          };
        }

        const remainingPayable = roundRupees(Math.max(0, grandTotal - walletAmountUsed));
        const checkoutSignature = signVerificationToken({
          uid: authUser.uid,
          grandTotal,
          walletAmountUsed,
          remainingPayable,
          iat: Date.now(),
        });

        const payload = {
          ok: true,
          grandTotal,
          availableBalance,
          walletAmountUsed,
          remainingPayable,
          fullyCoveredByWallet: remainingPayable <= 0 && walletAmountUsed > 0,
          perShopSplit,
          checkoutSignature,
        };

        if (cleanIdem) {
          const now = Date.now();
          pruneIdempotencyCache(now);
          idempotencyCache.set(`wallet:${authUser.uid}:${cleanIdem}`, {
            timestamp: now,
            response: payload,
          });
        }

        res.json(payload);
      } catch {
        res.status(500).json({ error: "Could not prepare wallet checkout. Please try again." });
      }
    }
  );

  // POST /api/referrals/process-delivery
  // Verifies strict delivery & payment eligibility before Shopkeeper/Admin triggers atomic wallet reward payout
  app.post(
    "/api/referrals/process-delivery",
    createRateLimiter("referral-process-delivery", 30, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { orderId } = (req.body || {}) as { orderId?: string };
        const cleanOrderId = String(orderId || "").trim();
        if (!cleanOrderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanOrderId)) {
          res.status(400).json({ error: "Valid orderId is required." });
          return;
        }

        const orderDoc = await fetchFirestoreDocument("orders", cleanOrderId, authUser.idToken);
        if (!orderDoc) {
          res.status(404).json({ error: "Order not found." });
          return;
        }

        const admin = await isVerifiedAdmin(authUser);
        if (!admin && String(orderDoc.shopId || "") !== authUser.uid) {
          res.status(403).json({ error: "Not authorized to process delivery rewards for this shop." });
          return;
        }

        // Strict eligibility: order MUST be delivered AND paid/verified (or COD delivered)
        if (String(orderDoc.status || "") !== "delivered") {
          res.json({
            ok: true,
            eligible: false,
            reason: "Order must reach verified delivered status before referral rewards are credited.",
          });
          return;
        }

        const payStatus = String(orderDoc.paymentStatus || "");
        if (!["verified", "paid"].includes(payStatus)) {
          res.json({
            ok: true,
            eligible: false,
            reason: "Order payment must be verified or paid before referral rewards are credited.",
          });
          return;
        }

        const customerId = String(orderDoc.customerId || "");
        const shopId = String(orderDoc.shopId || "");
        const referralDoc = await fetchFirestoreDocument("referrals", customerId, authUser.idToken);
        if (!referralDoc) {
          res.json({ ok: true, eligible: false, reason: "Customer has no referral attribution." });
          return;
        }

        if (referralDoc.status === "rewarded") {
          res.json({ ok: true, eligible: false, reason: "Referral reward already credited." });
          return;
        }

        if (referralDoc.status === "reversed" || referralDoc.status === "flagged") {
          res.json({
            ok: true,
            eligible: false,
            reason: `Referral is marked ${referralDoc.status} and not eligible.`,
          });
          return;
        }

        if (String(referralDoc.referrerId || "") === customerId) {
          res.json({ ok: true, eligible: false, reason: "Self-referrals are not permitted." });
          return;
        }

        // Enforce shop scoping: if referral was tied to a different specific shop, do not credit here
        const refShopId = String(referralDoc.shopId || "any");
        if (refShopId && refShopId !== "any" && refShopId !== shopId) {
          res.json({
            ok: true,
            eligible: false,
            reason: "Referral is scoped to a different shop.",
          });
          return;
        }

        // Resolve reward amounts: prefer snapshotted amounts if > 0; otherwise read shop's active program
        const programDoc = await fetchPublicFirestoreDocument("referralPrograms", shopId);
        let referrerReward = roundRupees(Number(referralDoc.referrerRewardSnapshot || 0));
        let newCustomerReward = roundRupees(Number(referralDoc.newCustomerRewardSnapshot || 0));
        const minOrderAmount = roundRupees(Number(programDoc?.minOrderAmount || 0));

        if (referrerReward <= 0 && newCustomerReward <= 0) {
          if (!programDoc || !programDoc.enabled) {
            res.json({
              ok: true,
              eligible: false,
              reason: "This shop does not currently have an active referral reward program.",
            });
            return;
          }
          referrerReward = roundRupees(Number(programDoc.referrerReward || 0));
          newCustomerReward = roundRupees(Number(programDoc.newCustomerReward || 0));
        }

        const orderTotal = roundRupees(Number(orderDoc.totalAmount || 0));
        if (minOrderAmount > 0 && orderTotal < minOrderAmount) {
          res.json({
            ok: true,
            eligible: false,
            reason: `Order total (₹${orderTotal}) is below this shop's minimum qualifying amount (₹${minOrderAmount}).`,
          });
          return;
        }

        if (referrerReward <= 0 && newCustomerReward <= 0) {
          res.json({ ok: true, eligible: false, reason: "Configured referral reward amounts are ₹0." });
          return;
        }

        const payoutSignature = signVerificationToken({
          orderId: cleanOrderId,
          referralId: customerId,
          referrerId: String(referralDoc.referrerId),
          referredUserId: customerId,
          shopId,
          referrerReward,
          newCustomerReward,
          iat: Date.now(),
        });

        res.json({
          ok: true,
          eligible: true,
          orderId: cleanOrderId,
          referralId: customerId,
          referrerId: String(referralDoc.referrerId),
          referrerName: String(referralDoc.referrerName || "Referrer"),
          referredUserId: customerId,
          referredUserName: String(referralDoc.referredUserName || orderDoc.customerName || "Customer"),
          shopId,
          shopName: String(orderDoc.shopName || programDoc?.shopName || "Village Shop"),
          referrerReward,
          newCustomerReward,
          payoutSignature,
        });
      } catch {
        res.status(500).json({ error: "Could not evaluate referral delivery reward." });
      }
    }
  );

  // POST /api/shopkeeper/referral-config
  // Validates shop ownership and safe reward bounds before saving shop referral settings
  app.post(
    "/api/shopkeeper/referral-config",
    createRateLimiter("shopkeeper-referral-config", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopId, shopName, enabled, referrerReward, newCustomerReward, minOrderAmount } =
          (req.body || {}) as {
            shopId?: string;
            shopName?: string;
            enabled?: boolean;
            referrerReward?: number;
            newCustomerReward?: number;
            minOrderAmount?: number;
          };

        const cleanShopId = String(shopId || "").trim();
        if (!cleanShopId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanShopId)) {
          res.status(400).json({ error: "Valid shopId is required." });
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
          res.status(403).json({ error: "You can only manage your own shop's referral program." });
          return;
        }

        const refAmt = roundRupees(Number(referrerReward ?? 0));
        const newAmt = roundRupees(Number(newCustomerReward ?? 0));
        const minAmt = roundRupees(Number(minOrderAmount ?? 0));

        if (!Number.isFinite(refAmt) || refAmt < 0 || refAmt > 5000) {
          res.status(400).json({ error: "Referrer reward must be between ₹0 and ₹5,000." });
          return;
        }
        if (!Number.isFinite(newAmt) || newAmt < 0 || newAmt > 5000) {
          res.status(400).json({ error: "New customer reward must be between ₹0 and ₹5,000." });
          return;
        }
        if (!Number.isFinite(minAmt) || minAmt < 0 || minAmt > 50000) {
          res.status(400).json({ error: "Minimum order amount must be between ₹0 and ₹50,000." });
          return;
        }

        res.json({
          ok: true,
          config: {
            shopId: cleanShopId,
            shopName: String(shopName || "Village Shop").trim().slice(0, 140),
            enabled: Boolean(enabled),
            referrerReward: refAmt,
            newCustomerReward: newAmt,
            minOrderAmount: minAmt,
            updatedBy: authUser.uid,
          },
        });
      } catch {
        res.status(500).json({ error: "Could not validate referral program settings." });
      }
    }
  );

  // POST /api/admin/wallet-adjust
  // Strictly Admin-only server verification for manual customer wallet credit or debit with mandatory reason
  app.post(
    "/api/admin/wallet-adjust",
    createRateLimiter("admin-wallet-adjust", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const admin = await isVerifiedAdmin(authUser);
        if (!admin) {
          res.status(403).json({
            code: "ADMIN_REQUIRED",
            error: "Only authorized platform admins can perform manual wallet adjustments.",
          });
          return;
        }

        const { targetCustomerId, type, amount, reason } = (req.body || {}) as {
          targetCustomerId?: string;
          type?: string;
          amount?: number;
          reason?: string;
        };

        const cleanTargetId = String(targetCustomerId || "").trim();
        if (!cleanTargetId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanTargetId)) {
          res.status(400).json({ error: "Valid target customer ID is required." });
          return;
        }
        if (type !== "credit" && type !== "debit") {
          res.status(400).json({ error: "Adjustment type must be 'credit' or 'debit'." });
          return;
        }
        const numericAmount = roundRupees(Number(amount ?? 0));
        if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 50000) {
          res.status(400).json({ error: "Amount must be between ₹1 and ₹50,000." });
          return;
        }
        const cleanReason = String(reason || "").trim();
        if (cleanReason.length < 4 || cleanReason.length > 300) {
          res.status(400).json({ error: "Please provide a clear reason (4–300 characters)." });
          return;
        }

        const [targetUser, targetWallet] = await Promise.all([
          fetchFirestoreDocument("users", cleanTargetId, authUser.idToken),
          fetchFirestoreDocument("wallets", cleanTargetId, authUser.idToken),
        ]);
        if (!targetUser) {
          res.status(404).json({ error: "Target customer account not found." });
          return;
        }

        const currentBalance = Math.max(0, roundRupees(Number(targetWallet?.balance || 0)));
        if (type === "debit" && numericAmount > currentBalance) {
          res.status(400).json({
            code: "INSUFFICIENT_BALANCE",
            error: `Cannot debit ₹${numericAmount} — customer's available wallet balance is ₹${currentBalance}.`,
          });
          return;
        }

        const nextBalance =
          type === "credit"
            ? roundRupees(currentBalance + numericAmount)
            : roundRupees(currentBalance - numericAmount);

        const rand = crypto.randomBytes(5).toString("hex").toUpperCase();
        const transactionId = `VM-WAL-${type === "credit" ? "CR" : "DR"}-${rand}`;
        const referenceId = `ADM-${Date.now().toString(36).toUpperCase()}-${rand.slice(0, 4)}`;
        const signature = signVerificationToken({
          adminUid: authUser.uid,
          targetCustomerId: cleanTargetId,
          type,
          amount: numericAmount,
          transactionId,
          iat: Date.now(),
        });

        res.json({
          ok: true,
          targetCustomerId: cleanTargetId,
          targetCustomerName: String(targetUser.name || targetUser.email || "Customer").slice(0, 120),
          type,
          amount: numericAmount,
          currentBalance,
          nextBalance,
          reason: cleanReason,
          transactionId,
          referenceId,
          signature,
        });
      } catch {
        res.status(500).json({ error: "Could not validate wallet adjustment." });
      }
    }
  );

  // =====================================================================
  // SHOP OWNER DYNAMIC COMBO OFFERS — AUTHORITATIVE VALIDATION ROUTES
  // =====================================================================

  // POST /api/shopkeeper/combos/validate
  // Enforces strict Shop Owner auth, product ownership, combo IDOR ownership, percentage-only discount math & safe cover image validation
  app.post(
    "/api/shopkeeper/combos/validate",
    createRateLimiter("shopkeeper-combo-validate", 30, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const {
          comboId,
          shopId,
          shopName,
          title,
          description,
          coverImageUrl,
          discountPercentage,
          status,
          startDate,
          endDate,
          stockLimit,
          items,
        } = (req.body || {}) as {
          comboId?: string;
          shopId?: string;
          shopName?: string;
          title?: string;
          description?: string;
          coverImageUrl?: string;
          discountPercentage?: number;
          status?: string;
          startDate?: string;
          endDate?: string;
          stockLimit?: number | null;
          items?: Array<{ productId?: string; quantity?: number }>;
        };

        const cleanShopId = String(shopId || authUser.uid).trim();
        if (!cleanShopId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanShopId)) {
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
        const callerRole = String(callerProfile?.role || "");
        if (!admin && (callerRole !== "shopkeeper" || cleanShopId !== authUser.uid)) {
          res.status(403).json({
            code: "SHOP_OWNERSHIP_REQUIRED",
            error: "You can only create or manage combo offers for your own shop.",
          });
          return;
        }

        // Strict IDOR guard when editing an existing combo
        const cleanComboId = String(comboId || "").trim();
        if (cleanComboId) {
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanComboId)) {
            res.status(400).json({ error: "Invalid combo ID." });
            return;
          }
          const existingCombo = await fetchFirestoreDocument("combos", cleanComboId, authUser.idToken);
          if (!existingCombo) {
            res.status(404).json({ error: "Combo offer not found." });
            return;
          }
          if (!admin && String(existingCombo.shopId || "") !== authUser.uid) {
            res.status(403).json({
              code: "COMBO_OWNERSHIP_VIOLATION",
              error: "You are not authorized to modify another shop's combo offer.",
            });
            return;
          }
        }

        const cleanTitle = String(title || "").trim();
        if (cleanTitle.length < 2 || cleanTitle.length > 140) {
          res.status(400).json({ error: "Combo title must be between 2 and 140 characters." });
          return;
        }

        const cleanDesc = String(description || "").trim().slice(0, 800);
        const cleanCover = String(coverImageUrl || "").trim();
        if (!isSafeComboImageUrl(cleanCover)) {
          res.status(400).json({
            error: "Cover image must be a valid JPG, PNG, or WebP image under the allowed size limit.",
          });
          return;
        }

        const pct = Math.round(Number(discountPercentage ?? 0) * 100) / 100;
        if (!Number.isFinite(pct) || pct <= 0 || pct > 90) {
          res.status(400).json({ error: "Discount percentage must be between 0.5% and 90%." });
          return;
        }

        const cleanStatus = status === "paused" ? "paused" : "active";
        const cleanStart = String(startDate || "").trim().slice(0, 40);
        const cleanEnd = String(endDate || "").trim().slice(0, 40);
        const startMs = parseComboDateBoundary(cleanStart, false);
        const endMs = parseComboDateBoundary(cleanEnd, true);
        if (cleanStart && startMs === null) {
          res.status(400).json({ error: "Start date format is invalid." });
          return;
        }
        if (cleanEnd && endMs === null) {
          res.status(400).json({ error: "End date format is invalid." });
          return;
        }
        if (startMs !== null && endMs !== null && endMs < startMs) {
          res.status(400).json({ error: "Offer end date must be on or after the start date." });
          return;
        }

        let cleanStockLimit: number | null = null;
        if (stockLimit !== null && stockLimit !== undefined && String(stockLimit).trim() !== "") {
          const parsedLimit = Math.floor(Number(stockLimit));
          if (!Number.isFinite(parsedLimit) || parsedLimit < 1 || parsedLimit > 100000) {
            res.status(400).json({ error: "Combo stock limit must be between 1 and 100,000." });
            return;
          }
          cleanStockLimit = parsedLimit;
        }

        if (!Array.isArray(items) || items.length < 2 || items.length > 20) {
          res.status(400).json({
            error: "A combo must include at least 2 products (and up to 20 products) from your shop.",
          });
          return;
        }

        const seenProducts = new Set<string>();
        const verifiedItems: Array<{
          productId: string;
          name: string;
          quantity: number;
          unit: string;
          imageUrl: string;
          priceSnapshot: number;
        }> = [];

        for (const raw of items) {
          const pid = String(raw?.productId || "").trim();
          const qty = Math.floor(Number(raw?.quantity || 0));
          if (!pid || !/^[a-zA-Z0-9_-]{1,128}$/.test(pid)) {
            res.status(400).json({ error: "Invalid product selected for combo." });
            return;
          }
          if (seenProducts.has(pid)) {
            res.status(400).json({ error: "Duplicate products are not allowed in the same combo." });
            return;
          }
          if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
            res.status(400).json({ error: "Each combo product quantity must be between 1 and 100." });
            return;
          }

          const prod = await fetchFirestoreDocument("products", pid, authUser.idToken);
          if (!prod) {
            res.status(404).json({ error: "One of the selected products does not exist." });
            return;
          }
          if (String(prod.shopId || "") !== cleanShopId) {
            res.status(403).json({
              code: "PRODUCT_OWNERSHIP_VIOLATION",
              error: "You can only include products belonging to your own shop.",
            });
            return;
          }

          const livePrice = roundRupees(Number(prod.price || 0));
          if (!Number.isFinite(livePrice) || livePrice < 0) {
            res.status(400).json({ error: `Product "${prod.name || pid}" has invalid pricing.` });
            return;
          }

          seenProducts.add(pid);
          verifiedItems.push({
            productId: pid,
            name: String(prod.name || "Product").trim().slice(0, 140),
            quantity: qty,
            unit: String(prod.unit || "pack").trim().slice(0, 40),
            imageUrl: String(prod.imageUrl || "").slice(0, 150000),
            priceSnapshot: livePrice,
          });
        }

        const pricing = calculatePaiseComboPricing(
          verifiedItems.map((it) => ({ unitPrice: it.priceSnapshot, quantity: it.quantity })),
          pct
        );

        const shopDoc = await fetchPublicFirestoreDocument("shops", cleanShopId);
        const resolvedShopName = String(shopDoc?.name || shopName || "Village Shop")
          .trim()
          .slice(0, 140);

        res.json({
          ok: true,
          combo: {
            shopId: cleanShopId,
            shopName: resolvedShopName,
            title: cleanTitle,
            description: cleanDesc,
            coverImageUrl: cleanCover || verifiedItems[0]?.imageUrl || "",
            discountPercentage: pct,
            status: cleanStatus,
            startDate: cleanStart,
            endDate: cleanEnd,
            stockLimit: cleanStockLimit,
            items: verifiedItems,
          },
          pricing: {
            originalPrice: pricing.originalPrice,
            discountPercentage: pct,
            discountAmount: pricing.discountAmount,
            finalPrice: pricing.finalPrice,
            savings: pricing.savings,
          },
        });
      } catch {
        res.status(500).json({ error: "Could not validate combo offer right now." });
      }
    }
  );

  // POST /api/combos/revalidate-cart
  // Revalidates live combo & product pricing and stock availability on the server before checkout
  app.post(
    "/api/combos/revalidate-cart",
    createRateLimiter("combo-revalidate-cart", 30, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const { shopItemsByShop } = (req.body || {}) as {
          shopItemsByShop?: Record<string, CartItemInput[]>;
        };
        if (!shopItemsByShop || typeof shopItemsByShop !== "object") {
          res.status(400).json({ error: "Cart items grouped by shop are required." });
          return;
        }
        const shopIds = Object.keys(shopItemsByShop);
        if (shopIds.length === 0 || shopIds.length > 25) {
          res.status(400).json({ error: "Invalid number of shops in cart." });
          return;
        }

        const perShop: Record<
          string,
          {
            total: number;
            comboOriginalTotal: number;
            comboDiscountTotal: number;
            comboSnapshots: ServerComboSnapshot[];
          }
        > = {};
        let grandTotal = 0;

        for (const sId of shopIds) {
          const calc = await computeAuthoritativeShopTotal(
            sId,
            shopItemsByShop[sId],
            authUser.idToken,
            authUser.uid
          );
          if (!calc.ok) {
            res.status(400).json({ ok: false, error: calc.error || "Unable to validate cart." });
            return;
          }
          perShop[sId] = {
            total: calc.total,
            comboOriginalTotal: calc.comboOriginalTotal,
            comboDiscountTotal: calc.comboDiscountTotal,
            comboSnapshots: calc.comboSnapshots,
          };
          grandTotal = roundRupees(grandTotal + calc.total);
        }

        res.json({ ok: true, grandTotal, perShop });
      } catch {
        res.status(500).json({ error: "Could not revalidate cart right now." });
      }
    }
  );

  // =========================================================================
  // SHOP OPEN / CLOSED MANAGEMENT & AUTHORITATIVE AVAILABILITY ENDPOINTS
  // =========================================================================
  const shopStatusLimiter = createRateLimiter("shop-status-update", 30, 60 * 1000);
  const shopAvailCheckLimiter = createRateLimiter("shop-avail-check", 60, 60 * 1000);

  // POST /api/shopkeeper/shop-status
  // Enforces Firebase Auth, Shopkeeper role, strict shop ownership (IDOR protection), and input sanitization.
  app.post(
    "/api/shopkeeper/shop-status",
    shopStatusLimiter,
    async (req: Request, res: Response) => {
      try {
        const authUser = await verifyFirebaseBearerToken(req);
        if (!authUser) {
          res.status(401).json({ error: "Authentication required." });
          return;
        }

        const userDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (!userDoc || userDoc.role !== "shopkeeper") {
          res.status(403).json({
            code: "SHOPKEEPER_ROLE_REQUIRED",
            error: "Only registered Shop Owners can update shop availability.",
          });
          return;
        }
        if (userDoc.isBlocked === true) {
          res.status(403).json({ error: "This account is currently restricted." });
          return;
        }

        const requestedShopId = String(req.body?.shopId || authUser.uid).trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(requestedShopId) || requestedShopId !== authUser.uid) {
          res.status(403).json({
            code: "SHOP_OWNERSHIP_DENIED",
            error: "You are not authorized to change another shop's availability status.",
          });
          return;
        }

        const shopDoc = await fetchFirestoreDocument("shops", authUser.uid, authUser.idToken);
        if (!shopDoc) {
          res.status(404).json({ error: "Your shop profile was not found." });
          return;
        }
        if (String(shopDoc.ownerUid || "") !== authUser.uid) {
          res.status(403).json({
            code: "SHOP_OWNERSHIP_DENIED",
            error: "Shop ownership verification failed.",
          });
          return;
        }

        const { isOpen, closedReason, closedMessage, expectedReopenAt } = req.body || {};
        if (typeof isOpen !== "boolean") {
          res.status(400).json({ error: "Valid open/closed boolean status is required." });
          return;
        }

        const sanitizePlainText = (raw: unknown, maxLen: number) =>
          String(raw || "")
            .replace(/[<>]/g, "")
            .replace(/[\u0000-\u001F\u007F]/g, " ")
            .trim()
            .slice(0, maxLen);

        let cleanReason = "";
        let cleanMessage = "";
        let cleanExpectedReopen = "";

        if (!isOpen) {
          cleanReason = sanitizePlainText(closedReason, 160);
          cleanMessage = sanitizePlainText(closedMessage, 300);
          const rawReopen = String(expectedReopenAt || "").trim().slice(0, 64);
          if (rawReopen) {
            const parsedMs = Date.parse(rawReopen);
            if (!Number.isFinite(parsedMs)) {
              res.status(400).json({ error: "Expected reopening date/time is invalid." });
              return;
            }
            cleanExpectedReopen = new Date(parsedMs).toISOString();
          }
        }

        const statusUpdatedAt = new Date().toISOString();
        res.json({
          ok: true,
          shopId: authUser.uid,
          shopName: String(shopDoc.name || "Village Shop"),
          isOpen,
          closedReason: cleanReason,
          closedMessage: cleanMessage,
          expectedReopenAt: cleanExpectedReopen,
          statusUpdatedAt,
        });
      } catch {
        res.status(500).json({ error: "Unable to validate shop availability update right now." });
      }
    }
  );

  // POST /api/shops/check-availability
  // Authoritative server-side lookup of live shop open/closed state (used for cart add & checkout opening).
  app.post(
    "/api/shops/check-availability",
    shopAvailCheckLimiter,
    async (req: Request, res: Response) => {
      try {
        const authUser = await verifyFirebaseBearerToken(req);
        if (!authUser) {
          res.status(401).json({ error: "Authentication required." });
          return;
        }

        const rawList: string[] = Array.isArray(req.body?.shopIds)
          ? req.body.shopIds.map((id: any) => String(id || "").trim())
          : req.body?.shopId
          ? [String(req.body.shopId).trim()]
          : [];

        const uniqueIds = Array.from(new Set(rawList.filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id)))).slice(
          0,
          25
        );

        const shopsResult: Record<
          string,
          {
            shopId: string;
            shopName: string;
            isOpen: boolean;
            closedReason: string;
            closedMessage: string;
            expectedReopenAt: string;
            statusUpdatedAt: string;
          }
        > = {};

        for (const sId of uniqueIds) {
          const shopDoc = await fetchFirestoreDocument("shops", sId, authUser.idToken);
          if (!shopDoc) {
            // Virtual/central fallback or missing doc stays open unless explicitly closed in Firestore
            shopsResult[sId] = {
              shopId: sId,
              shopName: "Village Shop",
              isOpen: true,
              closedReason: "",
              closedMessage: "",
              expectedReopenAt: "",
              statusUpdatedAt: "",
            };
          } else {
            const isOpenVal = isShopEffectivelyOpen(shopDoc);
            shopsResult[sId] = {
              shopId: sId,
              shopName: String(shopDoc.name || "Village Shop"),
              isOpen: isOpenVal,
              closedReason: isOpenVal ? "" : String(shopDoc.closedReason || ""),
              closedMessage: isOpenVal
                ? ""
                : String(shopDoc.closedMessage || "Shop hours are 7:00 AM – 9:30 PM daily."),
              expectedReopenAt: isOpenVal ? "" : String(shopDoc.expectedReopenAt || ""),
              statusUpdatedAt: String(shopDoc.statusUpdatedAt || ""),
            };
          }
        }

        res.json({ ok: true, shops: shopsResult });
      } catch {
        res.status(500).json({ error: "Unable to check shop availability right now." });
      }
    }
  );

  // =========================================================================
  // ENTERPRISE FIREBASE CLOUD MESSAGING (FCM HTTP v1) PUSH NOTIFICATION ROUTES
  // =========================================================================

  // Serve Firebase Messaging Service Worker cleanly at root scope in both dev and prod
  app.get("/firebase-messaging-sw.js", (_req: Request, res: Response) => {
    const swPath = IS_PROD
      ? path.resolve(__dirname, "dist", "firebase-messaging-sw.js")
      : path.resolve(__dirname, "public", "firebase-messaging-sw.js");
    const fallbackPath = path.resolve(__dirname, "public", "firebase-messaging-sw.js");
    const targetPath = fs.existsSync(swPath) ? swPath : fallbackPath;
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Service-Worker-Allowed", "/");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(targetPath);
  });

  const pushDeviceLimiter = createRateLimiter("push-device", 30, 60_000);
  const pushEventLimiter = createRateLimiter("push-event", 60, 60_000);

  // GET /api/push/config-status — Safe non-secret readiness check
  app.get("/api/push/config-status", (_req: Request, res: Response) => {
    const readiness = getPushServerReadiness();
    res.json({
      ok: true,
      serverConfigured: readiness.serverConfigured,
      projectId: readiness.projectId,
      messagingSenderId: readiness.messagingSenderId,
    });
  });

  // POST /api/push/register-device — Authenticated device token registration & validation
  app.post("/api/push/register-device", pushDeviceLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required to register push notifications." });
      return;
    }

    try {
      const { token, platform, userAgent, permissionStatus } = (req.body || {}) as {
        token?: string;
        platform?: string;
        userAgent?: string;
        permissionStatus?: string;
      };

      if (!isValidFcmTokenFormat(token)) {
        res.status(400).json({
          code: "INVALID_FCM_TOKEN",
          error: "A valid Firebase Cloud Messaging registration token is required.",
        });
        return;
      }

      // Derive trusted user role from Firestore users/{uid} (never trust browser-claimed role)
      const userDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (userDoc?.isBlocked === true) {
        res.status(403).json({
          code: "ACCOUNT_BLOCKED",
          error: "Your account is currently suspended.",
        });
        return;
      }
      const trustedRole: "customer" | "shopkeeper" | "admin" =
        (authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL) ||
        userDoc?.role === "admin"
          ? "admin"
          : userDoc?.role === "shopkeeper"
          ? "shopkeeper"
          : "customer";

      let shopId: string | undefined;
      let shopOwnerId: string | undefined;
      if (trustedRole === "shopkeeper") {
        const shopDoc = await fetchFirestoreDocument("shops", authUser.uid, authUser.idToken);
        if (shopDoc && String(shopDoc.ownerUid || "") === authUser.uid) {
          shopId = authUser.uid;
          shopOwnerId = authUser.uid;
        }
      }

      const record = registerDeviceInMemory({
        userId: authUser.uid,
        role: trustedRole,
        shopId,
        shopOwnerId,
        token: token.trim(),
        platform: typeof platform === "string" ? platform : "web",
        userAgent: typeof userAgent === "string" ? userAgent : String(req.headers["user-agent"] || ""),
        permissionStatus: typeof permissionStatus === "string" ? permissionStatus : "granted",
      });

      // Ensure shared devices immediately deactivate any previous account sharing this tokenHash in Firestore
      void deactivateOtherUsersWithTokenHashInFirestore(record.tokenHash, authUser.uid);

      res.json({
        ok: true,
        deviceId: record.deviceId,
        tokenHash: record.tokenHash,
        role: record.role,
        shopId: record.shopId || null,
        shopOwnerId: record.shopOwnerId || null,
        lastRegisteredAt: record.lastRegisteredAt,
        serverConfigured: getPushServerReadiness().serverConfigured,
      });
    } catch {
      res.status(500).json({ error: "Unable to register device for push notifications right now." });
    }
  });

  // POST /api/push/unregister-device — Disassociates device token on logout or opt-out
  app.post("/api/push/unregister-device", pushDeviceLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const { token, deviceId } = (req.body || {}) as { token?: string; deviceId?: string };
      const cleanDeviceId =
        typeof deviceId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(deviceId.trim())
          ? deviceId.trim()
          : undefined;
      const result = unregisterDeviceInMemory(authUser.uid, {
        token: typeof token === "string" ? token : undefined,
        deviceId: cleanDeviceId,
      });
      res.json({ ok: true, removed: result.removed, deviceId: result.deviceId || null });
    } catch {
      res.status(500).json({ error: "Unable to unregister device right now." });
    }
  });

  // POST /api/push/order-event — Verified order/status/payment push trigger (NEVER trusts client recipients)
  app.post("/api/push/order-event", pushEventLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({ error: "Account is blocked." });
        return;
      }

      const { eventType, orderId } = (req.body || {}) as {
        eventType?: string;
        orderId?: string;
      };

      const cleanOrderId = String(orderId || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanOrderId)) {
        res.status(400).json({ error: "Valid orderId is required." });
        return;
      }

      if (
        eventType !== "order_created" &&
        eventType !== "order_status_changed" &&
        eventType !== "payment_verified" &&
        eventType !== "payment_rejected"
      ) {
        res.status(400).json({ error: "Unsupported push eventType." });
        return;
      }

      // Always verify actual persisted order & shop records from Firestore
      const orderDoc = await fetchFirestoreDocument("orders", cleanOrderId, authUser.idToken);
      if (!orderDoc) {
        res.status(404).json({ error: "Order could not be verified." });
        return;
      }

      const orderShopId = String(orderDoc.shopId || "").trim();
      const orderCustomerId = String(orderDoc.customerId || "").trim();
      if (!orderShopId || !orderCustomerId) {
        res.status(400).json({ error: "Order ownership metadata is incomplete." });
        return;
      }

      const shopDoc = await fetchFirestoreDocument("shops", orderShopId, authUser.idToken);
      const shopOwnerUid = String(shopDoc?.ownerUid || orderShopId).trim();
      const shopName = String(shopDoc?.name || orderDoc.shopName || "Village Shop").trim();
      const customerName = String(orderDoc.customerName || "Customer").trim();
      const totalAmount = Number(orderDoc.totalAmount || 0);
      const orderStatus = String(orderDoc.status || "pending").toLowerCase();
      const paymentMethod = String(orderDoc.paymentMethod || "cod").toLowerCase();
      const paymentStatus = String(orderDoc.paymentStatus || "pending").toLowerCase();
      const itemCount = Array.isArray(orderDoc.items)
        ? orderDoc.items.reduce((acc: number, it: any) => acc + Math.max(1, Number(it?.quantity || 1)), 0)
        : 1;

      const isOrderCustomer = orderCustomerId === authUser.uid;
      const isOrderShopOwner = shopOwnerUid === authUser.uid || orderShopId === authUser.uid;
      const callerIsAdmin = await isVerifiedAdmin(authUser);

      const dispatches: Array<ReturnType<typeof dispatchPushNotification>> = [];

      if (eventType === "order_created") {
        // Strict ownership check: only the order's actual customer (or admin) can trigger order_created
        if (!isOrderCustomer && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger order notifications for this order." });
          return;
        }
        // Only send for valid newly created orders (never failed/rejected/cancelled)
        if (orderStatus === "rejected" || orderStatus === "cancelled" || paymentStatus === "failed") {
          res.json({ ok: true, skipped: true, reason: "Order is not in an active confirmed state." });
          return;
        }

        const shopOwnerSpec = buildNewOrderShopOwnerPayload({
          orderId: cleanOrderId,
          shopId: orderShopId,
          shopOwnerId: shopOwnerUid,
          customerName,
          itemCount,
          totalAmount,
          paymentMethod,
          paymentStatus,
        });
        const customerSpec = buildNewOrderCustomerPayload({
          orderId: cleanOrderId,
          shopId: orderShopId,
          customerId: orderCustomerId,
          shopName,
          totalAmount,
          paymentMethod,
          paymentStatus,
        });

        dispatches.push(dispatchPushNotification(shopOwnerSpec));
        dispatches.push(dispatchPushNotification(customerSpec));

        // Platform Admin alert across ALL shops (excludes shopOwnerUid & customerId so zero duplicates!)
        void dispatchPushToAdmins({
          excludeUserIds: [shopOwnerUid, orderCustomerId],
          buildPayload: (adminUserId) =>
            buildAdminNewOrderPayload({
              adminUserId,
              orderId: cleanOrderId,
              shopId: orderShopId,
              shopName,
              customerName,
              totalAmount,
              paymentMethod,
              paymentStatus,
            }),
        }).catch(() => []);

        // Low-stock / out-of-stock alerts strictly scoped to THIS order's shop owner (max 10 products checked)
        if (Array.isArray(orderDoc.items) && shopOwnerUid) {
          const orderedProductIds = new Set<string>();
          for (const item of orderDoc.items) {
            if (item?.isCombo && Array.isArray(item.comboItems)) {
              for (const sub of item.comboItems) {
                const sid = String(sub?.productId || "").trim();
                if (/^[a-zA-Z0-9_-]{1,128}$/.test(sid)) orderedProductIds.add(sid);
              }
            } else {
              const pid = String(item?.productId || item?.id || "").trim();
              if (/^[a-zA-Z0-9_-]{1,128}$/.test(pid)) orderedProductIds.add(pid);
            }
            if (orderedProductIds.size >= 10) break;
          }

          if (orderedProductIds.size > 0) {
            const productIdsList = Array.from(orderedProductIds).slice(0, 10);
            void Promise.allSettled(
              productIdsList.map(async (pid) => {
                const prodDoc = await fetchFirestoreDocument("products", pid, authUser.idToken);
                if (!prodDoc || String(prodDoc.shopId || "").trim() !== orderShopId) return;
                if (typeof prodDoc.inventoryCount !== "number") return;
                const remaining = Math.floor(prodDoc.inventoryCount);
                if (remaining <= 5) {
                  await dispatchPushNotification(
                    buildShopLowStockPayload({
                      orderId: cleanOrderId,
                      shopId: orderShopId,
                      shopOwnerUid,
                      productId: pid,
                      productName: String(prodDoc.name || "Product"),
                      remainingCount: remaining,
                    })
                  );
                }
              })
            );
          }
        }
      } else if (eventType === "order_status_changed") {
        if (isOrderCustomer && !isOrderShopOwner && !callerIsAdmin) {
          // Customers can ONLY notify shop owners when they cancel their own order
          if (orderStatus !== "cancelled") {
            res.status(403).json({ error: "Customers may only trigger cancellation notifications." });
            return;
          }
          const cancelSpec = buildCustomerCancelledShopOwnerPayload({
            orderId: cleanOrderId,
            shopId: orderShopId,
            shopOwnerId: shopOwnerUid,
            customerName,
            totalAmount,
          });
          dispatches.push(dispatchPushNotification(cancelSpec));
        } else if (isOrderShopOwner || callerIsAdmin) {
          const statusSpec = buildOrderStatusCustomerPayload({
            orderId: cleanOrderId,
            shopId: orderShopId,
            customerId: orderCustomerId,
            shopName,
            status: orderStatus,
          });
          if (statusSpec) {
            dispatches.push(dispatchPushNotification(statusSpec));
          }
        } else {
          res.status(403).json({ error: "Not authorized for this order." });
          return;
        }
      } else if (eventType === "payment_verified" || eventType === "payment_rejected") {
        if (!isOrderShopOwner && !callerIsAdmin) {
          res.status(403).json({ error: "Only the shop owner or admin can trigger payment status notifications." });
          return;
        }
        const approved = eventType === "payment_verified";
        if (approved && paymentStatus !== "verified" && paymentStatus !== "paid") {
          res.json({ ok: true, skipped: true, reason: "Order payment is not verified in Firestore." });
          return;
        }
        if (!approved && paymentStatus !== "failed") {
          res.json({ ok: true, skipped: true, reason: "Order payment is not marked failed in Firestore." });
          return;
        }
        const paySpec = buildPaymentStatusCustomerPayload({
          orderId: cleanOrderId,
          shopId: orderShopId,
          customerId: orderCustomerId,
          shopName,
          approved,
        });
        dispatches.push(dispatchPushNotification(paySpec));
      }

      // Respond immediately after firing asynchronous FCM dispatches so checkout/status UI never blocks
      const resultsPromise = Promise.all(dispatches).catch(() => []);
      res.status(202).json({
        ok: true,
        accepted: true,
        eventType,
        orderId: cleanOrderId,
        dispatchedCount: dispatches.length,
        serverConfigured: getPushServerReadiness().serverConfigured,
      });
      void resultsPromise;
    } catch {
      res.status(500).json({ error: "Unable to process push notification event." });
    }
  });

  // POST /api/push/customer-event — Verified wallet, referral, and support push triggers for customers
  app.post("/api/push/customer-event", pushEventLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({ error: "Account is blocked." });
        return;
      }

      const { eventType, orderId, transactionId, referralId, ticketId, messageId } = (req.body || {}) as {
        eventType?: string;
        orderId?: string;
        transactionId?: string;
        referralId?: string;
        ticketId?: string;
        messageId?: string;
      };

      const isSafeId = (val: unknown): val is string =>
        typeof val === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(val.trim());

      const callerIsAdmin =
        (authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL) ||
        callerDoc?.role === "admin";

      const dispatches: Array<ReturnType<typeof dispatchPushNotification>> = [];

      if (eventType === "wallet_refund_completed") {
        if (!isSafeId(orderId)) {
          res.status(400).json({ error: "Valid orderId is required." });
          return;
        }
        const cleanOrderId = orderId.trim();
        const orderDoc = await fetchFirestoreDocument("orders", cleanOrderId, authUser.idToken);
        if (!orderDoc) {
          res.status(404).json({ error: "Order could not be verified." });
          return;
        }
        const orderShopId = String(orderDoc.shopId || "").trim();
        const orderCustomerId = String(orderDoc.customerId || "").trim();
        if (!orderShopId || !orderCustomerId) {
          res.status(400).json({ error: "Order metadata is incomplete." });
          return;
        }
        const shopDoc = await fetchFirestoreDocument("shops", orderShopId, authUser.idToken);
        const shopOwnerUid = String(shopDoc?.ownerUid || orderShopId).trim();
        if (shopOwnerUid !== authUser.uid && orderShopId !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to notify wallet refund for this order." });
          return;
        }
        const refundTx = await fetchFirestoreDocument(
          "walletTransactions",
          `refund_order_${cleanOrderId}`,
          authUser.idToken
        );
        if (
          !refundTx ||
          refundTx.type !== "credit" ||
          refundTx.source !== "order_refund" ||
          refundTx.status !== "completed" ||
          String(refundTx.customerId || "") !== orderCustomerId
        ) {
          res.json({ ok: true, skipped: true, reason: "Refund transaction not verified in Firestore." });
          return;
        }
        const amt = Number(refundTx.amount || 0);
        if (amt > 0) {
          dispatches.push(
            dispatchPushNotification(
              buildWalletRefundCustomerPayload({
                orderId: cleanOrderId,
                shopId: orderShopId,
                customerId: orderCustomerId,
                amount: amt,
              })
            )
          );
        }
      } else if (eventType === "wallet_credited") {
        if (!callerIsAdmin) {
          res.status(403).json({ error: "Only admins can trigger wallet credit notifications." });
          return;
        }
        if (!isSafeId(transactionId)) {
          res.status(400).json({ error: "Valid transactionId is required." });
          return;
        }
        const cleanTxId = transactionId.trim();
        const txDoc = await fetchFirestoreDocument("walletTransactions", cleanTxId, authUser.idToken);
        if (
          !txDoc ||
          txDoc.type !== "credit" ||
          txDoc.source !== "admin_credit" ||
          txDoc.status !== "completed" ||
          !isSafeId(txDoc.customerId)
        ) {
          res.json({ ok: true, skipped: true, reason: "Wallet credit transaction not verified." });
          return;
        }
        const amt = Number(txDoc.amount || 0);
        if (amt > 0) {
          dispatches.push(
            dispatchPushNotification(
              buildWalletCreditedCustomerPayload({
                transactionId: cleanTxId,
                customerId: String(txDoc.customerId).trim(),
                amount: amt,
              })
            )
          );
        }
      } else if (eventType === "referral_reward_credited") {
        if (!isSafeId(referralId)) {
          res.status(400).json({ error: "Valid referralId is required." });
          return;
        }
        const cleanRefId = referralId.trim();
        const refDoc = await fetchFirestoreDocument("referrals", cleanRefId, authUser.idToken);
        if (!refDoc || refDoc.status !== "rewarded") {
          res.json({ ok: true, skipped: true, reason: "Referral reward is not marked rewarded." });
          return;
        }
        const refShopId = String(refDoc.shopId || "").trim();
        const refShopName = String(refDoc.shopName || "Village Shop").trim();
        const refOrderId = String(refDoc.qualifyingOrderId || "").trim();
        if (refShopId && !callerIsAdmin) {
          const shopDoc = await fetchFirestoreDocument("shops", refShopId, authUser.idToken);
          const shopOwnerUid = String(shopDoc?.ownerUid || refShopId).trim();
          if (shopOwnerUid !== authUser.uid && refShopId !== authUser.uid) {
            res.status(403).json({ error: "Not authorized to notify referral reward for this shop." });
            return;
          }
        } else if (!refShopId && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized for this referral." });
          return;
        }

        const referrerId = String(refDoc.referrerId || "").trim();
        const referredUserId = String(refDoc.referredUserId || "").trim();
        const referrerReward = Number(refDoc.referrerRewardSnapshot || 0);
        const newCustomerReward = Number(refDoc.newCustomerRewardSnapshot || 0);

        if (referrerId && referrerReward > 0) {
          dispatches.push(
            dispatchPushNotification(
              buildReferralRewardCustomerPayload({
                referralId: cleanRefId,
                orderId: refOrderId,
                shopId: refShopId,
                shopName: refShopName,
                recipientUserId: referrerId,
                rewardRole: "referrer",
                amount: referrerReward,
              })
            )
          );
        }
        if (referredUserId && newCustomerReward > 0) {
          dispatches.push(
            dispatchPushNotification(
              buildReferralRewardCustomerPayload({
                referralId: cleanRefId,
                orderId: refOrderId,
                shopId: refShopId,
                shopName: refShopName,
                recipientUserId: referredUserId,
                rewardRole: "new_customer",
                amount: newCustomerReward,
              })
            )
          );
        }
      } else if (eventType === "support_reply") {
        if (!isSafeId(ticketId) || !isSafeId(messageId)) {
          res.status(400).json({ error: "Valid ticketId and messageId are required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const cleanMessageId = messageId.trim();
        const [ticketDoc, messageDoc] = await Promise.all([
          fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken),
          fetchFirestoreDocument("supportMessages", cleanMessageId, authUser.idToken),
        ]);
        if (!ticketDoc || !messageDoc || String(messageDoc.ticketId || "") !== cleanTicketId) {
          res.status(404).json({ error: "Support ticket or reply could not be verified." });
          return;
        }
        const ticketShopId = String(ticketDoc.shopId || "").trim();
        const ticketShopOwnerUid = String(ticketDoc.shopOwnerUid || ticketShopId).trim();
        const isAssignedShopOwner =
          Boolean(ticketShopOwnerUid && ticketShopOwnerUid === authUser.uid) ||
          Boolean(ticketShopId && ticketShopId === authUser.uid);

        if (!callerIsAdmin && !isAssignedShopOwner) {
          res.status(403).json({ error: "Only assigned support staff or admin can send reply alerts." });
          return;
        }
        const senderRole = String(messageDoc.senderRole || "").toLowerCase();
        if (
          (senderRole !== "admin" && senderRole !== "shopkeeper") ||
          String(messageDoc.senderUid || "") !== authUser.uid
        ) {
          res.json({ ok: true, skipped: true, reason: "Message is not a verified staff reply from caller." });
          return;
        }
        const customerId = String(ticketDoc.customerId || "").trim();
        if (customerId && customerId !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildSupportReplyCustomerPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                messageId: cleanMessageId,
                orderId: String(ticketDoc.orderId || ""),
                shopId: ticketShopId,
                customerId,
                senderRole: senderRole === "shopkeeper" ? "shopkeeper" : "admin",
                ticketStatus: String(ticketDoc.status || ""),
                previewText: String(messageDoc.body || ""),
              })
            )
          );
        }
      } else if (eventType === "support_status_changed") {
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        const ticketShopId = String(ticketDoc.shopId || "").trim();
        const ticketShopOwnerUid = String(ticketDoc.shopOwnerUid || ticketShopId).trim();
        const isAssignedShopOwner =
          Boolean(ticketShopOwnerUid && ticketShopOwnerUid === authUser.uid) ||
          Boolean(ticketShopId && ticketShopId === authUser.uid);

        if (!callerIsAdmin && !isAssignedShopOwner) {
          res.status(403).json({ error: "Only assigned support staff or admin can send status alerts." });
          return;
        }
        const customerId = String(ticketDoc.customerId || "").trim();
        const rawActivity = String(ticketDoc.latestActivityAtIso || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 18);
        if (customerId && customerId !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildSupportStatusCustomerPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                orderId: String(ticketDoc.orderId || ""),
                shopId: ticketShopId,
                customerId,
                status: String(ticketDoc.status || "under_review"),
                activityKey: rawActivity || "u",
              })
            )
          );
        }
      } else {
        res.status(400).json({ error: "Unsupported customer push eventType." });
        return;
      }

      const resultsPromise = Promise.all(dispatches).catch(() => []);
      res.status(202).json({
        ok: true,
        accepted: true,
        eventType,
        dispatchedCount: dispatches.length,
        serverConfigured: getPushServerReadiness().serverConfigured,
      });
      void resultsPromise;
    } catch {
      res.status(500).json({ error: "Unable to process customer push notification event." });
    }
  });

  // POST /api/push/shop-event — Verified shop owner support & approval push triggers (multi-shop isolated)
  app.post("/api/push/shop-event", pushEventLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({ error: "Account is blocked." });
        return;
      }

      const { eventType, ticketId, messageId, shopId } = (req.body || {}) as {
        eventType?: string;
        ticketId?: string;
        messageId?: string;
        shopId?: string;
      };

      const isSafeId = (val: unknown): val is string =>
        typeof val === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(val.trim());

      const callerIsAdmin =
        (authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL) ||
        callerDoc?.role === "admin";

      const dispatches: Array<ReturnType<typeof dispatchPushNotification>> = [];

      if (eventType === "shop_support_ticket_created") {
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        if (String(ticketDoc.customerId || "") !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger alert for this ticket." });
          return;
        }
        const targetShopId = String(ticketDoc.shopId || "").trim();
        const targetOwnerUid = String(ticketDoc.shopOwnerUid || targetShopId).trim();
        if (targetOwnerUid && targetOwnerUid !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildShopTicketCreatedPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                orderId: String(ticketDoc.orderId || ""),
                shopId: targetShopId,
                shopOwnerUid: targetOwnerUid,
                customerName: String(ticketDoc.customerName || "Customer"),
                subject: String(ticketDoc.subject || "Support request"),
              })
            )
          );
        }
      } else if (eventType === "shop_support_reply") {
        if (!isSafeId(ticketId) || !isSafeId(messageId)) {
          res.status(400).json({ error: "Valid ticketId and messageId are required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const cleanMessageId = messageId.trim();
        const [ticketDoc, messageDoc] = await Promise.all([
          fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken),
          fetchFirestoreDocument("supportMessages", cleanMessageId, authUser.idToken),
        ]);
        if (!ticketDoc || !messageDoc || String(messageDoc.ticketId || "") !== cleanTicketId) {
          res.status(404).json({ error: "Support ticket or reply could not be verified." });
          return;
        }
        if (
          String(ticketDoc.customerId || "") !== authUser.uid ||
          String(messageDoc.senderUid || "") !== authUser.uid ||
          String(messageDoc.senderRole || "").toLowerCase() !== "customer"
        ) {
          res.status(403).json({ error: "Only the ticket customer can trigger customer-reply shop alerts." });
          return;
        }
        const targetShopId = String(ticketDoc.shopId || "").trim();
        const targetOwnerUid = String(ticketDoc.shopOwnerUid || targetShopId).trim();
        if (targetOwnerUid && targetOwnerUid !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildShopTicketCustomerReplyPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                messageId: cleanMessageId,
                orderId: String(ticketDoc.orderId || ""),
                shopId: targetShopId,
                shopOwnerUid: targetOwnerUid,
                customerName: String(messageDoc.senderName || ticketDoc.customerName || "Customer"),
                previewText: String(messageDoc.body || ""),
              })
            )
          );
        }
      } else if (eventType === "shop_support_reopened") {
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        if (String(ticketDoc.customerId || "") !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger reopen alert for this ticket." });
          return;
        }
        if (String(ticketDoc.status || "").toLowerCase() !== "submitted" || !ticketDoc.reopenReason) {
          res.json({ ok: true, skipped: true, reason: "Ticket is not in a reopened state." });
          return;
        }
        const targetShopId = String(ticketDoc.shopId || "").trim();
        const targetOwnerUid = String(ticketDoc.shopOwnerUid || targetShopId).trim();
        const rawActivity = String(ticketDoc.latestActivityAtIso || "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 18);
        if (targetOwnerUid && targetOwnerUid !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildShopTicketReopenedPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                orderId: String(ticketDoc.orderId || ""),
                shopId: targetShopId,
                shopOwnerUid: targetOwnerUid,
                customerName: String(ticketDoc.customerName || "Customer"),
                activityKey: rawActivity || "r",
              })
            )
          );
        }
      } else if (eventType === "shop_support_assigned") {
        if (!callerIsAdmin) {
          res.status(403).json({ error: "Only admins can trigger ticket assignment alerts." });
          return;
        }
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        const targetShopId = String(ticketDoc.shopId || "").trim();
        const targetOwnerUid = String(ticketDoc.shopOwnerUid || targetShopId).trim();
        const rawActivity = String(ticketDoc.latestActivityAtIso || "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 18);
        if (targetOwnerUid && targetOwnerUid !== authUser.uid) {
          dispatches.push(
            dispatchPushNotification(
              buildShopTicketAssignedPayload({
                ticketId: cleanTicketId,
                ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
                orderId: String(ticketDoc.orderId || ""),
                shopId: targetShopId,
                shopOwnerUid: targetOwnerUid,
                subject: String(ticketDoc.subject || "Customer ticket"),
                activityKey: rawActivity || "a",
              })
            )
          );
        }
      } else if (eventType === "shop_approval_changed") {
        if (!callerIsAdmin) {
          res.status(403).json({ error: "Only admins can trigger shop approval alerts." });
          return;
        }
        if (!isSafeId(shopId)) {
          res.status(400).json({ error: "Valid shopId is required." });
          return;
        }
        const cleanShopId = shopId.trim();
        const shopDoc = await fetchFirestoreDocument("shops", cleanShopId, authUser.idToken);
        if (!shopDoc) {
          res.status(404).json({ error: "Shop could not be verified." });
          return;
        }
        const targetOwnerUid = String(shopDoc.ownerUid || cleanShopId).trim();
        const isApproved = Boolean(shopDoc.isApproved);
        const bucketKey = String(Math.floor(Date.now() / 60_000));
        if (targetOwnerUid) {
          dispatches.push(
            dispatchPushNotification(
              buildShopApprovalChangedPayload({
                shopId: cleanShopId,
                shopOwnerUid: targetOwnerUid,
                shopName: String(shopDoc.name || "Your shop"),
                isApproved,
                bucketKey,
              })
            )
          );
        }
      } else {
        res.status(400).json({ error: "Unsupported shop push eventType." });
        return;
      }

      const resultsPromise = Promise.all(dispatches).catch(() => []);
      res.status(202).json({
        ok: true,
        accepted: true,
        eventType,
        dispatchedCount: dispatches.length,
        serverConfigured: getPushServerReadiness().serverConfigured,
      });
      void resultsPromise;
    } catch {
      res.status(500).json({ error: "Unable to process shop push notification event." });
    }
  });

  // POST /api/push/admin-event — Verified Platform Admin push alerts (never trusts client recipients)
  app.post("/api/push/admin-event", pushEventLimiter, async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    try {
      const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
      if (callerDoc?.isBlocked === true) {
        res.status(403).json({ error: "Account is blocked." });
        return;
      }

      const { eventType, alertId, ticketId, messageId } = (req.body || {}) as {
        eventType?: string;
        alertId?: string;
        ticketId?: string;
        messageId?: string;
      };

      const isSafeId = (val: unknown): val is string =>
        typeof val === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(val.trim());

      const callerIsAdmin =
        (authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL) ||
        callerDoc?.role === "admin";

      let dispatchedCount = 0;

      if (eventType === "admin_new_user") {
        if (!callerDoc) {
          res.json({ ok: true, skipped: true, reason: "User profile not yet created." });
          return;
        }
        const rawRole = String(callerDoc.role || "customer").toLowerCase();
        if (rawRole === "admin") {
          res.json({ ok: true, skipped: true, reason: "Admin profile does not trigger signup alert." });
          return;
        }
        const userRole: "customer" | "shopkeeper" =
          rawRole === "shopkeeper" ? "shopkeeper" : "customer";
        let shopName = "";
        if (userRole === "shopkeeper") {
          const shopDoc = await fetchFirestoreDocument("shops", authUser.uid, authUser.idToken);
          shopName = String(shopDoc?.name || `${callerDoc.name || "New"}'s Shop`);
        }
        void dispatchPushToAdmins({
          excludeUserIds: [authUser.uid],
          buildPayload: (adminUserId) =>
            buildAdminNewUserPayload({
              adminUserId,
              newUserId: authUser.uid,
              userName: String(callerDoc.name || "New Member"),
              userRole,
              shopName,
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else if (eventType === "admin_suspicious_payment") {
        if (!isSafeId(alertId)) {
          res.status(400).json({ error: "Valid alertId is required." });
          return;
        }
        const cleanAlertId = alertId.trim();
        const alertDoc = await fetchFirestoreDocumentAsServer("paymentAlerts", cleanAlertId);
        if (!alertDoc) {
          res.json({ ok: true, skipped: true, reason: "Payment alert could not be verified." });
          return;
        }
        if (String(alertDoc.customerId || "") !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger alert for this payment." });
          return;
        }
        void dispatchPushToAdmins({
          excludeUserIds: callerIsAdmin ? [authUser.uid] : [],
          buildPayload: (adminUserId) =>
            buildAdminSuspiciousPaymentPayload({
              adminUserId,
              alertId: cleanAlertId,
              orderId: String(alertDoc.orderId || ""),
              shopId: String(alertDoc.shopId || ""),
              shopName: String(alertDoc.shopName || "Village Shop"),
              orderAmount: Number(alertDoc.orderAmount || 0),
              severity: String(alertDoc.severity || "high"),
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else if (eventType === "admin_support_ticket") {
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        if (String(ticketDoc.customerId || "") !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger admin alert for this ticket." });
          return;
        }
        void dispatchPushToAdmins({
          excludeUserIds: callerIsAdmin ? [authUser.uid] : [],
          buildPayload: (adminUserId) =>
            buildAdminSupportTicketPayload({
              adminUserId,
              ticketId: cleanTicketId,
              ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
              orderId: String(ticketDoc.orderId || ""),
              shopId: String(ticketDoc.shopId || ""),
              customerName: String(ticketDoc.customerName || "Customer"),
              priority: String(ticketDoc.priority || "normal"),
              subject: String(ticketDoc.subject || "Support request"),
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else if (eventType === "admin_support_escalated") {
        if (!callerIsAdmin) {
          res.status(403).json({ error: "Only admins can trigger escalation alerts." });
          return;
        }
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc || ticketDoc.isEscalated !== true) {
          res.json({ ok: true, skipped: true, reason: "Ticket is not escalated." });
          return;
        }
        const rawActivity = String(ticketDoc.latestActivityAtIso || "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 18);
        void dispatchPushToAdmins({
          excludeUserIds: [authUser.uid],
          buildPayload: (adminUserId) =>
            buildAdminSupportEscalatedPayload({
              adminUserId,
              ticketId: cleanTicketId,
              ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
              orderId: String(ticketDoc.orderId || ""),
              shopId: String(ticketDoc.shopId || ""),
              subject: String(ticketDoc.subject || "Customer ticket"),
              activityKey: rawActivity || "e",
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else if (eventType === "admin_support_reply") {
        if (!isSafeId(ticketId) || !isSafeId(messageId)) {
          res.status(400).json({ error: "Valid ticketId and messageId are required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const cleanMessageId = messageId.trim();
        const [ticketDoc, messageDoc] = await Promise.all([
          fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken),
          fetchFirestoreDocument("supportMessages", cleanMessageId, authUser.idToken),
        ]);
        if (!ticketDoc || !messageDoc || String(messageDoc.ticketId || "") !== cleanTicketId) {
          res.status(404).json({ error: "Support ticket or reply could not be verified." });
          return;
        }
        if (
          String(ticketDoc.customerId || "") !== authUser.uid ||
          String(messageDoc.senderUid || "") !== authUser.uid ||
          String(messageDoc.senderRole || "").toLowerCase() !== "customer"
        ) {
          res.status(403).json({ error: "Only the ticket customer can trigger customer reply alerts." });
          return;
        }
        void dispatchPushToAdmins({
          excludeUserIds: [authUser.uid],
          buildPayload: (adminUserId) =>
            buildAdminSupportReplyPayload({
              adminUserId,
              ticketId: cleanTicketId,
              ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
              messageId: cleanMessageId,
              orderId: String(ticketDoc.orderId || ""),
              shopId: String(ticketDoc.shopId || ""),
              customerName: String(messageDoc.senderName || ticketDoc.customerName || "Customer"),
              previewText: String(messageDoc.body || ""),
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else if (eventType === "admin_support_reopened") {
        if (!isSafeId(ticketId)) {
          res.status(400).json({ error: "Valid ticketId is required." });
          return;
        }
        const cleanTicketId = ticketId.trim();
        const ticketDoc = await fetchFirestoreDocument("supportTickets", cleanTicketId, authUser.idToken);
        if (!ticketDoc) {
          res.status(404).json({ error: "Support ticket could not be verified." });
          return;
        }
        if (String(ticketDoc.customerId || "") !== authUser.uid && !callerIsAdmin) {
          res.status(403).json({ error: "Not authorized to trigger reopen alert for this ticket." });
          return;
        }
        if (String(ticketDoc.status || "").toLowerCase() !== "submitted" || !ticketDoc.reopenReason) {
          res.json({ ok: true, skipped: true, reason: "Ticket is not in a reopened state." });
          return;
        }
        const rawActivity = String(ticketDoc.latestActivityAtIso || "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 18);
        void dispatchPushToAdmins({
          excludeUserIds: callerIsAdmin ? [authUser.uid] : [],
          buildPayload: (adminUserId) =>
            buildAdminSupportReopenedPayload({
              adminUserId,
              ticketId: cleanTicketId,
              ticketNumber: String(ticketDoc.ticketNumber || "Ticket"),
              orderId: String(ticketDoc.orderId || ""),
              shopId: String(ticketDoc.shopId || ""),
              customerName: String(ticketDoc.customerName || "Customer"),
              activityKey: rawActivity || "r",
            }),
        }).catch(() => []);
        dispatchedCount = 1;
      } else {
        res.status(400).json({ error: "Unsupported admin push eventType." });
        return;
      }

      res.status(202).json({
        ok: true,
        accepted: true,
        eventType,
        dispatchedCount,
        serverConfigured: getPushServerReadiness().serverConfigured,
      });
    } catch {
      res.status(500).json({ error: "Unable to process admin push notification event." });
    }
  });

  // Register Shop-Specific Paid Digital Membership Card routes
  registerMembershipRoutes(app, {
    firebaseConfig,
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    fetchPublicFirestoreDocument,
    isVerifiedAdmin,
    signVerificationToken,
    signingSecret: SIGNING_SECRET,
    roundRupees,
    normalizeUtr,
    isValidPlausibleUtr,
    makeUtrClaimDocId,
    makeHashClaimDocId,
    computeAuthoritativeShopTotal,
  });

  // Platform-wide registered customers count (strictly read-only numeric aggregate for Shop Owners)
  let cachedCustomerCount: { value: number; expiresAtMs: number } | null = null;
  app.get(
    "/api/shopkeeper/registered-customers-count",
    createRateLimiter("shopkeeper-customer-count", 40, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      try {
        const callerDoc = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        if (!callerDoc || callerDoc.isBlocked === true || callerDoc.role !== "shopkeeper") {
          res.status(403).json({ error: "Only authorized Shop Owners can access this statistic." });
          return;
        }

        const nowMs = Date.now();
        if (cachedCustomerCount && cachedCustomerCount.expiresAtMs > nowMs) {
          res.json({ ok: true, count: cachedCustomerCount.value, source: "server" });
          return;
        }

        const serverCount = await countActiveRegisteredCustomersAsServer();
        if (serverCount === null) {
          res.json({ ok: true, count: null, source: "fallback_required" });
          return;
        }

        cachedCustomerCount = { value: serverCount, expiresAtMs: nowMs + 10_000 };
        res.json({ ok: true, count: serverCount, source: "server" });
      } catch {
        res.status(500).json({ error: "Unable to retrieve registered customer count." });
      }
    }
  );

  // Register Shop-Isolated Digital Katha / Customer Credit Ledger routes
  registerKathaRoutes(app, {
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    isVerifiedAdmin,
    signVerificationToken,
    signingSecret: SIGNING_SECRET,
    roundRupees,
    normalizeUtr,
    isValidPlausibleUtr,
    makeUtrClaimDocId,
    makeHashClaimDocId,
  });

  // Register Customer Support Center routes
  registerSupportRoutes(app, {
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    isVerifiedAdmin,
  });

  // Mount Vite middleware in development, or serve static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const srcImagesDir = path.resolve(__dirname, "src/assets/images");
    app.use(
      "/src/assets/images",
      express.static(srcImagesDir, {
        index: false,
        dotfiles: "ignore",
        maxAge: "30d",
        immutable: true,
      })
    );
    app.use("/src/assets/images", (_req: Request, res: Response) => {
      res.status(404).end();
    });
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  // Global error handler
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === "entity.too.large") {
      res.status(413).json({ error: "Uploaded screenshot is too large. Maximum size is 6 MB." });
      return;
    }
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON request body." });
      return;
    }
    res.status(500).json({ error: "Unexpected server error." });
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VillageMart full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

createApp();
