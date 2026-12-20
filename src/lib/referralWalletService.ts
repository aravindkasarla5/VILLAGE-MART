import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  collection,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db, sendNotification } from "./firebase";
import { triggerCustomerPushEvent } from "./pushNotificationService";

export interface ReferralProgramConfig {
  shopId: string;
  shopName: string;
  enabled: boolean;
  referrerReward: number;
  newCustomerReward: number;
  minOrderAmount: number;
  updatedBy?: string;
  updatedAt?: any;
}

export interface ValidatedReferralCodeResult {
  valid: boolean;
  code?: string;
  referrerId?: string;
  referrerName?: string;
  shopProgram?: ReferralProgramConfig | null;
  error?: string;
}

export interface CheckoutCartLineInput {
  itemType?: "product" | "combo";
  productId?: string;
  comboId?: string;
  quantity: number;
}

export interface WalletCheckoutPreparation {
  ok: boolean;
  grandTotal: number;
  availableBalance: number;
  walletAmountUsed: number;
  remainingPayable: number;
  fullyCoveredByWallet: boolean;
  perShopSplit: Record<
    string,
    {
      totalAmount: number;
      walletAmountUsed: number;
      remainingPayable: number;
      comboOriginalTotal?: number;
      comboDiscountTotal?: number;
      comboSnapshots?: any[];
      membershipOriginalTotal?: number;
      membershipDiscountAmount?: number;
      membershipCardId?: string;
      membershipNumber?: string;
    }
  >;
  checkoutSignature: string;
}

export function roundRupees(val: number): number {
  return Math.round(Number(val || 0) * 100) / 100;
}

export function normalizeReferralCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function generateDeterministicCodeFromUid(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  let hash = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = Math.abs(hash).toString(36).toUpperCase().padStart(4, "0").slice(0, 4);
  const head = (clean.slice(0, 4) || "MART").padEnd(4, "X");
  return `VM${head}${suffix}`.slice(0, 10);
}

/**
 * Ensures a customer has an immutable unique referral code registered in both
 * `users/{uid}` and the public non-PII `referralCodes/{code}` lookup collection.
 */
export async function ensureCustomerReferralCode(
  user: User,
  profile?: Record<string, any> | null
): Promise<string> {
  const existingCode = normalizeReferralCode(profile?.referralCode || "");
  if (existingCode && existingCode.length >= 4) {
    // Ensure public registry doc exists too
    try {
      const codeRef = doc(db, "referralCodes", existingCode);
      const codeSnap = await getDoc(codeRef);
      if (!codeSnap.exists()) {
        await setDoc(codeRef, {
          code: existingCode,
          ownerUid: user.uid,
          ownerName: String(profile?.name || user.displayName || "VillageMart Member").slice(0, 120),
          active: true,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if already exists
    }
    return existingCode;
  }

  const candidate = generateDeterministicCodeFromUid(user.uid);
  const displayName = String(
    profile?.name || user.displayName || user.email?.split("@")[0] || "VillageMart Member"
  ).slice(0, 120);

  const codeRef = doc(db, "referralCodes", candidate);
  const existing = await getDoc(codeRef);
  let finalCode = candidate;
  if (existing.exists() && existing.data()?.ownerUid !== user.uid) {
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    finalCode = `VM${user.uid.slice(0, 4).toUpperCase()}${rand}`.replace(/[^A-Z0-9]/g, "");
  }

  const finalRef = doc(db, "referralCodes", finalCode);
  const finalSnap = await getDoc(finalRef);
  if (!finalSnap.exists()) {
    await setDoc(finalRef, {
      code: finalCode,
      ownerUid: user.uid,
      ownerName: displayName,
      active: true,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await updateDoc(doc(db, "users", user.uid), {
      referralCode: finalCode,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // User doc might already have referralCode locked
  }

  return finalCode;
}

/**
 * Idempotently creates a zero-balance wallet document if the customer does not have one yet.
 * Never overwrites an existing balance.
 */
export async function ensureCustomerWallet(
  user: User,
  profile?: Record<string, any> | null
): Promise<void> {
  const walletRef = doc(db, "wallets", user.uid);
  const snap = await getDoc(walletRef);
  if (snap.exists()) return;
  await setDoc(walletRef, {
    userId: user.uid,
    userName: String(
      profile?.name || user.displayName || user.email?.split("@")[0] || "Customer"
    ).slice(0, 120),
    balance: 0,
    totalCredits: 0,
    totalDebits: 0,
    referralEarnings: 0,
    otherRewards: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Calls server-side rate-limited endpoint to validate a referral code (no PII exposed).
 */
export async function validateReferralCodeApi(
  code: string,
  shopId?: string,
  currentUid?: string
): Promise<ValidatedReferralCodeResult> {
  const clean = normalizeReferralCode(code);
  if (!clean) {
    return { valid: false, error: "Please enter a referral code." };
  }
  try {
    const resp = await fetch("/api/referrals/validate-code", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "VillageMart",
      },
      body: JSON.stringify({
        code: clean,
        shopId: shopId || undefined,
        currentUid: currentUid || undefined,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data?.valid) {
      return {
        valid: false,
        error: data?.error || "Referral code is invalid or inactive.",
      };
    }
    return {
      valid: true,
      code: data.code,
      referrerId: data.referrerId,
      referrerName: data.referrerName,
      shopProgram: data.shopProgram || null,
    };
  } catch {
    return { valid: false, error: "Unable to verify referral code right now." };
  }
}

/**
 * Records immutable referral attribution on new customer registration.
 * Zero wallet reward is credited at registration — rewards only unlock on verified delivery!
 */
export async function applyReferralOnSignup(params: {
  newUser: User;
  newUserName: string;
  referralCode: string;
  shopId?: string;
}): Promise<{ applied: boolean; reason?: string }> {
  const cleanCode = normalizeReferralCode(params.referralCode);
  if (!cleanCode) return { applied: false, reason: "No referral code provided." };

  const validation = await validateReferralCodeApi(cleanCode, params.shopId, params.newUser.uid);
  if (!validation.valid || !validation.referrerId) {
    return { applied: false, reason: validation.error || "Invalid referral code." };
  }

  if (validation.referrerId === params.newUser.uid) {
    return { applied: false, reason: "Self-referral is not allowed." };
  }

  // Deterministic doc ID = referredUserId guarantees a customer can NEVER be attributed twice
  const referralRef = doc(db, "referrals", params.newUser.uid);
  const existing = await getDoc(referralRef);
  if (existing.exists()) {
    return { applied: false, reason: "Referral attribution already exists for this account." };
  }

  const prog = validation.shopProgram;
  const shopId = prog?.enabled && prog.shopId ? prog.shopId : params.shopId || "any";
  const shopName = prog?.shopName || (shopId === "any" ? "Any Participating Shop" : "Village Shop");
  const referrerRewardSnapshot = prog?.enabled ? roundRupees(prog.referrerReward) : 0;
  const newCustomerRewardSnapshot = prog?.enabled ? roundRupees(prog.newCustomerReward) : 0;

  await setDoc(referralRef, {
    referralId: params.newUser.uid,
    referrerId: validation.referrerId,
    referrerName: String(validation.referrerName || "VillageMart Member").slice(0, 120),
    referredUserId: params.newUser.uid,
    referredUserName: String(params.newUserName || "New Customer").slice(0, 120),
    referralCode: cleanCode,
    shopId,
    shopName,
    referrerRewardSnapshot,
    newCustomerRewardSnapshot,
    status: "pending",
    qualifyingOrderId: "",
    orderDeliveryStatus: "awaiting_order",
    suspiciousFlag: false,
    suspiciousReason: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Lock attribution on user profile
  try {
    await updateDoc(doc(db, "users", params.newUser.uid), {
      referredBy: validation.referrerId,
      referredByCode: cleanCode,
      referredShopId: shopId,
      referralLocked: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if already written
  }

  // Notify referrer that their friend joined (reward pending delivery)
  try {
    await sendNotification({
      userId: validation.referrerId,
      title: "New Referral Signup",
      message: `${params.newUserName || "A friend"} joined VillageMart using your referral code ${cleanCode}! Rewards will credit to both wallets once their first qualifying order is delivered.`,
      type: "system",
    });
  } catch {
    // Non-fatal
  }

  return { applied: true };
}

/**
 * When a referred customer places their first order, bind that order ID & shop reward snapshot
 * onto their pending referral record (still `status: "pending"` — zero credit until delivered!).
 */
export async function bindFirstOrderToReferral(params: {
  customerId: string;
  orderId: string;
  shopId: string;
  shopName: string;
}): Promise<void> {
  try {
    const refDocRef = doc(db, "referrals", params.customerId);
    const refSnap = await getDoc(refDocRef);
    if (!refSnap.exists()) return;
    const data = refSnap.data();
    if (data.status !== "pending") return;
    if (data.qualifyingOrderId) return; // Already bound to first order
    if (data.shopId && data.shopId !== "any" && data.shopId !== params.shopId) return;

    let referrerRewardSnapshot = roundRupees(Number(data.referrerRewardSnapshot || 0));
    let newCustomerRewardSnapshot = roundRupees(Number(data.newCustomerRewardSnapshot || 0));

    if (referrerRewardSnapshot <= 0 && newCustomerRewardSnapshot <= 0) {
      const progSnap = await getDoc(doc(db, "referralPrograms", params.shopId));
      if (progSnap.exists() && progSnap.data()?.enabled) {
        referrerRewardSnapshot = roundRupees(Number(progSnap.data()?.referrerReward || 0));
        newCustomerRewardSnapshot = roundRupees(Number(progSnap.data()?.newCustomerReward || 0));
      }
    }

    await updateDoc(refDocRef, {
      shopId: params.shopId,
      shopName: String(params.shopName || "Village Shop").slice(0, 140),
      qualifyingOrderId: params.orderId,
      orderDeliveryStatus: "pending",
      referrerRewardSnapshot,
      newCustomerRewardSnapshot,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal — delivery handler can still evaluate
  }
}

/**
 * Calls server-side authoritative endpoint to verify live prices and compute exact wallet split.
 */
export async function prepareWalletCheckoutApi(params: {
  user: User;
  shopItemsByShop: Record<string, CheckoutCartLineInput[]>;
  useWallet: boolean;
  requestedWalletAmount?: number;
  idempotencyKey?: string;
}): Promise<WalletCheckoutPreparation> {
  const idToken = await params.user.getIdToken();
  const resp = await fetch("/api/wallet/prepare-checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      "X-Requested-With": "VillageMart",
    },
    body: JSON.stringify({
      shopItemsByShop: params.shopItemsByShop,
      useWallet: params.useWallet,
      requestedWalletAmount: params.requestedWalletAmount,
      idempotencyKey: params.idempotencyKey,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Could not prepare wallet checkout.");
  }
  return data as WalletCheckoutPreparation;
}

/**
 * Atomically creates an order AND debits the customer's wallet (if walletAmountUsed > 0)
 * inside a SINGLE Firestore transaction.
 * Guarantees:
 *  - Zero wallet debit if order creation fails
 *  - Never negative balance (even under concurrent tabs)
 *  - Deterministic walletTransactions doc ID prevents double deductions
 */
export async function createOrderWithAtomicWalletDebit(params: {
  user: User;
  customerName: string;
  orderPayload: Record<string, any>;
  walletAmountUsed: number;
  shopId: string;
  shopName: string;
}): Promise<{ orderId: string; walletTransactionId: string; balanceAfter: number | null }> {
  const orderRef = doc(collection(db, "orders"));
  const walletAmt = roundRupees(Math.max(0, params.walletAmountUsed));
  const walletTxDocId = `debit_order_${orderRef.id}`;

  const result = await runTransaction(db, async (tx) => {
    let balanceAfter: number | null = null;
    let walletTransactionId = "";

    if (walletAmt > 0) {
      const walletRef = doc(db, "wallets", params.user.uid);
      const txRef = doc(db, "walletTransactions", walletTxDocId);
      const [walletSnap, existingTxSnap] = await Promise.all([tx.get(walletRef), tx.get(txRef)]);

      if (existingTxSnap.exists()) {
        throw new Error("Duplicate wallet deduction prevented for this order.");
      }
      if (!walletSnap.exists()) {
        throw new Error("Smart Wallet not found. Please refresh checkout.");
      }

      const wData = walletSnap.data();
      const currentBalance = roundRupees(Number(wData.balance || 0));
      if (currentBalance < walletAmt) {
        throw new Error(
          `Insufficient Smart Wallet balance (available ₹${currentBalance}, requested ₹${walletAmt}).`
        );
      }

      const nextBalance = roundRupees(currentBalance - walletAmt);
      const nextTotalDebits = roundRupees(Number(wData.totalDebits || 0) + walletAmt);
      balanceAfter = nextBalance;
      walletTransactionId = `VM-WDR-${orderRef.id.slice(-8).toUpperCase()}`;

      tx.update(walletRef, {
        balance: nextBalance,
        totalDebits: nextTotalDebits,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        transactionId: walletTransactionId,
        referenceId: `ORD-${orderRef.id.slice(-6).toUpperCase()}`,
        customerId: params.user.uid,
        customerName: String(params.customerName || "Customer").slice(0, 120),
        type: "debit",
        source: "order_payment",
        amount: walletAmt,
        balanceAfter: nextBalance,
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

    tx.set(orderRef, {
      ...params.orderPayload,
      walletAmountUsed: walletAmt,
      walletTransactionId,
      referralProcessed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { orderId: orderRef.id, walletTransactionId, balanceAfter };
  });

  return result;
}

/**
 * Triggered ONLY when a Shopkeeper or Admin marks a qualifying order as `delivered`.
 * First validates strictly on backend `/api/referrals/process-delivery`, then runs an atomic
 * Firestore transaction crediting BOTH Referrer and Referred Customer wallets with deterministic
 * transaction IDs so double-crediting is mathematically impossible.
 */
export async function processReferralRewardOnDelivery(params: {
  orderId: string;
  actorUser: User;
  actorRole: "shopkeeper" | "admin";
}): Promise<{ rewarded: boolean; message: string; referrerReward?: number; newCustomerReward?: number }> {
  try {
    const idToken = await params.actorUser.getIdToken();
    const resp = await fetch("/api/referrals/process-delivery", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
        "X-Requested-With": "VillageMart",
      },
      body: JSON.stringify({ orderId: params.orderId }),
    });
    const evalData = await resp.json();
    if (!resp.ok || !evalData?.ok) {
      return { rewarded: false, message: evalData?.error || "Referral evaluation skipped." };
    }
    if (!evalData.eligible) {
      return { rewarded: false, message: evalData.reason || "Order not eligible for referral reward." };
    }

    const referralId = String(evalData.referralId);
    const referrerId = String(evalData.referrerId);
    const referredUserId = String(evalData.referredUserId);
    const referrerName = String(evalData.referrerName || "Referrer");
    const referredUserName = String(evalData.referredUserName || "Customer");
    const shopId = String(evalData.shopId);
    const shopName = String(evalData.shopName || "Village Shop");
    const referrerReward = roundRupees(Number(evalData.referrerReward || 0));
    const newCustomerReward = roundRupees(Number(evalData.newCustomerReward || 0));

    const referrerTxDocId = `ref_referrer_${referralId}`;
    const newUserTxDocId = `ref_newuser_${referralId}`;

    const didCredit = await runTransaction(db, async (tx) => {
      const refDocRef = doc(db, "referrals", referralId);
      const orderRef = doc(db, "orders", params.orderId);
      const referrerWalletRef = doc(db, "wallets", referrerId);
      const referredWalletRef = doc(db, "wallets", referredUserId);
      const referrerTxRef = doc(db, "walletTransactions", referrerTxDocId);
      const newUserTxRef = doc(db, "walletTransactions", newUserTxDocId);

      const [
        refSnap,
        referrerWalletSnap,
        referredWalletSnap,
        existingRefTx,
        existingNewTx,
      ] = await Promise.all([
        tx.get(refDocRef),
        tx.get(referrerWalletRef),
        tx.get(referredWalletRef),
        tx.get(referrerTxRef),
        tx.get(newUserTxRef),
      ]);

      if (!refSnap.exists()) return false;
      const rData = refSnap.data();
      if (rData.status === "rewarded" || existingRefTx.exists() || existingNewTx.exists()) {
        return false; // Idempotent guard — never double-credit!
      }

      // 1. Credit Referrer Wallet
      if (referrerReward > 0) {
        const prevBal = referrerWalletSnap.exists()
          ? roundRupees(Number(referrerWalletSnap.data().balance || 0))
          : 0;
        const prevCredits = referrerWalletSnap.exists()
          ? roundRupees(Number(referrerWalletSnap.data().totalCredits || 0))
          : 0;
        const prevDebits = referrerWalletSnap.exists()
          ? roundRupees(Number(referrerWalletSnap.data().totalDebits || 0))
          : 0;
        const prevRefEarn = referrerWalletSnap.exists()
          ? roundRupees(Number(referrerWalletSnap.data().referralEarnings || 0))
          : 0;
        const prevOther = referrerWalletSnap.exists()
          ? roundRupees(Number(referrerWalletSnap.data().otherRewards || 0))
          : 0;

        const nextBal = roundRupees(prevBal + referrerReward);
        const nextCredits = roundRupees(prevCredits + referrerReward);
        const nextRefEarn = roundRupees(prevRefEarn + referrerReward);

        if (referrerWalletSnap.exists()) {
          tx.update(referrerWalletRef, {
            balance: nextBal,
            totalCredits: nextCredits,
            referralEarnings: nextRefEarn,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(referrerWalletRef, {
            userId: referrerId,
            userName: referrerName.slice(0, 120),
            balance: nextBal,
            totalCredits: nextCredits,
            totalDebits: prevDebits,
            referralEarnings: nextRefEarn,
            otherRewards: prevOther,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(referrerTxRef, {
          transactionId: `VM-REF-${params.orderId.slice(-6).toUpperCase()}-R`,
          referenceId: `REF-${referralId.slice(0, 8).toUpperCase()}`,
          customerId: referrerId,
          customerName: referrerName.slice(0, 120),
          type: "credit",
          source: "referral_referrer",
          amount: referrerReward,
          balanceAfter: nextBal,
          description: `Referral reward earned after ${referredUserName}'s delivered order at ${shopName}`,
          orderId: params.orderId,
          shopId,
          referralId,
          status: "completed",
          actorId: params.actorUser.uid,
          actorRole: params.actorRole,
          reason: "Verified first-order delivery referral reward (referrer)",
          createdAt: serverTimestamp(),
        });
      }

      // 2. Credit New Referred Customer Wallet
      if (newCustomerReward > 0) {
        const prevBal = referredWalletSnap.exists()
          ? roundRupees(Number(referredWalletSnap.data().balance || 0))
          : 0;
        const prevCredits = referredWalletSnap.exists()
          ? roundRupees(Number(referredWalletSnap.data().totalCredits || 0))
          : 0;
        const prevDebits = referredWalletSnap.exists()
          ? roundRupees(Number(referredWalletSnap.data().totalDebits || 0))
          : 0;
        const prevRefEarn = referredWalletSnap.exists()
          ? roundRupees(Number(referredWalletSnap.data().referralEarnings || 0))
          : 0;
        const prevOther = referredWalletSnap.exists()
          ? roundRupees(Number(referredWalletSnap.data().otherRewards || 0))
          : 0;

        const nextBal = roundRupees(prevBal + newCustomerReward);
        const nextCredits = roundRupees(prevCredits + newCustomerReward);
        const nextRefEarn = roundRupees(prevRefEarn + newCustomerReward);

        if (referredWalletSnap.exists()) {
          tx.update(referredWalletRef, {
            balance: nextBal,
            totalCredits: nextCredits,
            referralEarnings: nextRefEarn,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(referredWalletRef, {
            userId: referredUserId,
            userName: referredUserName.slice(0, 120),
            balance: nextBal,
            totalCredits: nextCredits,
            totalDebits: prevDebits,
            referralEarnings: nextRefEarn,
            otherRewards: prevOther,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(newUserTxRef, {
          transactionId: `VM-REF-${params.orderId.slice(-6).toUpperCase()}-N`,
          referenceId: `REF-${referralId.slice(0, 8).toUpperCase()}`,
          customerId: referredUserId,
          customerName: referredUserName.slice(0, 120),
          type: "credit",
          source: "referral_new_customer",
          amount: newCustomerReward,
          balanceAfter: nextBal,
          description: `Welcome referral bonus unlocked after your delivered order at ${shopName}`,
          orderId: params.orderId,
          shopId,
          referralId,
          status: "completed",
          actorId: params.actorUser.uid,
          actorRole: params.actorRole,
          reason: "Verified first-order delivery referral reward (new customer)",
          createdAt: serverTimestamp(),
        });
      }

      // 3. Mark Referral as Rewarded & Order as Processed
      tx.update(refDocRef, {
        shopId,
        shopName: shopName.slice(0, 140),
        qualifyingOrderId: params.orderId,
        orderDeliveryStatus: "delivered",
        referrerRewardSnapshot: referrerReward,
        newCustomerRewardSnapshot: newCustomerReward,
        status: "rewarded",
        rewardedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(orderRef, {
        referralProcessed: true,
        referralId,
        updatedAt: serverTimestamp(),
      });

      return true;
    });

    if (!didCredit) {
      return { rewarded: false, message: "Referral reward was already credited." };
    }

    // Send notifications + audit log
    await Promise.allSettled([
      referrerReward > 0
        ? sendNotification({
            userId: referrerId,
            title: "Referral Reward Credited!",
            message: `₹${referrerReward} referral reward has been credited to your Smart Wallet! Your referred friend's order at ${shopName} was delivered.`,
            type: "payment",
            orderId: params.orderId,
          })
        : Promise.resolve(),
      newCustomerReward > 0
        ? sendNotification({
            userId: referredUserId,
            title: "Welcome Bonus Credited!",
            message: `₹${newCustomerReward} welcome referral reward has been credited to your Smart Wallet after your delivered order at ${shopName}!`,
            type: "payment",
            orderId: params.orderId,
          })
        : Promise.resolve(),
      addDoc(collection(db, "auditLogs"), {
        actorId: params.actorUser.uid,
        actorRole: params.actorRole,
        actorEmail: params.actorUser.email || "",
        action: "referral_reward_credited",
        targetType: "referral",
        targetId: referralId,
        shopId,
        amount: roundRupees(referrerReward + newCustomerReward),
        reason: `Order #${params.orderId.slice(-6).toUpperCase()} verified delivered — Referrer +₹${referrerReward}, New Customer +₹${newCustomerReward}`,
        metadata: JSON.stringify({ orderId: params.orderId, referrerId, referredUserId }),
        createdAt: serverTimestamp(),
      }),
    ]);

    if (referrerReward > 0 || newCustomerReward > 0) {
      triggerCustomerPushEvent(params.actorUser, {
        eventType: "referral_reward_credited",
        referralId,
      });
    }

    return {
      rewarded: true,
      message: `Referral rewards credited (+₹${referrerReward} referrer, +₹${newCustomerReward} new customer).`,
      referrerReward,
      newCustomerReward,
    };
  } catch (err: any) {
    return {
      rewarded: false,
      message: err?.message || "Could not process referral reward.",
    };
  }
}

/**
 * Atomically refunds wallet portion of a cancelled/rejected order back to the customer's wallet.
 * Deterministic doc ID `refund_order_{orderId}` prevents duplicate refunds!
 */
export async function refundWalletForOrder(params: {
  order: any;
  reason: string;
  actorUser: User;
  actorRole: "shopkeeper" | "admin";
}): Promise<{ refunded: boolean; amount: number }> {
  const walletAmt = roundRupees(Number(params.order?.walletAmountUsed || 0));
  if (walletAmt <= 0 || !params.order?.id || !params.order?.customerId) {
    return { refunded: false, amount: 0 };
  }

  const refundTxDocId = `refund_order_${params.order.id}`;
  const customerId = String(params.order.customerId);
  const shopId = String(params.order.shopId || "");
  const shopName = String(params.order.shopName || "Village Shop");

  const didRefund = await runTransaction(db, async (tx) => {
    const walletRef = doc(db, "wallets", customerId);
    const txRef = doc(db, "walletTransactions", refundTxDocId);
    const [walletSnap, existingRefund] = await Promise.all([tx.get(walletRef), tx.get(txRef)]);

    if (existingRefund.exists()) return false;

    const prevBal = walletSnap.exists() ? roundRupees(Number(walletSnap.data().balance || 0)) : 0;
    const prevCredits = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().totalCredits || 0))
      : 0;
    const prevDebits = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().totalDebits || 0))
      : 0;
    const prevRefEarn = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().referralEarnings || 0))
      : 0;
    const prevOther = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().otherRewards || 0))
      : 0;

    const nextBal = roundRupees(prevBal + walletAmt);
    const nextCredits = roundRupees(prevCredits + walletAmt);

    if (walletSnap.exists()) {
      tx.update(walletRef, {
        balance: nextBal,
        totalCredits: nextCredits,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(walletRef, {
        userId: customerId,
        userName: String(params.order.customerName || "Customer").slice(0, 120),
        balance: nextBal,
        totalCredits: nextCredits,
        totalDebits: prevDebits,
        referralEarnings: prevRefEarn,
        otherRewards: prevOther,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    tx.set(txRef, {
      transactionId: `VM-RFD-${String(params.order.id).slice(-6).toUpperCase()}`,
      referenceId: `ORD-${String(params.order.id).slice(-6).toUpperCase()}`,
      customerId,
      customerName: String(params.order.customerName || "Customer").slice(0, 120),
      type: "credit",
      source: "order_refund",
      amount: walletAmt,
      balanceAfter: nextBal,
      description: `Wallet refund for rejected/cancelled order #${String(params.order.id)
        .slice(-6)
        .toUpperCase()} at ${shopName}`,
      orderId: String(params.order.id),
      shopId,
      referralId: "",
      status: "completed",
      actorId: params.actorUser.uid,
      actorRole: params.actorRole,
      reason: String(params.reason || "Order cancelled/rejected").slice(0, 300),
      createdAt: serverTimestamp(),
    });

    return true;
  });

  if (didRefund) {
    await Promise.allSettled([
      sendNotification({
        userId: customerId,
        title: "Wallet Refund Processed",
        message: `₹${walletAmt} paid from your Smart Wallet for order #${String(params.order.id)
          .slice(-6)
          .toUpperCase()} has been refunded back to your wallet.`,
        type: "payment",
        orderId: String(params.order.id),
      }),
      addDoc(collection(db, "auditLogs"), {
        actorId: params.actorUser.uid,
        actorRole: params.actorRole,
        actorEmail: params.actorUser.email || "",
        action: "order_wallet_refund",
        targetType: "wallet",
        targetId: customerId,
        shopId,
        amount: walletAmt,
        reason: String(params.reason || "Order rejected/cancelled").slice(0, 400),
        metadata: JSON.stringify({ orderId: params.order.id }),
        createdAt: serverTimestamp(),
      }),
    ]);

    triggerCustomerPushEvent(params.actorUser, {
      eventType: "wallet_refund_completed",
      orderId: String(params.order.id),
    });
  }

  return { refunded: didRefund, amount: didRefund ? walletAmt : 0 };
}

/**
 * Shop Owner or Admin saves shop referral program settings after backend validation + audit logging.
 */
export async function saveShopReferralProgram(params: {
  actorUser: User;
  actorRole: "shopkeeper" | "admin";
  shopId: string;
  shopName: string;
  enabled: boolean;
  referrerReward: number;
  newCustomerReward: number;
  minOrderAmount: number;
}): Promise<ReferralProgramConfig> {
  const idToken = await params.actorUser.getIdToken();
  const resp = await fetch("/api/shopkeeper/referral-config", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      "X-Requested-With": "VillageMart",
    },
    body: JSON.stringify({
      shopId: params.shopId,
      shopName: params.shopName,
      enabled: params.enabled,
      referrerReward: params.referrerReward,
      newCustomerReward: params.newCustomerReward,
      minOrderAmount: params.minOrderAmount,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Failed to validate referral program settings.");
  }

  const cfg = data.config as ReferralProgramConfig;
  await setDoc(
    doc(db, "referralPrograms", cfg.shopId),
    {
      ...cfg,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  await addDoc(collection(db, "auditLogs"), {
    actorId: params.actorUser.uid,
    actorRole: params.actorRole,
    actorEmail: params.actorUser.email || "",
    action: "referral_program_updated",
    targetType: "referralProgram",
    targetId: cfg.shopId,
    shopId: cfg.shopId,
    amount: roundRupees(cfg.referrerReward + cfg.newCustomerReward),
    reason: `Enabled=${cfg.enabled}, Referrer=₹${cfg.referrerReward}, NewCustomer=₹${cfg.newCustomerReward}, MinOrder=₹${cfg.minOrderAmount}`,
    metadata: JSON.stringify(cfg),
    createdAt: serverTimestamp(),
  });

  return cfg;
}

/**
 * Admin-only manual customer wallet credit or debit with backend verification, atomic Firestore
 * transaction, immutable ledger entry, immutable audit log, and instant customer notification.
 */
export async function adminAdjustCustomerWallet(params: {
  actorUser: User;
  targetCustomerId: string;
  type: "credit" | "debit";
  amount: number;
  reason: string;
}): Promise<{ transactionId: string; nextBalance: number; targetCustomerName: string }> {
  const idToken = await params.actorUser.getIdToken();
  const resp = await fetch("/api/admin/wallet-adjust", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      "X-Requested-With": "VillageMart",
    },
    body: JSON.stringify({
      targetCustomerId: params.targetCustomerId,
      type: params.type,
      amount: params.amount,
      reason: params.reason,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || "Wallet adjustment rejected by server.");
  }

  const amt = roundRupees(Number(data.amount));
  const txId = String(data.transactionId);
  const refId = String(data.referenceId);
  const targetName = String(data.targetCustomerName || "Customer");
  const cleanReason = String(data.reason);

  const finalBalance = await runTransaction(db, async (tx) => {
    const walletRef = doc(db, "wallets", params.targetCustomerId);
    const txDocRef = doc(db, "walletTransactions", txId);
    const walletSnap = await tx.get(walletRef);

    const prevBal = walletSnap.exists() ? roundRupees(Number(walletSnap.data().balance || 0)) : 0;
    const prevCredits = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().totalCredits || 0))
      : 0;
    const prevDebits = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().totalDebits || 0))
      : 0;
    const prevRefEarn = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().referralEarnings || 0))
      : 0;
    const prevOther = walletSnap.exists()
      ? roundRupees(Number(walletSnap.data().otherRewards || 0))
      : 0;

    if (params.type === "debit" && prevBal < amt) {
      throw new Error(`Insufficient balance (available ₹${prevBal}).`);
    }

    const nextBal =
      params.type === "credit" ? roundRupees(prevBal + amt) : roundRupees(prevBal - amt);
    const nextCredits = params.type === "credit" ? roundRupees(prevCredits + amt) : prevCredits;
    const nextDebits = params.type === "debit" ? roundRupees(prevDebits + amt) : prevDebits;
    const nextOther = params.type === "credit" ? roundRupees(prevOther + amt) : prevOther;

    if (walletSnap.exists()) {
      tx.update(walletRef, {
        userName: targetName.slice(0, 120),
        balance: nextBal,
        totalCredits: nextCredits,
        totalDebits: nextDebits,
        otherRewards: nextOther,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(walletRef, {
        userId: params.targetCustomerId,
        userName: targetName.slice(0, 120),
        balance: nextBal,
        totalCredits: nextCredits,
        totalDebits: nextDebits,
        referralEarnings: prevRefEarn,
        otherRewards: nextOther,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    tx.set(txDocRef, {
      transactionId: txId,
      referenceId: refId,
      customerId: params.targetCustomerId,
      customerName: targetName.slice(0, 120),
      type: params.type,
      source: params.type === "credit" ? "admin_credit" : "admin_debit",
      amount: amt,
      balanceAfter: nextBal,
      description:
        params.type === "credit"
          ? `Wallet credited by Admin — ${cleanReason}`
          : `Wallet adjusted (debit) by Admin — ${cleanReason}`,
      orderId: "",
      shopId: "",
      referralId: "",
      status: "completed",
      actorId: params.actorUser.uid,
      actorRole: "admin",
      reason: cleanReason,
      createdAt: serverTimestamp(),
    });

    return nextBal;
  });

  await Promise.allSettled([
    addDoc(collection(db, "auditLogs"), {
      actorId: params.actorUser.uid,
      actorRole: "admin",
      actorEmail: params.actorUser.email || "",
      action: params.type === "credit" ? "admin_wallet_credit" : "admin_wallet_debit",
      targetType: "wallet",
      targetId: params.targetCustomerId,
      shopId: "",
      amount: amt,
      reason: cleanReason,
      metadata: JSON.stringify({ transactionId: txId, balanceAfter: finalBalance }),
      createdAt: serverTimestamp(),
    }),
    sendNotification({
      userId: params.targetCustomerId,
      title: params.type === "credit" ? "Smart Wallet Credited" : "Smart Wallet Adjusted",
      message:
        params.type === "credit"
          ? `₹${amt} has been added to your VillageMart Smart Wallet (${cleanReason}). New balance: ₹${finalBalance}.`
          : `₹${amt} was adjusted from your VillageMart Smart Wallet (${cleanReason}). New balance: ₹${finalBalance}.`,
      type: "payment",
    }),
  ]);

  if (params.type === "credit") {
    triggerCustomerPushEvent(params.actorUser, {
      eventType: "wallet_credited",
      transactionId: txId,
    });
  }

  return { transactionId: txId, nextBalance: finalBalance, targetCustomerName: targetName };
}
