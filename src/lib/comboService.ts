import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "./firebase";
import { roundRupees } from "./referralWalletService";

export interface ComboItemEntry {
  productId: string;
  name: string;
  quantity: number;
  unit?: string;
  imageUrl?: string;
  priceSnapshot?: number;
}

export interface ComboOfferDoc {
  id: string;
  shopId: string;
  shopName: string;
  title: string;
  description?: string;
  coverImageUrl?: string;
  discountPercentage: number;
  items: ComboItemEntry[];
  status: "active" | "paused";
  startDate?: string;
  endDate?: string;
  stockLimit?: number | null;
  soldCount?: number;
  totalRevenue?: number;
  createdAt?: any;
  updatedAt?: any;
}

export type EffectiveComboStatus =
  | "active"
  | "paused"
  | "scheduled"
  | "expired"
  | "out_of_stock";

export interface ComboPricingSummary {
  originalPrice: number;
  discountPercentage: number;
  discountAmount: number;
  finalPrice: number;
  savings: number;
}

export interface ResolvedComboItem extends ComboItemEntry {
  livePrice: number;
  liveStock: number;
  liveImageUrl: string;
  liveName: string;
  liveUnit: string;
  productMissing: boolean;
  insufficientStock: boolean;
}

export interface EvaluatedCombo {
  combo: ComboOfferDoc;
  effectiveStatus: EffectiveComboStatus;
  purchasable: boolean;
  shopClosed: boolean;
  shopClosedReason?: string;
  shopClosedMessage?: string;
  shopExpectedReopenAt?: string;
  maxPurchasableSets: number;
  remainingOfferStock: number | null;
  pricing: ComboPricingSummary;
  resolvedItems: ResolvedComboItem[];
  unavailableReason?: string;
}

/**
 * Exact paise-level percentage-only combo price calculation.
 * Guarantees 100% parity with server.ts `calculatePaiseComboPricing`.
 */
export function calculateComboPricing(
  items: Array<{ unitPrice: number; quantity: number }>,
  discountPercentage: number
): ComboPricingSummary {
  const safePct = Math.max(0, Math.min(90, Math.round(Number(discountPercentage || 0) * 100) / 100));
  let originalPaise = 0;
  for (const it of items) {
    const unitPaise = Math.round(Math.max(0, Number(it.unitPrice || 0)) * 100);
    const qty = Math.max(1, Math.floor(Number(it.quantity || 1)));
    originalPaise += unitPaise * qty;
  }
  const discountPaise = Math.round((originalPaise * safePct) / 100);
  const finalPaise = Math.max(0, originalPaise - discountPaise);

  return {
    originalPrice: originalPaise / 100,
    discountPercentage: safePct,
    discountAmount: discountPaise / 100,
    finalPrice: finalPaise / 100,
    savings: discountPaise / 100,
  };
}

export function parseComboDateMs(dateStr?: string, endOfDay = false): number | null {
  const clean = String(dateStr || "").trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const ms = Date.parse(endOfDay ? `${clean}T23:59:59.999Z` : `${clean}T00:00:00.000Z`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Dynamically evaluates a combo against current product prices, live inventory,
 * shopkeeper status, and optional offer start/end dates & stock limit.
 */
export function evaluateComboLive(
  combo: ComboOfferDoc,
  productMap: Record<string, any>,
  nowMs: number = Date.now(),
  shopDoc?: any
): EvaluatedCombo {
  const resolvedItems: ResolvedComboItem[] = (combo.items || []).map((ci) => {
    const liveProd = productMap[ci.productId];
    const productMissing = !liveProd || String(liveProd.shopId || "") !== String(combo.shopId || "");
    const livePrice = productMissing
      ? roundRupees(Number(ci.priceSnapshot || 0))
      : roundRupees(Number(liveProd.price || 0));
    const liveStock = productMissing ? 0 : Math.max(0, Number(liveProd.inventoryCount ?? 0));
    const reqQty = Math.max(1, Math.floor(Number(ci.quantity || 1)));
    return {
      ...ci,
      quantity: reqQty,
      liveName: productMissing ? ci.name : String(liveProd.name || ci.name),
      liveUnit: productMissing ? ci.unit || "pack" : String(liveProd.unit || ci.unit || "pack"),
      liveImageUrl: productMissing
        ? ci.imageUrl || ""
        : String(liveProd.imageUrl || ci.imageUrl || ""),
      livePrice,
      liveStock,
      productMissing,
      insufficientStock: productMissing || liveStock < reqQty,
    };
  });

  const pricing = calculateComboPricing(
    resolvedItems.map((it) => ({ unitPrice: it.livePrice, quantity: it.quantity })),
    Number(combo.discountPercentage || 0)
  );

  // Max purchasable combo sets bounded by constituent product stock & optional combo stockLimit
  let maxFromProducts = resolvedItems.length > 0 ? Infinity : 0;
  for (const it of resolvedItems) {
    if (it.productMissing || it.liveStock < it.quantity) {
      maxFromProducts = 0;
      break;
    }
    const sets = Math.floor(it.liveStock / it.quantity);
    if (sets < maxFromProducts) maxFromProducts = sets;
  }

  const stockLimit =
    combo.stockLimit === null || combo.stockLimit === undefined
      ? null
      : Math.max(0, Math.floor(Number(combo.stockLimit)));
  const soldCount = Math.max(0, Math.floor(Number(combo.soldCount || 0)));
  const remainingOfferStock = stockLimit !== null ? Math.max(0, stockLimit - soldCount) : null;

  let maxPurchasableSets = maxFromProducts === Infinity ? 0 : maxFromProducts;
  if (remainingOfferStock !== null) {
    maxPurchasableSets = Math.min(maxPurchasableSets, remainingOfferStock);
  }

  const startMs = parseComboDateMs(combo.startDate, false);
  const endMs = parseComboDateMs(combo.endDate, true);

  let effectiveStatus: EffectiveComboStatus = "active";
  let unavailableReason: string | undefined;

  if (combo.status === "paused") {
    effectiveStatus = "paused";
    unavailableReason = "Paused by shop owner";
  } else if (startMs !== null && nowMs < startMs) {
    effectiveStatus = "scheduled";
    unavailableReason = `Starts on ${formatComboDateShort(combo.startDate)}`;
  } else if (endMs !== null && nowMs > endMs) {
    effectiveStatus = "expired";
    unavailableReason = "Offer has expired";
  } else if (resolvedItems.some((it) => it.productMissing)) {
    effectiveStatus = "out_of_stock";
    unavailableReason = "An included product is no longer available";
  } else if (maxPurchasableSets <= 0) {
    effectiveStatus = "out_of_stock";
    unavailableReason =
      remainingOfferStock !== null && remainingOfferStock <= 0
        ? "Combo offer stock exhausted"
        : "One or more included items are out of stock";
  }

  const shopClosed = Boolean(shopDoc && shopDoc.isOpen === false);
  const shopClosedReason = shopClosed ? String(shopDoc?.closedReason || "").trim() : "";
  const shopClosedMessage = shopClosed ? String(shopDoc?.closedMessage || "").trim() : "";
  const shopExpectedReopenAt = shopClosed ? String(shopDoc?.expectedReopenAt || "").trim() : "";

  const finalUnavailableReason = shopClosed
    ? shopClosedMessage || "This shop is currently closed and not accepting new orders right now."
    : unavailableReason;

  return {
    combo,
    effectiveStatus,
    purchasable: !shopClosed && effectiveStatus === "active" && maxPurchasableSets > 0,
    shopClosed,
    shopClosedReason,
    shopClosedMessage,
    shopExpectedReopenAt,
    maxPurchasableSets: !shopClosed && effectiveStatus === "active" ? maxPurchasableSets : 0,
    remainingOfferStock,
    pricing,
    resolvedItems,
    unavailableReason: finalUnavailableReason,
  };
}

export function formatComboDateShort(dateStr?: string): string {
  const clean = String(dateStr || "").trim();
  if (!clean) return "";
  const ms = parseComboDateMs(clean, false);
  if (ms === null) return clean;
  try {
    return new Date(ms).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return clean;
  }
}

export function formatRupeeAmount(amount: number): string {
  const val = roundRupees(Number(amount || 0));
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.001;
  return val.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

/**
 * Safely validates and compresses a Shop Owner's uploaded combo cover image
 * into a clean JPEG data URL strictly under 140KB (Firestore & security compliant).
 */
export async function compressComboCoverImage(file: File): Promise<string> {
  const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
  if (!allowed.includes(file.type.toLowerCase())) {
    throw new Error("Please upload a JPG, PNG, or WebP image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Image size must be 5 MB or smaller.");
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = dataUrl;
  });

  const maxW = 800;
  const maxH = 600;
  let w = img.width || maxW;
  let h = img.height || maxH;
  const scale = Math.min(1, maxW / w, maxH / h);
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas image processing is unavailable.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let quality = 0.8;
  let output = canvas.toDataURL("image/jpeg", quality);
  while (output.length > 135000 && quality > 0.35) {
    quality -= 0.1;
    output = canvas.toDataURL("image/jpeg", quality);
  }
  if (output.length > 145000) {
    throw new Error("Compressed image is still too large. Please choose a smaller photo.");
  }
  return output;
}

/**
 * Calls server-authoritative POST /api/shopkeeper/combos/validate before saving to Firestore.
 */
export async function validateShopkeeperComboApi(params: {
  user: User;
  comboId?: string;
  shopId: string;
  shopName: string;
  title: string;
  description: string;
  coverImageUrl: string;
  discountPercentage: number;
  status: "active" | "paused";
  startDate: string;
  endDate: string;
  stockLimit: number | null;
  items: Array<{ productId: string; quantity: number }>;
}): Promise<{
  combo: Omit<ComboOfferDoc, "id" | "soldCount" | "totalRevenue" | "createdAt" | "updatedAt">;
  pricing: ComboPricingSummary;
}> {
  const idToken = await params.user.getIdToken();
  const resp = await fetch("/api/shopkeeper/combos/validate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      "X-Requested-With": "VillageMart",
    },
    body: JSON.stringify({
      comboId: params.comboId || "",
      shopId: params.shopId,
      shopName: params.shopName,
      title: params.title,
      description: params.description,
      coverImageUrl: params.coverImageUrl,
      discountPercentage: params.discountPercentage,
      status: params.status,
      startDate: params.startDate,
      endDate: params.endDate,
      stockLimit: params.stockLimit,
      items: params.items,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Combo validation failed on server.");
  }
  return { combo: data.combo, pricing: data.pricing };
}

/**
 * Builds a single grouped cart entry for a combo offer.
 */
export function buildComboCartEntry(evaluated: EvaluatedCombo, quantity = 1) {
  const { combo, pricing, resolvedItems, maxPurchasableSets } = evaluated;
  return {
    id: `combo_${combo.id}`,
    itemType: "combo" as const,
    comboId: combo.id,
    shopId: combo.shopId,
    shopName: combo.shopName || "Village Shop",
    name: combo.title,
    description: combo.description || "",
    category: "Combo Offer",
    imageUrl: combo.coverImageUrl || resolvedItems[0]?.liveImageUrl || "",
    price: pricing.finalPrice,
    originalPrice: pricing.originalPrice,
    discountPercentage: pricing.discountPercentage,
    discountAmount: pricing.discountAmount,
    savings: pricing.savings,
    unit: `${resolvedItems.length} items combo`,
    inventoryCount: Math.max(1, maxPurchasableSets),
    quantity: Math.max(1, quantity),
    comboItems: resolvedItems.map((it) => ({
      productId: it.productId,
      name: it.liveName,
      quantity: it.quantity,
      unit: it.liveUnit,
      unitPrice: it.livePrice,
      imageUrl: it.liveImageUrl,
    })),
  };
}

/**
 * Atomic transaction-safe checkout:
 * In ONE Firestore `runTransaction`, validates & deducts live product inventory (for both
 * normal items AND every constituent product inside combo packs), increments combo sales &
 * revenue, debits Smart Wallet + writes immutable walletTransactions entry (if wallet used),
 * and creates the order with immutable historical combo price/discount snapshots.
 */
export async function createOrderWithAtomicCheckout(params: {
  user: User;
  customerName: string;
  orderPayload: Record<string, any>;
  walletAmountUsed: number;
  shopId: string;
  shopName: string;
  stockDeductions: Array<{ productId: string; quantity: number; name: string }>;
  comboSalesIncrements: Array<{ comboId: string; quantity: number; revenue: number; title: string }>;
  membershipSnapshot?: {
    cardId: string;
    membershipNumber: string;
    eligibleSubtotal: number;
    discountAmount: number;
    netShopTotal: number;
  } | null;
  deterministicOrderId?: string;
}): Promise<{ orderId: string; walletTransactionId: string; balanceAfter: number }> {
  const walletAmt = Math.max(0, roundRupees(params.walletAmountUsed));

  const orderRef = params.deterministicOrderId
    ? doc(db, "orders", params.deterministicOrderId)
    : doc(collection(db, "orders"));

  const walletRef = doc(db, "wallets", params.user.uid);
  const walletTxDocId = `debit_order_${orderRef.id}`;
  const walletTxRef = doc(db, "walletTransactions", walletTxDocId);

  // Aggregate unique product stock deductions so each product doc is read & updated once
  const aggregatedProducts = new Map<string, { quantity: number; name: string }>();
  for (const d of params.stockDeductions) {
    const pid = String(d.productId || "").trim();
    const qty = Math.floor(Number(d.quantity || 0));
    if (!pid || qty <= 0) continue;
    const prev = aggregatedProducts.get(pid);
    aggregatedProducts.set(pid, {
      quantity: (prev?.quantity || 0) + qty,
      name: d.name || prev?.name || "Product",
    });
  }

  // Aggregate unique combo increments
  const aggregatedCombos = new Map<string, { quantity: number; revenue: number; title: string }>();
  for (const c of params.comboSalesIncrements) {
    const cid = String(c.comboId || "").trim();
    const qty = Math.floor(Number(c.quantity || 0));
    const rev = roundRupees(Number(c.revenue || 0));
    if (!cid || qty <= 0) continue;
    const prev = aggregatedCombos.get(cid);
    aggregatedCombos.set(cid, {
      quantity: (prev?.quantity || 0) + qty,
      revenue: roundRupees((prev?.revenue || 0) + rev),
      title: c.title || prev?.title || "Combo Offer",
    });
  }

  const productEntries = Array.from(aggregatedProducts.entries());
  const comboEntries = Array.from(aggregatedCombos.entries());

  return runTransaction(db, async (tx) => {
    // 1. ALL READS FIRST (Firestore transaction requirement)
    const existingOrderSnap = await tx.get(orderRef);
    if (existingOrderSnap.exists()) {
      // Idempotent duplicate submit guard — never deduct stock or wallet twice!
      const existingData = existingOrderSnap.data();
      return {
        orderId: orderRef.id,
        walletTransactionId: String(existingData.walletTransactionId || ""),
        balanceAfter: 0,
      };
    }

    const shopRef = doc(db, "shops", params.shopId);
    const shopSnap = await tx.get(shopRef);

    const walletSnap = walletAmt > 0 ? await tx.get(walletRef) : null;
    const existingWalletTxSnap = walletAmt > 0 ? await tx.get(walletTxRef) : null;

    const productSnaps = await Promise.all(
      productEntries.map(([pid]) => tx.get(doc(db, "products", pid)))
    );
    const comboSnaps = await Promise.all(
      comboEntries.map(([cid]) => tx.get(doc(db, "combos", cid)))
    );

    const memSnap = params.membershipSnapshot;
    const shouldApplyMembership = Boolean(
      memSnap && memSnap.cardId && roundRupees(memSnap.discountAmount) > 0
    );
    const memCardRef = shouldApplyMembership
      ? doc(db, "membershipCards", memSnap!.cardId)
      : null;
    const memCardSnap = memCardRef ? await tx.get(memCardRef) : null;

    // 2. VALIDATIONS
    if (shopSnap.exists() && shopSnap.data()?.isOpen === false) {
      const closedName = String(shopSnap.data()?.name || params.shopName || "This shop");
      throw new Error(
        `${closedName} is currently CLOSED and not accepting new orders right now.`
      );
    }

    let walletTransactionId = "";
    let balanceAfter = 0;
    let prevWalletData: Record<string, any> | null = null;

    if (walletAmt > 0) {
      if (!walletSnap || !walletSnap.exists()) {
        throw new Error("Smart Wallet balance could not be verified.");
      }
      prevWalletData = walletSnap.data();
      const currentBal = roundRupees(Number(prevWalletData.balance || 0));
      if (walletAmt > currentBal + 0.001) {
        throw new Error(
          `Insufficient wallet balance. Available ₹${currentBal}, requested ₹${walletAmt}.`
        );
      }
      if (existingWalletTxSnap && existingWalletTxSnap.exists()) {
        throw new Error("This order wallet payment was already processed.");
      }
      balanceAfter = roundRupees(Math.max(0, currentBal - walletAmt));
      walletTransactionId = `VM-WAL-ORD-${orderRef.id.slice(-8).toUpperCase()}`;
    }

    const productUpdates: Array<{ ref: ReturnType<typeof doc>; nextStock: number }> = [];
    for (let i = 0; i < productEntries.length; i++) {
      const [pid, req] = productEntries[i];
      const snap = productSnaps[i];
      if (!snap.exists()) {
        throw new Error(`"${req.name}" is no longer available in this shop.`);
      }
      const pData = snap.data();
      if (String(pData.shopId || "") !== params.shopId) {
        throw new Error(`"${req.name}" does not belong to ${params.shopName}.`);
      }
      const currentStock = Number(pData.inventoryCount ?? 0);
      if (currentStock < req.quantity) {
        throw new Error(
          currentStock <= 0
            ? `"${req.name}" is out of stock.`
            : `Only ${currentStock} unit(s) of "${req.name}" left in stock (needed ${req.quantity}).`
        );
      }
      productUpdates.push({
        ref: doc(db, "products", pid),
        nextStock: Math.max(0, currentStock - req.quantity),
      });
    }

    const nowMs = Date.now();
    const comboUpdates: Array<{
      ref: ReturnType<typeof doc>;
      nextSold: number;
      nextRevenue: number;
    }> = [];
    for (let i = 0; i < comboEntries.length; i++) {
      const [cid, req] = comboEntries[i];
      const snap = comboSnaps[i];
      if (!snap.exists()) {
        throw new Error(`Combo "${req.title}" is no longer available.`);
      }
      const cData = snap.data();
      if (String(cData.shopId || "") !== params.shopId || cData.status !== "active") {
        throw new Error(`Combo "${req.title}" is no longer active.`);
      }
      const startMs = parseComboDateMs(cData.startDate, false);
      const endMs = parseComboDateMs(cData.endDate, true);
      if ((startMs !== null && nowMs < startMs) || (endMs !== null && nowMs > endMs)) {
        throw new Error(`Combo "${req.title}" is outside its valid offer dates.`);
      }
      const currentSold = Math.max(0, Math.floor(Number(cData.soldCount || 0)));
      const stockLimit = cData.stockLimit == null ? null : Number(cData.stockLimit);
      if (stockLimit !== null && currentSold + req.quantity > stockLimit) {
        throw new Error(`Combo "${req.title}" does not have enough offer stock left.`);
      }
      const currentRev = Math.max(0, roundRupees(Number(cData.totalRevenue || 0)));
      comboUpdates.push({
        ref: doc(db, "combos", cid),
        nextSold: currentSold + req.quantity,
        nextRevenue: roundRupees(currentRev + req.revenue),
      });
    }

    let validMemCardData: Record<string, any> | null = null;
    if (shouldApplyMembership && memSnap) {
      if (!memCardSnap || !memCardSnap.exists()) {
        throw new Error("Your shop membership card could not be verified.");
      }
      const mc = memCardSnap.data();
      if (
        String(mc.customerId || "") !== params.user.uid ||
        String(mc.shopId || "") !== params.shopId ||
        mc.status !== "active" ||
        Number(mc.expiresAtMs || 0) <= nowMs
      ) {
        throw new Error("Your shop membership card is expired or not valid for this shop.");
      }
      validMemCardData = mc;
    }

    // 3. ALL WRITES ATOMICALLY
    for (const pu of productUpdates) {
      tx.update(pu.ref, {
        inventoryCount: pu.nextStock,
        updatedAt: serverTimestamp(),
      });
    }

    for (const cu of comboUpdates) {
      tx.update(cu.ref, {
        soldCount: cu.nextSold,
        totalRevenue: cu.nextRevenue,
        updatedAt: serverTimestamp(),
      });
    }

    if (walletAmt > 0 && prevWalletData) {
      const prevDebits = roundRupees(Number(prevWalletData.totalDebits || 0));
      tx.update(walletRef, {
        balance: balanceAfter,
        totalDebits: roundRupees(prevDebits + walletAmt),
        updatedAt: serverTimestamp(),
      });

      tx.set(walletTxRef, {
        transactionId: walletTransactionId,
        referenceId: `ORD-${orderRef.id.slice(-6).toUpperCase()}`,
        customerId: params.user.uid,
        customerName: String(params.customerName || "Customer").slice(0, 120),
        type: "debit",
        source: "order_payment",
        amount: walletAmt,
        balanceAfter,
        description: `Paid towards order #${orderRef.id.slice(-6).toUpperCase()} at ${params.shopName}`,
        orderId: orderRef.id,
        shopId: params.shopId,
        referralId: "",
        status: "completed",
        actorId: params.user.uid,
        actorRole: "customer",
        reason: "Customer checkout wallet payment",
        createdAt: serverTimestamp(),
      });
    }

    if (shouldApplyMembership && memSnap && memCardRef && validMemCardData) {
      const memDisc = roundRupees(memSnap.discountAmount);
      tx.update(memCardRef, {
        usageCount: Number(validMemCardData.usageCount || 0) + 1,
        totalDiscountSaved: roundRupees(Number(validMemCardData.totalDiscountSaved || 0) + memDisc),
        lastUsedOrderId: orderRef.id,
        updatedAt: serverTimestamp(),
      });

      const snapRef = doc(db, "membershipDiscountSnapshots", orderRef.id);
      tx.set(snapRef, {
        orderId: orderRef.id,
        shopId: params.shopId,
        shopName: String(params.shopName || "Village Shop").slice(0, 140),
        customerId: params.user.uid,
        cardId: memSnap.cardId,
        membershipNumber: String(validMemCardData.membershipNumber || memSnap.membershipNumber || "").slice(0, 64),
        discountPercent: 2,
        eligibleSubtotal: roundRupees(memSnap.eligibleSubtotal),
        discountAmount: memDisc,
        netShopTotal: roundRupees(memSnap.netShopTotal),
        createdAt: serverTimestamp(),
      });
    }

    tx.set(orderRef, {
      ...params.orderPayload,
      ...(shouldApplyMembership && memSnap && validMemCardData
        ? {
            membershipCardId: memSnap.cardId,
            membershipNumber: String(
              validMemCardData.membershipNumber || memSnap.membershipNumber || ""
            ).slice(0, 64),
            membershipDiscountPercent: 2,
            membershipDiscountAmount: roundRupees(memSnap.discountAmount),
            membershipOriginalTotal: roundRupees(memSnap.eligibleSubtotal),
          }
        : {}),
      walletAmountUsed: walletAmt,
      walletTransactionId,
      referralProcessed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { orderId: orderRef.id, walletTransactionId, balanceAfter };
  });
}
