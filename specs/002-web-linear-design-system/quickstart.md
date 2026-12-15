# Quickstart Validation Guide: Web Linear Design System (Phase 1)

**Feature**: `002-web-linear-design-system` | **Upstream Design**: [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md)

---

## 1. Prerequisites

- Node.js `>= 22.13` and `pnpm@11.5.2`.
- Phase 1 dependencies approved and installed in `apps/web` (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `lucide-react`, `clsx`, `tailwind-merge`).

---

## 2. Automated Verification (Single-Package & Full Repo Gates)

Run inside `/Users/jianghaoran/github/oryxjs`:

```bash
# 1. @oryxjs/web package-level checks
pnpm --filter @oryxjs/web typecheck
pnpm --filter @oryxjs/web test
pnpm --filter @oryxjs/web build

# 2. Full monorepo gates (Biome check -> turbo typecheck -> turbo test -> pnpm audit) + full build
pnpm verify
pnpm build
```

**Expected outcome**: All commands exit `0`, Biome reports zero warnings/errors, TypeScript passes with zero `any`/`@ts-ignore`, and all Vitest suites in `packages/*` and `apps/*` pass without skipped tests.

---

## 3. Local Production Server & Endpoint Smoke Check

Verify existing observability and API endpoints remain 100% intact after the UI redesign:

```bash
pnpm build
NODE_ENV=production pnpm start
```

In a second terminal:

```bash
curl -fsS http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/info
curl -fsS http://127.0.0.1:3000/metrics | head -n 20
curl -fsS "http://127.0.0.1:3000/api/v1/ping?echo=ok"
```

---

## 4. Browser Visual, No-Flash & Offline Font Acceptance (Manual / Browser Layer)

Open `http://127.0.0.1:3000/` in a browser:

1. **Dark & Light Themes**:
   - Inspect initial load at `1440×900`: `#08090a` canvas (Dark) or `#ffffff` canvas (Light), glassmorphic navbar, two-tone Hero heading, inverted/glass CTAs, and 3-column `1px` hairline Bento grid.
   - Click the topbar theme toggle → entire page switches immediately between Dark and Light with legible WCAG AA contrast on all text, borders, and code blocks.
2. **Zero-FOUC Hard Refresh**:
   - With Light mode active, press `Cmd+Shift+R` (`Ctrl+Shift+R`) → confirm no initial Dark flash before Light renders (and vice versa in Dark mode).
3. **Offline Self-Hosted Fonts**:
   - Open DevTools → Network → Filter `Font` → reload → confirm `Inter` and `JetBrains Mono` woff2 files load from `127.0.0.1:3000` with **0 external requests**.
4. **Responsive & Accessibility Checks**:
   - Resize to `390×844` → confirm zero horizontal document overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
   - Press `Tab` across links, `ThemeToggle`, CTA buttons, and Bento cards → verify clear `2px` Indigo focus rings.
   - Enable `prefers-reduced-motion: reduce` → confirm transitions/pulses stop or settle immediately.
