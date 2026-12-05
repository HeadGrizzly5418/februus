import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { HeadingFont, PresetId, ThemeConfig, ThemePreset } from "./types.ts";
import { DEFAULT_THEME_CONFIG } from "./types.ts";
import { getPreset } from "./presets.ts";
import { applyTheme } from "./theme-engine.ts";

const STORAGE_KEY = "ua-theme";

interface ThemeContextValue {
  config: ThemeConfig;
  preset: ThemePreset;
  setPreset: (presetId: PresetId) => void;
  setAccent: (accentId: string) => void;
  setHeadingFont: (font: HeadingFont) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadFromLocalStorage(): ThemeConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.presetId === "string" && typeof parsed.accentId === "string") {
      return parsed as ThemeConfig;
    }
    return null;
  } catch {
    return null;
  }
}

function saveToLocalStorage(config: ThemeConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Storage full or unavailable — ignore
  }
}

function resolveInitialTheme(metaTheme?: ThemeConfig | null): ThemeConfig {
  return loadFromLocalStorage() ?? metaTheme ?? DEFAULT_THEME_CONFIG;
}

interface ThemeProviderProps {
  metaTheme?: ThemeConfig | null;
  /** When true, only supplies React context — does not call applyTheme on document.documentElement. */
  inheritParentTheme?: boolean;
  children: ReactNode;
}

export function ThemeProvider({
  metaTheme,
  inheritParentTheme = false,
  children,
}: ThemeProviderProps) {
  const [config, setConfig] = useState<ThemeConfig>(() =>
    inheritParentTheme ? DEFAULT_THEME_CONFIG : resolveInitialTheme(metaTheme),
  );
  const initialized = useRef(false);

  // Apply theme on mount and config changes (standalone dashboard only)
  useEffect(() => {
    if (inheritParentTheme) return;
    applyTheme(config);
    if (initialized.current) {
      saveToLocalStorage(config);
    }
    initialized.current = true;
  }, [config, inheritParentTheme]);

  // Update if metaTheme arrives later (async fetch) and no localStorage preference exists
  useEffect(() => {
    if (inheritParentTheme) return;
    if (metaTheme && !loadFromLocalStorage()) {
      setConfig(metaTheme);
    }
  }, [metaTheme, inheritParentTheme]);

  const setPreset = useCallback((presetId: PresetId) => {
    if (inheritParentTheme) return;
    setConfig((_prev) => {
      const newPreset = getPreset(presetId);
      return { presetId, accentId: newPreset.defaultAccentId };
    });
  }, [inheritParentTheme]);

  const setAccent = useCallback((accentId: string) => {
    if (inheritParentTheme) return;
    setConfig((prev) => ({ ...prev, accentId }));
  }, [inheritParentTheme]);

  const setHeadingFont = useCallback((font: HeadingFont) => {
    if (inheritParentTheme) return;
    setConfig((prev) => ({ ...prev, headingFont: font }));
  }, [inheritParentTheme]);

  const preset = inheritParentTheme
    ? { ...getPreset("dark-gold"), isDark: true }
    : getPreset(config.presetId);

  return (
    <ThemeContext.Provider value={{ config, preset, setPreset, setAccent, setHeadingFont }}>
      {children}
    </ThemeContext.Provider>
  );
}

const FALLBACK_THEME_CONTEXT: ThemeContextValue = {
  config: DEFAULT_THEME_CONFIG,
  preset: getPreset("dark-gold"),
  setPreset: () => {},
  setAccent: () => {},
  setHeadingFont: () => {},
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  return ctx ?? FALLBACK_THEME_CONTEXT;
}

/** Strict hook for components that must live inside ThemeProvider (e.g. ThemePicker). */
export function useThemeStrict(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
