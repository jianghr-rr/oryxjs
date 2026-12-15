import { describe, expect, it } from "vitest";
import {
  applyThemeToDocument,
  getSystemPrefersLight,
  getThemeInitScript,
  parseThemePreference,
  ResolvedThemeSchema,
  readStoredTheme,
  resolveTheme,
  THEME_STORAGE_KEY,
  ThemePreferenceSchema,
  writeStoredTheme,
} from "./theme";

describe("theme schemas and helpers", () => {
  it("validates ThemePreferenceSchema and ResolvedThemeSchema literals", () => {
    expect(ThemePreferenceSchema.parse("dark")).toBe("dark");
    expect(ThemePreferenceSchema.parse("light")).toBe("light");
    expect(ThemePreferenceSchema.parse("system")).toBe("system");
    expect(ThemePreferenceSchema.safeParse("neon").success).toBe(false);

    expect(ResolvedThemeSchema.parse("dark")).toBe("dark");
    expect(ResolvedThemeSchema.parse("light")).toBe("light");
    expect(ResolvedThemeSchema.safeParse("system").success).toBe(false);
  });

  it("falls back safely to system on malformed or missing preference values", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("system")).toBe("system");
    expect(parseThemePreference("invalid-theme")).toBe("system");
    expect(parseThemePreference("")).toBe("system");
    expect(parseThemePreference(null)).toBe("system");
    expect(parseThemePreference(undefined)).toBe("system");
    expect(parseThemePreference(42)).toBe("system");
  });

  it("resolves theme preference deterministically with system fallback", () => {
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("light");
  });

  it("reads and writes storage safely and handles throwing storage in privacy mode", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    expect(readStoredTheme(mockStorage)).toBe("system");
    writeStoredTheme("light", mockStorage);
    expect(store.get(THEME_STORAGE_KEY)).toBe("light");
    expect(readStoredTheme(mockStorage)).toBe("light");

    store.set(THEME_STORAGE_KEY, "corrupted-json");
    expect(readStoredTheme(mockStorage)).toBe("system");

    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    expect(readStoredTheme(throwingStorage)).toBe("system");
    expect(() => writeStoredTheme("dark", throwingStorage)).not.toThrow();
  });

  it("defaults getSystemPrefersLight to false when window is absent", () => {
    expect(getSystemPrefersLight()).toBe(false);
  });

  it("applies data-theme and colorScheme onto target document element", () => {
    const fakeRoot = {
      dataset: {} as DOMStringMap,
      style: { colorScheme: "" } as CSSStyleDeclaration,
    };

    applyThemeToDocument("light", fakeRoot);
    expect(fakeRoot.dataset.theme).toBe("light");
    expect(fakeRoot.style.colorScheme).toBe("light");

    applyThemeToDocument("dark", fakeRoot);
    expect(fakeRoot.dataset.theme).toBe("dark");
    expect(fakeRoot.style.colorScheme).toBe("dark");
  });

  it("generates an allowlisted init script with zero eval or innerHTML", () => {
    const script = getThemeInitScript();

    expect(script).toContain(THEME_STORAGE_KEY);
    expect(script).toContain('"dark"');
    expect(script).toContain('"light"');
    expect(script).toContain("dataset.theme");
    expect(script).not.toContain("innerHTML");
    expect(script).not.toContain("eval(");
    expect(script).not.toContain("Function(");
  });
});
