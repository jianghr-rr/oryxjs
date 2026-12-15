import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { z } from "zod";

export const THEME_STORAGE_KEY = "oryxjs-theme" as const;

export const ThemePreferenceSchema = z.enum(["dark", "light", "system"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const ResolvedThemeSchema = z.enum(["dark", "light"]);
export type ResolvedTheme = z.infer<typeof ResolvedThemeSchema>;

export interface ThemeContextValue {
  readonly preference: ThemePreference;
  readonly resolvedTheme: ResolvedTheme;
  readonly setPreference: (next: ThemePreference) => void;
  readonly toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** Parse unknown input into a validated ThemePreference, falling back to "system". */
export function parseThemePreference(value: unknown): ThemePreference {
  const parsed = ThemePreferenceSchema.safeParse(value);
  return parsed.success ? parsed.data : "system";
}

/** Resolve concrete visual theme from preference and OS light-mode match. */
export function resolveTheme(preference: ThemePreference, prefersLight: boolean): ResolvedTheme {
  if (preference === "dark" || preference === "light") {
    return preference;
  }
  return prefersLight ? "light" : "dark";
}

/** Safely read stored theme preference, ignoring storage access errors and invalid strings. */
export function readStoredTheme(storage?: Pick<Storage, "getItem"> | null): ThemePreference {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) {
      return "system";
    }
    return parseThemePreference(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/** Safely persist validated theme preference to client storage. */
export function writeStoredTheme(
  preference: ThemePreference,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const validated = parseThemePreference(preference);
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    target?.setItem(THEME_STORAGE_KEY, validated);
  } catch {
    // Ignore storage write errors in strict privacy or quota-limited environments.
  }
}

/** Read OS light-mode preference safely (returns false when matchMedia is unavailable). */
export function getSystemPrefersLight(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches;
}

/** Synchronize data-theme and color-scheme on the root document element. */
export function applyThemeToDocument(
  resolved: ResolvedTheme,
  root?: Pick<HTMLElement, "dataset" | "style"> | null,
): void {
  const target = root ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!target) {
    return;
  }
  target.dataset.theme = resolved;
  target.style.colorScheme = resolved;
}

/** Generate a synchronous pre-paint inline script that applies the resolved theme with zero FOUC. */
export function getThemeInitScript(): string {
  return `(function(){try{var k="${THEME_STORAGE_KEY}";var v=window.localStorage.getItem(k);var p=v==="dark"||v==="light"?v:"system";var l=typeof window.matchMedia==="function"&&window.matchMedia("(prefers-color-scheme: light)").matches;var r=p==="system"?(l?"light":"dark"):p;var d=document.documentElement;d.dataset.theme=r;d.style.colorScheme=r;}catch(e){var d=document.documentElement;d.dataset.theme="dark";d.style.colorScheme="dark";}})();`;
}

/** Provide reactive Dark/Light theme state synchronized with storage and OS preferences. */
export function ThemeProvider({ children }: { readonly children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [prefersLight, setPrefersLight] = useState<boolean>(false);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);

  const resolvedTheme = resolveTheme(preference, prefersLight);

  useEffect(() => {
    const initialPreference = readStoredTheme();
    const initialPrefersLight = getSystemPrefersLight();
    setPreferenceState(initialPreference);
    setPrefersLight(initialPrefersLight);
    setIsHydrated(true);
    applyThemeToDocument(resolveTheme(initialPreference, initialPrefersLight));
  }, []);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    applyThemeToDocument(resolvedTheme);
  }, [isHydrated, resolvedTheme]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: light)")
        : null;

    const handleMediaChange = (event: MediaQueryListEvent) => {
      setPrefersLight(event.matches);
    };

    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        setPreferenceState(parseThemePreference(event.newValue));
      }
    };

    mediaQuery?.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorageChange);

    return () => {
      mediaQuery?.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    const validated = parseThemePreference(next);
    setPreferenceState(validated);
    writeStoredTheme(validated);
    applyThemeToDocument(resolveTheme(validated, getSystemPrefersLight()));
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ResolvedTheme = resolvedTheme === "dark" ? "light" : "dark";
    setPreference(next);
  }, [resolvedTheme, setPreference]);

  const contextValue = useMemo<ThemeContextValue>(
    () => ({ preference, resolvedTheme, setPreference, toggleTheme }),
    [preference, resolvedTheme, setPreference, toggleTheme],
  );

  return createElement(ThemeContext.Provider, { value: contextValue }, children);
}

/** Access current theme preference, resolved theme, and switchers. */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return ctx;
}
