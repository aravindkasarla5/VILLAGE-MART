import React, { useEffect, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Store, ShoppingBag, Truck } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { useI18n } from "../i18n/I18nContext";
import { useTheme } from "../theme/ThemeContext";

const SPLASH_SESSION_KEY = "vm_splash_seen_v1";
const MIN_DISPLAY_MS = 2350;
const MAX_WAIT_FOR_AUTH_MS = 4800;
const EXIT_DURATION_MS = 520;
const EASE_LUXE = [0.16, 1, 0.3, 1] as const;

const HIGHLIGHTS = [
  { icon: Store, key: "splash.h1" },
  { icon: ShoppingBag, key: "splash.h2" },
  { icon: Truck, key: "splash.h3" },
] as const;

function shouldShowInitialSplash(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.location.pathname.startsWith("/katha-pay/")) return false;
    return window.sessionStorage.getItem(SPLASH_SESSION_KEY) !== "1";
  } catch {
    return false;
  }
}

function clearPrebootOverlay() {
  if (typeof document === "undefined") return;
  document.documentElement.classList.remove("vm-preboot-on");
  const preboot = document.getElementById("vm-preboot-splash");
  if (preboot) {
    preboot.style.opacity = "0";
    window.setTimeout(() => preboot.remove(), 220);
  }
}

function setThemeColor(color: string) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", color);
}

export default function PwaSplashScreen() {
  const { loading: authLoading } = useAuth();
  const { t } = useI18n();
  const { theme } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  const [visible, setVisible] = useState<boolean>(() => shouldShowInitialSplash());
  const [minElapsed, setMinElapsed] = useState(false);
  const [maxElapsed, setMaxElapsed] = useState(false);

  // Immediately hand off from the pure-HTML pre-boot splash to React without flashing
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      clearPrebootOverlay();
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Keep status bar seamlessly matched to the active splash theme and restore app theme on exit
  useEffect(() => {
    if (!visible) {
      setThemeColor(theme.metaThemeColor);
      return;
    }

    setThemeColor(theme.splashMetaColor);
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const minMs = prefersReducedMotion ? 700 : MIN_DISPLAY_MS;
    const minTimer = window.setTimeout(() => setMinElapsed(true), minMs);
    const maxTimer = window.setTimeout(() => setMaxElapsed(true), MAX_WAIT_FOR_AUTH_MS);

    return () => {
      document.documentElement.style.overflow = prevOverflow;
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, [visible, prefersReducedMotion, theme.metaThemeColor, theme.splashMetaColor]);

  // Dismiss gracefully as soon as minimum intro plays and initial auth resolves (or max wait caps it)
  useEffect(() => {
    if (!visible) return;
    if ((minElapsed && !authLoading) || maxElapsed) {
      try {
        window.sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
      } catch {
        // Ignore storage restrictions in private webviews
      }
      setVisible(false);
      const restoreTimer = window.setTimeout(() => {
        setThemeColor(theme.metaThemeColor);
      }, EXIT_DURATION_MS);
      return () => window.clearTimeout(restoreTimer);
    }
  }, [visible, minElapsed, maxElapsed, authLoading, theme.metaThemeColor]);

  const fast = Boolean(prefersReducedMotion);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="vm-pwa-splash"
          role="status"
          aria-live="polite"
          aria-label={t("splash.loadingLabel")}
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: fast ? 1 : 1.025,
            transition: { duration: fast ? 0.2 : EXIT_DURATION_MS / 1000, ease: EASE_LUXE },
          }}
          className="fixed inset-0 z-[9999] w-full h-[100dvh] overflow-x-hidden overflow-y-auto select-none text-[#fffcf7]"
          style={{
            background: "var(--vm-splash-bg)",
          }}
        >
          {/* Ambient theme-aware lighting layers (GPU-composited) */}
          <div
            aria-hidden="true"
            className="vm-splash-ambient pointer-events-none absolute top-[12%] left-1/2 w-[540px] max-w-[140vw] h-[420px] rounded-full"
            style={{
              background: "var(--vm-splash-ambient)",
              filter: "blur(28px)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[420px] max-w-[120vw] h-[220px] rounded-full"
            style={{
              background: "var(--vm-splash-bottom)",
              filter: "blur(26px)",
            }}
          />
          {/* Subtle top luminous edge */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 inset-x-0 h-px"
            style={{
              background: "var(--vm-splash-top-edge)",
            }}
          />

          {/* Safe-area-aware full-height layout */}
          <div
            className="relative z-10 w-full min-h-full flex flex-col items-center justify-between px-5 sm:px-8"
            style={{
              paddingTop: "max(1.5rem, env(safe-area-inset-top, 0px))",
              paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 0px))",
              paddingLeft: "max(1.25rem, env(safe-area-inset-left, 0px))",
              paddingRight: "max(1.25rem, env(safe-area-inset-right, 0px))",
            }}
          >
            {/* Top spacer for balanced optical centering */}
            <div className="shrink-0 h-1 sm:h-4" aria-hidden="true" />

            {/* Core Brand Presentation */}
            <div className="w-full max-w-[400px] flex flex-col items-center text-center my-auto py-1 sm:py-2">
              {/* Enhanced Existing Logo Pedestal */}
              <motion.div
                initial={fast ? { opacity: 1 } : { opacity: 0, scale: 0.84, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: fast ? 0.15 : 0.65, ease: EASE_LUXE }}
                className="relative flex items-center justify-center mb-4 sm:mb-7"
              >
                {/* Soft breathing orange aura ring */}
                <span
                  aria-hidden="true"
                  className="vm-splash-halo pointer-events-none absolute -inset-3.5 rounded-[34px] border border-orange-500/25"
                  style={{
                    boxShadow: "var(--vm-splash-halo-shadow)",
                  }}
                />
                {/* Glassy sculpted pedestal holding the exact original logo */}
                <div
                  className="relative p-2.5 sm:p-3 rounded-[28px]"
                  style={{
                    background: "var(--vm-splash-pedestal-bg)",
                    boxShadow: "var(--vm-splash-pedestal-shadow)",
                  }}
                >
                  <img
                    src="/icon.svg"
                    alt="Village Mart"
                    width={76}
                    height={76}
                    className="block w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] rounded-[20px] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.55)]"
                  />
                </div>
              </motion.div>

              {/* Brand Name */}
              <motion.h1
                initial={fast ? { opacity: 1 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: fast ? 0.15 : 0.58, delay: fast ? 0 : 0.18, ease: EASE_LUXE }}
                className="text-[1.85rem] sm:text-[2.2rem] font-bold tracking-[0.14em] leading-tight text-transparent bg-clip-text"
                style={{
                  fontFamily: "var(--font-display)",
                  backgroundImage: "var(--vm-splash-title-grad)",
                }}
              >
                {t("splash.title")}
              </motion.h1>

              {/* Hairline ornamental divider */}
              <motion.div
                initial={fast ? { opacity: 1, scaleX: 1 } : { opacity: 0, scaleX: 0 }}
                animate={{ opacity: 1, scaleX: 1 }}
                transition={{ duration: fast ? 0.15 : 0.52, delay: fast ? 0 : 0.32, ease: EASE_LUXE }}
                className="my-3.5 sm:my-4 flex items-center gap-2.5"
                aria-hidden="true"
              >
                <span className="h-px w-9 bg-gradient-to-r from-transparent to-orange-500/75" />
                <span
                  className="w-1.5 h-1.5 rotate-45 bg-amber-400/90"
                  style={{ boxShadow: "var(--vm-splash-diamond-glow)" }}
                />
                <span className="h-px w-9 bg-gradient-to-l from-transparent to-orange-500/75" />
              </motion.div>

              {/* Tagline */}
              <motion.p
                initial={fast ? { opacity: 1 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: fast ? 0.15 : 0.55, delay: fast ? 0 : 0.42, ease: EASE_LUXE }}
                className="vm-splash-root-tagline text-[13px] sm:text-[14.5px] font-medium leading-[1.48] tracking-[0.01em] text-[#f5e5ca] max-w-[34ch]"
              >
                {t("splash.tagline")}
              </motion.p>

              {/* Description */}
              <motion.p
                initial={fast ? { opacity: 1 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: fast ? 0.15 : 0.58, delay: fast ? 0 : 0.56, ease: EASE_LUXE }}
                className="vm-splash-root-desc mt-3 sm:mt-3.5 text-[12px] sm:text-[13px] leading-[1.62] text-[#bfb5a7] max-w-[38ch]"
              >
                {t("splash.desc")}
              </motion.p>

              {/* Three Premium Highlights */}
              <motion.div
                initial={fast ? { opacity: 1 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: fast ? 0.15 : 0.58, delay: fast ? 0 : 0.72, ease: EASE_LUXE }}
                className="mt-4 sm:mt-6 w-full max-w-[320px] rounded-2xl border border-[#fff5e4]/[0.09] divide-y divide-[#fff5e4]/[0.07] overflow-hidden"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(255, 250, 240, 0.055) 0%, rgba(255, 250, 240, 0.02) 100%)",
                  boxShadow: "inset 0 1px 0 rgba(255, 250, 240, 0.08)",
                }}
              >
                {HIGHLIGHTS.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <motion.div
                      key={item.key}
                      initial={fast ? { opacity: 1 } : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{
                        duration: fast ? 0.12 : 0.42,
                        delay: fast ? 0 : 0.78 + idx * 0.08,
                        ease: EASE_LUXE,
                      }}
                      className="flex items-center justify-center gap-3 px-4 py-2 sm:py-3"
                    >
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-amber-300"
                        style={{
                          background: "var(--vm-splash-icon-bg)",
                          boxShadow: "var(--vm-splash-icon-ring)",
                        }}
                      >
                        <Icon size={14} strokeWidth={2} />
                      </span>
                      <span className="vm-splash-root-highlight text-[12.5px] sm:text-[13px] font-medium tracking-[0.015em] text-[#f4ede2]">
                        {t(item.key)}
                      </span>
                    </motion.div>
                  );
                })}
              </motion.div>

              {/* Sophisticated Luminous Loading Track */}
              <motion.div
                initial={fast ? { opacity: 1 } : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: fast ? 0.15 : 0.5, delay: fast ? 0 : 0.94 }}
                className="mt-6 sm:mt-7 w-full flex flex-col items-center gap-2"
                aria-hidden="true"
              >
                <div className="relative w-40 h-[2.5px] rounded-full bg-[#fff5e4]/[0.1] overflow-hidden">
                  <div
                    className="vm-splash-progress-bar absolute inset-y-0 left-0 w-1/2 rounded-full"
                    style={{
                      background: "var(--vm-splash-progress)",
                    }}
                  />
                </div>
              </motion.div>
            </div>

            {/* Bottom Brand Signature */}
            <motion.footer
              initial={fast ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: fast ? 0.15 : 0.55, delay: fast ? 0 : 0.98, ease: EASE_LUXE }}
              className="shrink-0 w-full flex flex-col items-center text-center pt-2"
            >
              <div
                aria-hidden="true"
                className="w-12 h-px mb-3"
                style={{
                  background: "linear-gradient(90deg, transparent, var(--vm-splash-footer-line), transparent)",
                }}
              />
              <p className="vm-splash-footer-top text-[10.5px] sm:text-[11px] font-semibold tracking-[0.26em] text-[#ebb982]">
                {t("splash.bottomTop")}
              </p>
              <p className="vm-splash-footer-sub mt-1.5 text-[11.5px] sm:text-[12px] tracking-[0.03em] text-[#a79c8e]">
                {t("splash.bottomSub")}
              </p>
            </motion.footer>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
