export type ThemeId = "classic" | "glacier-blue";

export interface ThemeSwatch {
  hex: string;
  label: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  nameKey: string;
  descKey: string;
  defaultName: string;
  metaThemeColor: string;
  splashMetaColor: string;
  swatches: [ThemeSwatch, ThemeSwatch, ThemeSwatch];
}

export const DEFAULT_THEME_ID: ThemeId = "classic";

export const THEMES: ThemeDefinition[] = [
  {
    id: "classic",
    nameKey: "theme.classic.name",
    descKey: "theme.classic.desc",
    defaultName: "VillageMart Classic",
    metaThemeColor: "#151412",
    splashMetaColor: "#141210",
    swatches: [
      { hex: "#EA580C", label: "Harvest Orange" },
      { hex: "#151412", label: "Obsidian" },
      { hex: "#FCD34D", label: "Warm Gold" },
    ],
  },
  {
    id: "glacier-blue",
    nameKey: "theme.glacier.name",
    descKey: "theme.glacier.desc",
    defaultName: "Glacier Blue",
    metaThemeColor: "#0C1B48",
    splashMetaColor: "#0C1B48",
    swatches: [
      { hex: "#62A7EA", label: "Glacier Blue" },
      { hex: "#0C1B48", label: "Navy" },
      { hex: "#F2EA1E", label: "Lemon" },
    ],
  },
];

export function isValidThemeId(value: unknown): value is ThemeId {
  return value === "classic" || value === "glacier-blue";
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
