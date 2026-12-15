# Data Model & UI Contracts: Web Linear Design System (Phase 1)

**Feature**: `002-web-linear-design-system` | **Date**: 2026-12-15

> **Persistence Scope**: Phase 1 introduces **zero SQLite database tables**, **zero SQL migrations**, and **zero `.oryxjs/` workspace file changes**. All state modeled here lives strictly in browser client memory and `localStorage`.

---

## 1. Client Theme Preference Entities & Zod Schemas

```typescript
export const THEME_STORAGE_KEY = "oryxjs-theme" as const;

export const ThemePreferenceSchema = z.enum(["dark", "light", "system"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const ResolvedThemeSchema = z.enum(["dark", "light"]);
export type ResolvedTheme = z.infer<typeof ResolvedThemeSchema>;
```

### Validation & Fallback Rules

| Input Source                                         | Valid Values                                         | Invalid / Missing / Error Behavior                                                                                                                                |
| ---------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `localStorage.getItem("oryxjs-theme")`               | `"dark"`, `"light"`, `"system"`                      | `ThemePreferenceSchema.safeParse(raw)` fails → treated as `"system"` without throwing; storage `getItem`/`setItem` wrapped in `try/catch` for strict privacy mode |
| `window.matchMedia("(prefers-color-scheme: light)")` | `matches === true` → `"light"`, `false` → `"dark"`   | When `matchMedia` is undefined (SSR/Node) → resolves `"system"` deterministically to `"dark"`                                                                     |
| DOM Output (`document.documentElement`)              | `data-theme="dark" \| "light"` + `style.colorScheme` | Always updated synchronously by `<head>` init script and `ThemeProvider` state changes                                                                            |

### State Transitions

1. **Initial Load (`<head>` inline script)**: Reads `localStorage["oryxjs-theme"]` using strict literal comparison (`"dark"` or `"light"`); otherwise inspects `matchMedia("(prefers-color-scheme: light)")` and defaults to `"dark"`, writing `data-theme` and `colorScheme` before first paint.
2. **Hydration (`ThemeProvider`)**: Reads validated preference from `localStorage` (default `"system"`), resolves effective theme, synchronizes DOM attributes, and subscribes to `matchMedia` `"change"` (effective only when preference is `"system"`) and cross-tab `"storage"` events for `oryxjs-theme`.
3. **User Toggle (`setPreference` / `toggleTheme`)**: Validates new preference via `ThemePreferenceSchema`, persists to `localStorage`, and immediately updates `html[data-theme]` + `style.colorScheme`.

---

## 2. Core UI Primitive Contracts (`apps/web/src/components/ui/`)

| Component                                | Key Props & Variants                                                                                                                                       | Accessibility & Token Invariants                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                 | `variant?: "invert" \| "secondary" \| "primary" \| "ghost"`, `size?: "mini" \| "small" \| "default" \| "large"`, `loading?: boolean`, `disabled?: boolean` | Full pill (`rounded-full`), `active:scale-[0.97]`, `aria-busy={loading}`, disabled suppresses interaction, semantic token classes only        |
| `Badge`                                  | `variant?: "neutral" \| "accent" \| "success" \| "warning" \| "danger"`                                                                                    | `tabular-nums`, `accent` uses Indigo glass tint, `success` reserved for health/runtime                                                        |
| `StatusDot`                              | `status: "green" \| "blue" \| "yellow" \| "orange" \| "red"`, `pulse?: boolean`, `label?: string`                                                          | `aria-hidden` when decorative; `pulse` respects `prefers-reduced-motion: reduce`                                                              |
| `BentoGrid` / `BentoCard`                | `columns?: 2 \| 3`, `href?: string`, `title`, `description`, `meta?`                                                                                       | `gap-px bg-border-translucent-strong` hairline grid; `bg-bg-primary` card surface elevating on hover                                          |
| `CodeInline` / `CodeBlock`               | `CodeBlock`: `title?`, `status?`, `statusVariant?`, `code: string`                                                                                         | `JetBrains Mono Variable`, `tabular-nums`, `overflow-x-auto` preventing mobile overflow                                                       |
| `EmptyState` / `ErrorState` / `Skeleton` | `EmptyState`: `icon?`, `title`, `description`, `action?`; `ErrorState`: `title`, `message`, `onRetry?`                                                     | Error state uses `status-red` tokens without rendering stack traces or secrets                                                                |
| `ThemeToggle`                            | Optional `className`                                                                                                                                       | Renders current theme icon (`lucide-react` `Sun`/`Moon`, `strokeWidth={1.5}`) with explicit `aria-label` & `aria-pressed` / descriptive title |
