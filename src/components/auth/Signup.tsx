import React, { useEffect, useState } from "react";
import { createUserWithEmailAndPassword, signInWithPopup } from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db, googleProvider } from "../../lib/firebase";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Gift,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShoppingBag,
  Store,
  User,
  UserPlus,
} from "lucide-react";
import { useToast } from "../../lib/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { triggerAdminPushEvent } from "../../lib/pushNotificationService";
import { registerCustomerCountOnce } from "../../lib/customerCountService";
import {
  applyReferralOnSignup,
  ensureCustomerReferralCode,
  ensureCustomerWallet,
  normalizeReferralCode,
  validateReferralCodeApi,
  ValidatedReferralCodeResult,
} from "../../lib/referralWalletService";

export default function Signup() {
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"customer" | "shopkeeper">("customer");
  const [referralCode, setReferralCode] = useState(() => {
    const fromUrl = normalizeReferralCode(searchParams.get("ref") || "");
    if (fromUrl) {
      sessionStorage.setItem("vm_pending_ref_code", fromUrl);
      return fromUrl;
    }
    return normalizeReferralCode(sessionStorage.getItem("vm_pending_ref_code") || "");
  });
  const [referralShopId] = useState(() => {
    const fromUrl = String(searchParams.get("shop") || "").trim();
    if (fromUrl) {
      sessionStorage.setItem("vm_pending_ref_shop", fromUrl);
      return fromUrl;
    }
    return String(sessionStorage.getItem("vm_pending_ref_shop") || "").trim();
  });
  const [referralCheck, setReferralCheck] = useState<ValidatedReferralCodeResult | null>(null);
  const [checkingReferral, setCheckingReferral] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { t } = useI18n();

  // Live server validation when referral code is entered or captured from URL
  useEffect(() => {
    const clean = normalizeReferralCode(referralCode);
    if (!clean) {
      setReferralCheck(null);
      return;
    }
    if (clean.length < 4) {
      setReferralCheck(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setCheckingReferral(true);
      const res = await validateReferralCodeApi(clean, referralShopId || undefined);
      if (active) {
        setReferralCheck(res);
        setCheckingReferral(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [referralCode, referralShopId]);

  const createProfileDocs = async (uid: string, userEmail: string, userName: string) => {
    await setDoc(doc(db, "users", uid), {
      uid,
      email: userEmail,
      name: userName,
      phone: phone.trim(),
      role,
      addresses: [],
      wishlist: [],
      isBlocked: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (role === "shopkeeper") {
      await setDoc(doc(db, "shops", uid), {
        ownerUid: uid,
        name: `${userName}'s Shop`,
        description: "Fresh groceries and daily village essentials.",
        address: "",
        phone: phone.trim(),
        category: "General Store",
        isApproved: false,
        isOpen: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("auth.enterFullName"));
      return;
    }
    if (password.length < 6) {
      setError(t("err.weakPassword"));
      return;
    }

    setSubmitting(true);
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
      const user = userCredential.user;

      try {
        await createProfileDocs(user.uid, trimmedEmail, trimmedName);
        triggerAdminPushEvent(user, { eventType: "admin_new_user" });
        if (role === "customer") {
          await Promise.allSettled([
            registerCustomerCountOnce(user),
            ensureCustomerWallet(user, { name: trimmedName }),
            ensureCustomerReferralCode(user, { name: trimmedName }),
          ]);
          const cleanRef = normalizeReferralCode(referralCode);
          if (cleanRef) {
            const refOutcome = await applyReferralOnSignup({
              newUser: user,
              newUserName: trimmedName,
              referralCode: cleanRef,
              shopId: referralShopId || undefined,
            });
            if (refOutcome.applied) {
              sessionStorage.removeItem("vm_pending_ref_code");
              sessionStorage.removeItem("vm_pending_ref_shop");
            }
          }
        }
        showToast(
          role === "shopkeeper"
            ? "Shopkeeper account created. Welcome to VillageMart!"
            : "Account created. Welcome to VillageMart!",
          "success"
        );
        navigate("/");
      } catch (firestoreErr: any) {
        await user.delete();
        throw firestoreErr;
      }
    } catch (err: any) {
      if (err.code === "auth/email-already-in-use") {
        setError(t("err.emailInUse"));
      } else if (err.code === "auth/weak-password") {
        setError(t("err.weakPassword"));
      } else if (err.code === "auth/invalid-email") {
        setError(t("err.invalidEmail"));
      } else {
        setError(t("auth.createFailed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignup = async () => {
    setError("");
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const existing = await getDoc(doc(db, "users", user.uid));
      if (!existing.exists()) {
        const displayName =
          name.trim() || user.displayName || user.email?.split("@")[0] || "Village Member";
        await createProfileDocs(user.uid, user.email || "", displayName);
        triggerAdminPushEvent(user, { eventType: "admin_new_user" });
        if (role === "customer") {
          await Promise.allSettled([
            registerCustomerCountOnce(user),
            ensureCustomerWallet(user, { name: displayName }),
            ensureCustomerReferralCode(user, { name: displayName }),
          ]);
          const cleanRef = normalizeReferralCode(referralCode);
          if (cleanRef) {
            const refOutcome = await applyReferralOnSignup({
              newUser: user,
              newUserName: displayName,
              referralCode: cleanRef,
              shopId: referralShopId || undefined,
            });
            if (refOutcome.applied) {
              sessionStorage.removeItem("vm_pending_ref_code");
              sessionStorage.removeItem("vm_pending_ref_shop");
            }
          }
        }
      }
      navigate("/");
    } catch (err: any) {
      if (err.code !== "auth/popup-closed-by-user") {
        setError(t("auth.googleSignupFailed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const passwordReady = password.length >= 6;

  return (
    <div className="min-h-[calc(100vh-4.5rem)] flex items-center justify-center px-4 py-8 sm:py-12">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[480px] lg:max-w-5xl bg-white rounded-[28px] sm:rounded-[32px] border-[1.5px] border-stone-300/90 shadow-[0_26px_64px_-28px_rgba(21,20,18,0.3)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
      >
        {/* Left Editorial Brand Showcase (Desktop) */}
        <div className="hidden lg:flex lg:col-span-5 relative bg-[#151412] text-white flex-col justify-between p-9 overflow-hidden">
          <img
            src="/src/assets/images/shop_kirana_store_1797243015535.jpg"
            alt="VillageMart neighborhood grocery store shelves"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#151412] via-[#151412]/80 to-[#151412]/48"
            aria-hidden="true"
          />

          <div className="relative z-10 flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Store size={20} />
            </div>
            <div>
              <p
                className="text-lg font-bold tracking-tight text-white leading-none"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                VillageMart
              </p>
              <p className="text-xs text-amber-300/90 mt-1">
                {t("auth.marketplaceSub")}
              </p>
            </div>
          </div>

          <div className="relative z-10 space-y-6 my-8">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-amber-300 tracking-wide">
                {role === "shopkeeper" ? t("auth.forStoreOwners") : t("auth.forHouseholds")}
              </p>
              <h2
                className="text-3xl font-bold text-white leading-tight [text-wrap:balance]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {role === "shopkeeper"
                  ? t("auth.signupShopHeroTitle")
                  : t("auth.signupCustHeroTitle")}
              </h2>
              <p className="text-sm text-stone-300 leading-relaxed">
                {role === "shopkeeper"
                  ? t("auth.signupShopHeroDesc")
                  : t("auth.signupCustHeroDesc")}
              </p>
            </div>

            <div className="pt-5 border-t border-white/15 grid grid-cols-3 gap-4">
              <div>
                <p
                  className="text-xl font-bold text-amber-300 tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {t("common.free")}
                </p>
                <p className="text-xs text-stone-300 mt-0.5">{t("auth.quickSetup")}</p>
              </div>
              <div>
                <p
                  className="text-xl font-bold text-white tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  UPI
                </p>
                <p className="text-xs text-stone-300 mt-0.5">{t("auth.directPay")}</p>
              </div>
              <div>
                <p
                  className="text-xl font-bold text-white tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  24/7
                </p>
                <p className="text-xs text-stone-300 mt-0.5">{t("auth.orderAlerts")}</p>
              </div>
            </div>
          </div>

          <div className="relative z-10 text-xs text-stone-400 flex items-center gap-2">
            <span>{t("auth.verifiedShops")}</span>
            <span aria-hidden="true">·</span>
            <span>{t("auth.realTimeStock")}</span>
            <span aria-hidden="true">·</span>
            <span>{t("auth.localDelivery")}</span>
          </div>
        </div>

        {/* Right Registration Surface */}
        <div className="lg:col-span-7 flex flex-col bg-white">
          {/* Highlighted Obsidian Create Account Header */}
          <div className="relative px-6 sm:px-9 pt-7 pb-6 bg-[#151412] text-white overflow-hidden">
            <div
              className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-amber-400/15 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-24 -left-16 w-56 h-56 rounded-full bg-orange-600/15 blur-3xl"
              aria-hidden="true"
            />

            <div className="relative z-10">
              <div className="flex items-center justify-between gap-3 mb-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300 tracking-wide">
                  <UserPlus size={14} className="shrink-0" />
                  <span>{t("auth.registrationBadge")}</span>
                </div>
                <span className="text-xs text-stone-300 font-medium">
                  {role === "shopkeeper" ? t("auth.shopkeeperAccount") : t("nav.customerAccount")}
                </span>
              </div>

              <h1
                className="text-3xl sm:text-[36px] font-bold tracking-tight leading-[1.1] text-white [text-wrap:balance]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                <span className="text-white">{t("auth.createAccountWord1")} </span>
                <span className="text-amber-300">{t("auth.createAccountWord2")}</span>
              </h1>

              <div
                className="mt-3 h-1 w-14 rounded-full bg-gradient-to-r from-amber-300 via-orange-400 to-orange-500"
                aria-hidden="true"
              />

              <p className="mt-3 text-sm text-stone-300 leading-relaxed max-w-md">
                {role === "shopkeeper"
                  ? t("auth.signupShopDesc")
                  : t("auth.signupCustomerDesc")}
              </p>
            </div>
          </div>

          {/* Form Body */}
          <div className="p-6 sm:p-9 flex-1 flex flex-col justify-between bg-white">
            <div>
              {error && (
                <div
                  role="alert"
                  className="p-3.5 mb-5 bg-red-50 border border-red-200 text-red-800 rounded-2xl text-sm flex items-start gap-2.5"
                >
                  <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                  <span className="leading-snug">{error}</span>
                </div>
              )}

              {/* Role Switcher */}
              <div className="mb-5">
                <span className="block text-xs font-semibold text-stone-700 mb-2">
                  {t("auth.registerAs")}
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRole("customer")}
                    aria-pressed={role === "customer"}
                    className={`min-h-[58px] px-3.5 py-2.5 rounded-2xl border-[1.5px] text-left transition-all flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 ${
                      role === "customer"
                        ? "bg-[#151412] border-[#151412] text-white shadow-[0_10px_22px_-12px_rgba(21,20,18,0.65)]"
                        : "bg-[#faf9f6] border-stone-200/95 text-stone-700 hover:border-stone-400 hover:bg-white"
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        role === "customer"
                          ? "bg-white/12 text-amber-300"
                          : "bg-white border border-stone-200 text-stone-600"
                      }`}
                    >
                      <ShoppingBag size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold leading-tight truncate">{t("auth.roleCustomer")}</p>
                      <p
                        className={`text-[11px] mt-0.5 truncate ${
                          role === "customer" ? "text-stone-300" : "text-stone-500"
                        }`}
                      >
                        {t("auth.shopGroceries")}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRole("shopkeeper")}
                    aria-pressed={role === "shopkeeper"}
                    className={`min-h-[58px] px-3.5 py-2.5 rounded-2xl border-[1.5px] text-left transition-all flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 ${
                      role === "shopkeeper"
                        ? "bg-[#151412] border-[#151412] text-white shadow-[0_10px_22px_-12px_rgba(21,20,18,0.65)]"
                        : "bg-[#faf9f6] border-stone-200/95 text-stone-700 hover:border-stone-400 hover:bg-white"
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        role === "shopkeeper"
                          ? "bg-white/12 text-amber-300"
                          : "bg-white border border-stone-200 text-stone-600"
                      }`}
                    >
                      <Store size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold leading-tight truncate">{t("auth.roleShopkeeper")}</p>
                      <p
                        className={`text-[11px] mt-0.5 truncate ${
                          role === "shopkeeper" ? "text-stone-300" : "text-stone-500"
                        }`}
                      >
                        {t("auth.runAStore")}
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Single-Line Google Sign-Up CTA */}
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignup}
                className="w-full min-h-[48px] py-3 px-4 bg-white border-[1.5px] border-stone-200/95 text-stone-900 rounded-2xl font-semibold text-xs sm:text-sm hover:border-stone-900 hover:bg-[#faf9f6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-2 transition-all flex items-center justify-center gap-2.5 disabled:opacity-60 whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span className="truncate">
                  {t("auth.continueGoogle")} · {role === "customer" ? t("auth.roleCustomer") : t("auth.roleShopkeeper")}
                </span>
              </button>

              {/* Hairline Divider */}
              <div className="flex items-center gap-3.5 my-5">
                <div className="h-px flex-1 bg-stone-200" />
                <span className="text-xs font-medium text-stone-400 whitespace-nowrap">
                  {t("auth.orRegisterEmail")}
                </span>
                <div className="h-px flex-1 bg-stone-200" />
              </div>

              {/* Registration Form */}
              <form onSubmit={handleSignup} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="signup-name"
                      className="block text-xs font-semibold text-stone-700 mb-1.5"
                    >
                      {t("auth.fullNameLabel")}
                    </label>
                    <div className="relative group">
                      <User
                        size={16}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                      />
                      <input
                        id="signup-name"
                        type="text"
                        autoComplete="name"
                        className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm"
                        placeholder="Ravi Kumar"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-phone"
                      className="block text-xs font-semibold text-stone-700 mb-1.5"
                    >
                      {t("auth.phoneLabel")}
                    </label>
                    <div className="relative group">
                      <Phone
                        size={16}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                      />
                      <input
                        id="signup-phone"
                        type="tel"
                        autoComplete="tel"
                        className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm tabular-nums"
                        placeholder="+91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="signup-email"
                    className="block text-xs font-semibold text-stone-700 mb-1.5"
                  >
                    {t("auth.emailLabel")}
                  </label>
                  <div className="relative group">
                    <Mail
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                    />
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm"
                      placeholder="name@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-semibold text-stone-700"
                    >
                      {t("auth.passwordLabel")}
                    </label>
                    <span
                      className={`text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                        passwordReady ? "text-emerald-700" : "text-stone-400"
                      }`}
                    >
                      {passwordReady && <Check size={12} />}
                      <span>{t("auth.passwordMinHint")}</span>
                    </span>
                  </div>
                  <div className="relative group">
                    <Lock
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                    />
                    <input
                      id="signup-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      className="w-full min-h-[48px] pl-10 pr-12 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm"
                      placeholder={t("auth.passwordPlaceholder")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                      aria-pressed={showPassword}
                      title={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 transition-colors"
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                {/* Optional Referral Code (Customer Accounts Only) */}
                {role === "customer" && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="signup-referral"
                        className="block text-xs font-semibold text-stone-700"
                      >
                        {t("auth.referralCodeLabel")}
                      </label>
                      {checkingReferral && (
                        <span className="text-[11px] text-stone-500 inline-flex items-center gap-1">
                          <Loader2 size={11} className="animate-spin" />
                          {t("auth.verifying")}
                        </span>
                      )}
                      {!checkingReferral && referralCheck?.valid && (
                        <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                          <CheckCircle2 size={12} />
                          {t("auth.invitedBy", { name: referralCheck.referrerName || "" })}
                        </span>
                      )}
                    </div>
                    <div className="relative group">
                      <Gift
                        size={16}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                      />
                      <input
                        id="signup-referral"
                        type="text"
                        maxLength={24}
                        className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm font-mono uppercase tracking-wider"
                        placeholder="e.g. VMAB12CD34"
                        value={referralCode}
                        onChange={(e) => {
                          const val = normalizeReferralCode(e.target.value);
                          setReferralCode(val);
                          if (val) sessionStorage.setItem("vm_pending_ref_code", val);
                          else sessionStorage.removeItem("vm_pending_ref_code");
                        }}
                      />
                    </div>
                    {!checkingReferral && referralCheck && !referralCheck.valid && referralCode.length >= 4 && (
                      <p className="mt-1.5 text-[11px] text-red-600 font-medium">
                        {referralCheck.error || t("auth.referralNotFound")}
                      </p>
                    )}
                    {!checkingReferral && referralCheck?.valid && (
                      <p className="mt-1.5 text-[11px] text-emerald-700 font-medium">
                        {referralCheck.shopProgram?.enabled && referralCheck.shopProgram.newCustomerReward > 0
                          ? `Earn ₹${referralCheck.shopProgram.newCustomerReward} in your Smart Wallet after your first delivered order at ${referralCheck.shopProgram.shopName}!`
                          : "Referral linked! Your welcome wallet bonus credits automatically once your first eligible order is delivered."}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] mt-1 py-3.5 px-5 bg-[#151412] text-white rounded-2xl font-semibold text-sm hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-[0_12px_24px_-12px_rgba(21,20,18,0.55)]"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>{t("auth.creatingAccount")}</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {role === "shopkeeper"
                          ? t("auth.createShopAccountBtn")
                          : t("auth.createAccountBtn")}
                      </span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Footer Sign In Link */}
            <div className="mt-7 pt-5 border-t border-stone-200/80 flex items-center justify-between gap-3 text-sm">
              <span className="text-stone-500">{t("auth.haveAccount")}</span>
              <Link
                to="/login"
                className="text-orange-600 font-semibold hover:text-orange-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>{t("auth.signInBtn")}</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
