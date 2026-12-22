import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../lib/AuthContext";
import {
  DEFAULT_THEME_ID,
  THEMES,
  ThemeDefinition,
  ThemeId,
  getThemeDefinition,
  isValidThemeId,
} from "./themes";

const GUEST_STORAGE_KEY = "vm_theme_guest";
const ACTIVE_MIRROR_KEY = "vm_theme_active";

function getUserStorageKey(uid: string): string {
  return `vm_theme_uid:${uid}`;
}

function readStoredTheme(key: string): ThemeId | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return isValidThemeId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(key: string, id: ThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, id);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function applyThemeToDocument(id: ThemeId, animate = false): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const def = getThemeDefinition(id);

  if (animate) {
    root.classList.add("vm-theme-transition");
    window.setTimeout(() => {
      root.classList.remove("vm-theme-transition");
    }, 320);
  }

  root.setAttribute("data-theme", id);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", def.metaThemeColor);
  }

  writeStoredTheme(ACTIVE_MIRROR_KEY, id);
}

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeDefinition;
  themes: ThemeDefinition[];
  setTheme: (id: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeId: DEFAULT_THEME_ID,
  theme: getThemeDefinition(DEFAULT_THEME_ID),
  themes: THEMES,
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const initializedRef = useRef(false);

  const [themeId, setThemeId] = useState<ThemeId>(() => {
    const mirrored = readStoredTheme(ACTIVE_MIRROR_KEY);
    if (mirrored) return mirrored;
    const guest = readStoredTheme(GUEST_STORAGE_KEY);
    return guest ?? DEFAULT_THEME_ID;
  });

  // Sync per-account saved theme preference cleanly whenever auth identity resolves or switches
  useEffect(() => {
    if (loading) return;

    const targetKey = user?.uid ? getUserStorageKey(user.uid) : GUEST_STORAGE_KEY;
    const saved = readStoredTheme(targetKey);
    const nextTheme: ThemeId = saved ?? DEFAULT_THEME_ID;

    setThemeId((prev) => (prev === nextTheme ? prev : nextTheme));
    applyThemeToDocument(nextTheme, initializedRef.current);
    initializedRef.current = true;
  }, [user?.uid, loading]);

  // Keep DOM attribute synchronized even if initial render matches mirrored preference
  useEffect(() => {
    applyThemeToDocument(themeId, false);
  }, [themeId]);

  // Sync across open tabs for the same active identity
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      const expectedKey = user?.uid ? getUserStorageKey(user.uid) : GUEST_STORAGE_KEY;
      if (e.key !== expectedKey || !isValidThemeId(e.newValue)) return;
      setThemeId(e.newValue);
      applyThemeToDocument(e.newValue, true);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user?.uid]);

  const setTheme = useCallback(
    (nextId: ThemeId) => {
      if (!isValidThemeId(nextId)) return;
      const targetKey = user?.uid ? getUserStorageKey(user.uid) : GUEST_STORAGE_KEY;
      writeStoredTheme(targetKey, nextId);
      setThemeId(nextId);
      applyThemeToDocument(nextId, true);
    },
    [user?.uid]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme: getThemeDefinition(themeId),
      themes: THEMES,
      setTheme,
    }),
    [themeId, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
