export type LanguageCode = "en" | "te" | "hi";

export interface LanguageOption {
  code: LanguageCode;
  nativeLabel: string;
  englishLabel: string;
  shortLabel: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: "en", nativeLabel: "English", englishLabel: "English", shortLabel: "EN" },
  { code: "te", nativeLabel: "తెలుగు", englishLabel: "Telugu", shortLabel: "తె" },
  { code: "hi", nativeLabel: "हिंदी", englishLabel: "Hindi", shortLabel: "हिं" },
] as const;

export type TranslationDictionary = Record<string, string>;
