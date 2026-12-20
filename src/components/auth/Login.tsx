import React, { useState } from "react";
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db, googleProvider } from "../../lib/firebase";
import { useNavigate, Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Store,
} from "lucide-react";
import { useToast } from "../../lib/ToastContext";
import { consumePostLoginRedirect } from "../../lib/pushNotificationService";

export default function Login() {
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [resetEmail, setResetEmail] = useState("");
  const [resetSentTo, setResetSentTo] = useState("");

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const navigate = useNavigate();
  const { showToast } = useToast();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
      navigate(consumePostLoginRedirect() || "/");
    } catch (err: any) {
      if (
        err.code === "auth/user-not-found" ||
        err.code === "auth/wrong-password" ||
        err.code === "auth/invalid-credential"
      ) {
        setError("Invalid email or password. Please check your details and try again.");
      } else if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many failed attempts. Please wait a moment or reset your password.");
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError("");
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const userRef = doc(db, "users", user.uid);
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: user.uid,
          email: user.email || "",
          name: user.displayName || user.email?.split("@")[0] || "Village Member",
          role: "customer",
          addresses: [],
          wishlist: [],
          isBlocked: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      navigate(consumePostLoginRedirect() || "/");
    } catch (err: any) {
      if (err.code !== "auth/popup-closed-by-user") {
        setError("Google sign-in failed. Please try email login or try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openForgotPassword = () => {
    setError("");
    setResetSentTo("");
    setResetEmail(email.trim());
    setMode("forgot");
  };

  const backToSignIn = () => {
    setError("");
    setResetSentTo("");
    if (resetEmail.trim() && !email.trim()) {
      setEmail(resetEmail.trim());
    }
    setMode("signin");
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const targetEmail = resetEmail.trim();
    if (!targetEmail) {
      setError("Please enter the email address associated with your account.");
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetSentTo(targetEmail);
      showToast("Password reset link sent to your email.", "success");
    } catch (err: any) {
      if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (err.code === "auth/user-not-found") {
        setError("No account found with this email address.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many reset requests. Please wait a few minutes and try again.");
      } else {
        setError("Could not send the reset link right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4.5rem)] flex items-center justify-center px-4 py-8 sm:py-12">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[460px] lg:max-w-5xl bg-white rounded-[28px] sm:rounded-[32px] border-[1.5px] border-stone-300/90 shadow-[0_26px_64px_-28px_rgba(21,20,18,0.3)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
      >
        {/* Left Editorial Brand Showcase (Desktop) */}
        <div className="hidden lg:flex lg:col-span-5 relative bg-[#151412] text-white flex-col justify-between p-9 overflow-hidden">
          <img
            src="/src/assets/images/hero_village_market_1797243014378.jpg"
            alt="VillageMart fresh produce and local kirana essentials"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#151412] via-[#151412]/78 to-[#151412]/45"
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
                Neighborhood Grocery Marketplace
              </p>
            </div>
          </div>

          <div className="relative z-10 space-y-6 my-8">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-amber-300 tracking-wide">
                Trusted Village Commerce
              </p>
              <h2
                className="text-3xl font-bold text-white leading-tight [text-wrap:balance]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Fresh daily harvests and neighborhood essentials, always within reach.
              </h2>
              <p className="text-sm text-stone-300 leading-relaxed">
                Sign in to shop from verified village stores, track live deliveries, or manage your own shop inventory and customer orders.
              </p>
            </div>

            <div className="pt-5 border-t border-white/15 grid grid-cols-3 gap-4">
              <div>
                <p
                  className="text-xl font-bold text-amber-300 tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  100%
                </p>
                <p className="text-xs text-stone-300 mt-0.5">Local Stores</p>
              </div>
              <div>
                <p
                  className="text-xl font-bold text-white tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Live
                </p>
                <p className="text-xs text-stone-300 mt-0.5">Order Tracking</p>
              </div>
              <div>
                <p
                  className="text-xl font-bold text-white tabular-nums"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  UPI & COD
                </p>
                <p className="text-xs text-stone-300 mt-0.5">Easy Checkout</p>
              </div>
            </div>
          </div>

          <div className="relative z-10 text-xs text-stone-400 flex items-center gap-2">
            <span>Customers</span>
            <span aria-hidden="true">·</span>
            <span>Shopkeepers</span>
            <span aria-hidden="true">·</span>
            <span>Direct Village Delivery</span>
          </div>
        </div>

        {/* Right Authentication Surface */}
        <div className="lg:col-span-7 flex flex-col bg-white">
          {/* Highlighted Obsidian Welcome Back Header */}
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
                  {mode === "signin" ? (
                    <Store size={14} className="shrink-0" />
                  ) : (
                    <KeyRound size={14} className="shrink-0" />
                  )}
                  <span>
                    {mode === "signin" ? "VillageMart Account" : "Account Recovery"}
                  </span>
                </div>
                <span className="text-xs text-stone-400">Secure Sign In</span>
              </div>

              <h1
                className="text-3xl sm:text-[36px] font-bold tracking-tight leading-[1.1] text-white [text-wrap:balance]"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {mode === "signin" ? (
                  <>
                    <span className="text-white">Welcome </span>
                    <span className="text-amber-300">Back</span>
                  </>
                ) : (
                  <>
                    <span className="text-white">Reset </span>
                    <span className="text-amber-300">Password</span>
                  </>
                )}
              </h1>

              <div
                className="mt-3 h-1 w-14 rounded-full bg-gradient-to-r from-amber-300 via-orange-400 to-orange-500"
                aria-hidden="true"
              />

              <p className="mt-3 text-sm text-stone-300 leading-relaxed max-w-md">
                {mode === "signin"
                  ? "Access your VillageMart account to browse local shops, track orders, or manage your store."
                  : "Enter your registered email address and we will send you a secure password reset link."}
              </p>
            </div>
          </div>

          {/* Form Body */}
          <div className="p-6 sm:p-9 flex-1 flex flex-col justify-between bg-white">
            <AnimatePresence mode="wait" initial={false}>
              {mode === "signin" ? (
                <motion.div
                  key="signin-panel"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                >
                  {error && (
                    <div
                      role="alert"
                      className="p-3.5 mb-5 bg-red-50 border border-red-200 text-red-800 rounded-2xl text-sm flex items-start gap-2.5"
                    >
                      <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                      <span className="leading-snug">{error}</span>
                    </div>
                  )}

                  {/* Google OAuth Button */}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleLogin}
                    className="w-full min-h-[48px] py-3 px-4 bg-white border-[1.5px] border-stone-200/95 text-stone-900 rounded-2xl font-semibold text-sm hover:border-stone-900 hover:bg-[#faf9f6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-2 transition-all flex items-center justify-center gap-3 disabled:opacity-60 whitespace-nowrap"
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
                    <span>Continue with Google</span>
                  </button>

                  {/* Hairline Divider */}
                  <div className="flex items-center gap-3.5 my-5">
                    <div className="h-px flex-1 bg-stone-200" />
                    <span className="text-xs font-medium text-stone-400 whitespace-nowrap">
                      or continue with email
                    </span>
                    <div className="h-px flex-1 bg-stone-200" />
                  </div>

                  {/* Email & Password Form */}
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label
                        htmlFor="login-email"
                        className="block text-xs font-semibold text-stone-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <div className="relative group">
                        <Mail
                          size={16}
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                        />
                        <input
                          id="login-email"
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
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-stone-700"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={openForgotPassword}
                          className="text-xs font-semibold text-orange-600 hover:text-orange-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded px-1 py-0.5 transition-colors whitespace-nowrap"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <div className="relative group">
                        <Lock
                          size={16}
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                        />
                        <input
                          id="login-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          className="w-full min-h-[48px] pl-10 pr-12 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm"
                          placeholder="Enter your password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          aria-pressed={showPassword}
                          title={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 transition-colors"
                        >
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[50px] mt-1 py-3.5 px-5 bg-[#151412] text-white rounded-2xl font-semibold text-sm hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-[0_12px_24px_-12px_rgba(21,20,18,0.55)]"
                    >
                      {submitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <>
                          <span>Sign In</span>
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </form>
                </motion.div>
              ) : (
                <motion.div
                  key="forgot-panel"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-5"
                >
                  {error && (
                    <div
                      role="alert"
                      className="p-3.5 bg-red-50 border border-red-200 text-red-800 rounded-2xl text-sm flex items-start gap-2.5"
                    >
                      <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                      <span className="leading-snug">{error}</span>
                    </div>
                  )}

                  {resetSentTo ? (
                    <div className="p-5 rounded-2xl bg-emerald-50/90 border border-emerald-200 space-y-3">
                      <div className="flex items-start gap-3">
                        <CheckCircle2
                          size={20}
                          className="text-emerald-700 shrink-0 mt-0.5"
                        />
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-emerald-950">
                            Reset link sent
                          </h2>
                          <p className="text-xs text-emerald-800 leading-relaxed mt-1">
                            We sent password recovery instructions to{" "}
                            <span className="font-semibold break-all">{resetSentTo}</span>.
                            Check your inbox or spam folder to set a new password.
                          </p>
                        </div>
                      </div>
                      <div className="pt-2 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={backToSignIn}
                          className="min-h-[44px] px-5 py-2.5 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors inline-flex items-center gap-2"
                        >
                          <ArrowLeft size={14} />
                          <span>Return to Sign In</span>
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setResetSentTo("")}
                          className="min-h-[44px] px-4 py-2.5 bg-white border border-emerald-300 text-emerald-900 rounded-xl text-xs font-semibold hover:bg-emerald-100/60 transition-colors"
                        >
                          Use Another Email
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handlePasswordReset} className="space-y-4">
                      <div>
                        <label
                          htmlFor="reset-email"
                          className="block text-xs font-semibold text-stone-700 mb-1.5"
                        >
                          Registered Email Address
                        </label>
                        <div className="relative group">
                          <Mail
                            size={16}
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-orange-600 transition-colors pointer-events-none"
                          />
                          <input
                            id="reset-email"
                            type="email"
                            autoComplete="email"
                            className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-[#faf9f6] rounded-2xl border-[1.5px] border-stone-200/95 text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-amber-400/15 outline-none transition-all text-sm"
                            placeholder="name@example.com"
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            required
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[50px] py-3.5 px-5 bg-[#151412] text-white rounded-2xl font-semibold text-sm hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-[0_12px_24px_-12px_rgba(21,20,18,0.55)]"
                      >
                        {submitting ? (
                          <>
                            <Loader2 size={16} className="animate-spin" />
                            <span>Sending Reset Link...</span>
                          </>
                        ) : (
                          <>
                            <span>Send Reset Link</span>
                            <ArrowRight size={16} />
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={backToSignIn}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-950 hover:bg-[#faf9f6] transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <ArrowLeft size={14} />
                        <span>Back to Sign In</span>
                      </button>
                    </form>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Footer Sign Up Link */}
            <div className="mt-7 pt-5 border-t border-stone-200/80 flex items-center justify-between gap-3 text-sm">
              <span className="text-stone-500">Don&apos;t have an account?</span>
              <Link
                to="/signup"
                className="text-orange-600 font-semibold hover:text-orange-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Sign Up</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
