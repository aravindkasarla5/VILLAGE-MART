import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../lib/AuthContext";
import { en } from "./en";
import { te } from "./te";
import { hi } from "./hi";
import { translatePhraseText } from "./phraseMap";
import type { LanguageCode, TranslationDictionary } from "./types";

const GUEST_STORAGE_KEY = "vm_lang_guest";
const USER_STORAGE_PREFIX = "vm_lang_uid:";

const DICTIONARIES: Record<LanguageCode, TranslationDictionary> = { en, te, hi };

function isValidLang(value: unknown): value is LanguageCode {
  return value === "en" || value === "te" || value === "hi";
}

function readStoredLanguage(storageKey: string): LanguageCode {
  if (typeof window === "undefined") return "en";
  try {
    const raw = window.localStorage.getItem(storageKey);
    return isValidLang(raw) ? raw : "en";
  } catch {
    return "en";
  }
}

function writeStoredLanguage(storageKey: string, lang: LanguageCode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, lang);
  } catch {
    // Ignore storage quota or restricted webview errors
  }
}

const CATEGORY_KEY_MAP: Record<string, string> = {
  all: "cat.all",
  vegetables: "cat.vegetables",
  vegetable: "cat.vegetables",
  fruits: "cat.fruits",
  fruit: "cat.fruits",
  dairy: "cat.dairy",
  "dairy & milk": "cat.dairy",
  grains: "cat.grains",
  grain: "cat.grains",
  rice: "cat.rice",
  pulses: "cat.pulses",
  "pulses & dal": "cat.pulses",
  dal: "cat.dal",
  spices: "cat.spices",
  oil: "cat.oil",
  oils: "cat.oils",
  snacks: "cat.snacks",
  beverages: "cat.beverages",
  drinks: "cat.beverages",
  bakery: "cat.bakery",
  household: "cat.household",
  "personal care": "cat.personalCare",
  staples: "cat.staples",
  "general store": "cat.generalStore",
  grocery: "cat.grocery",
  groceries: "cat.grocery",
  "dry fruits": "cat.dryFruits",
  organic: "cat.organic",
  meat: "cat.meat",
  fish: "cat.fish",
  eggs: "cat.eggs",
  flour: "cat.flour",
};

interface I18nContextType {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string;
  formatStatus: (rawStatus: string) => string;
  formatCategory: (rawCategory: string) => string;
  translatePhrase: (text: string) => string;
}

const I18nContext = createContext<I18nContextType>({
  language: "en",
  setLanguage: () => {},
  t: (key, _params, fallback) => fallback ?? en[key] ?? "",
  formatStatus: (raw) => raw,
  formatCategory: (raw) => raw,
  translatePhrase: (text) => text,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const storageKey = user?.uid ? `${USER_STORAGE_PREFIX}${user.uid}` : GUEST_STORAGE_KEY;

  const [language, setLanguageState] = useState<LanguageCode>(() =>
    readStoredLanguage(GUEST_STORAGE_KEY)
  );

  // Independently restore the signed-in account's preference (or guest preference)
  useEffect(() => {
    if (authLoading) return;
    const saved = readStoredLanguage(storageKey);
    setLanguageState(saved);
  }, [storageKey, authLoading]);

  // Keep <html lang> synced so Android, desktop, and screen readers pick the exact Unicode script
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback(
    (next: LanguageCode) => {
      if (!isValidLang(next)) return;
      setLanguageState(next);
      writeStoredLanguage(storageKey, next);
      if (typeof document !== "undefined") {
        document.documentElement.lang = next;
      }
    },
    [storageKey]
  );

  const t = useCallback(
    (key: string, params?: Record<string, string | number>, fallback?: string): string => {
      const dict = DICTIONARIES[language];
      let template = dict[key] ?? en[key] ?? fallback ?? "";
      if (!template) return "";
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          template = template.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
        }
      }
      return template;
    },
    [language]
  );

  const formatStatus = useCallback(
    (rawStatus: string): string => {
      if (!rawStatus) return "";
      const normalized = String(rawStatus).trim().toLowerCase().replace(/[\s-]+/g, "_");
      const key = `status.${normalized}`;
      if (DICTIONARIES[language][key] || en[key]) {
        return DICTIONARIES[language][key] ?? en[key];
      }
      return rawStatus;
    },
    [language]
  );

  const formatCategory = useCallback(
    (rawCategory: string): string => {
      if (!rawCategory) return "";
      const normalized = String(rawCategory).trim().toLowerCase();
      const mappedKey = CATEGORY_KEY_MAP[normalized];
      if (mappedKey) {
        return DICTIONARIES[language][mappedKey] ?? en[mappedKey] ?? rawCategory;
      }
      return rawCategory;
    },
    [language]
  );

  const translatePhrase = useCallback(
    (text: string): string => translatePhraseText(text, language),
    [language]
  );

  const value = useMemo(
    () => ({ language, setLanguage, t, formatStatus, formatCategory, translatePhrase }),
    [language, setLanguage, t, formatStatus, formatCategory, translatePhrase]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
