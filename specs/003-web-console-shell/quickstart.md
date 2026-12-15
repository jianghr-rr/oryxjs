# Quickstart Validation Guide: Web Linear Console Shell (Phase 2)

**Feature**: `003-web-console-shell` | **Upstream Design**: [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md)

---

## 1. Automated Verification

Run inside `/Users/jianghaoran/github/oryxjs`:

```bash
pnpm verify
pnpm build
```

**Expected outcome**: Biome check, TypeScript typecheck, Vitest (`console-api.test.ts`, `console-ui.test.tsx`, `-console.test.tsx`, `ui.test.tsx`, `index.test.tsx`, and existing suites), `pnpm audit`, and Vite Client + SSR build all pass with exit code `0`.

---

## 2. Live Production Server & Browser Verification (`/console`)

Start `@oryxjs/web` in production mode:

```bash
NODE_ENV=production HOST=127.0.0.1 PORT=3000 node apps/web/server/start.mjs
```

Verify in browser:

1. **Homepage Entry (`/`)**: Open `http://127.0.0.1:3000/`, verify Chinese navigation (`控制台` in topbar/footer and `进入控制台` CTA), and click into `/console`.
2. **Overview View (`节点概览`)**: Verify real `/health` uptime/timestamp, `/info` name/version, and `/metrics` count load cleanly; verify upcoming kernel modules (`Agents`, `Sessions`, `Memory`, `Tools`, `Audit`) display read-only `敬请期待` labels with zero fabricated data.
3. **Interactive Ping Probe (`接口探测`)**: Switch to `接口探测`, enter a custom `echo` parameter, trigger probe, and verify real HTTP status, measured latency (`ms`), `x-trace-id`, and JSON payload render inside `AuditLogBlock`.
4. **Prometheus Metrics & Dialog (`指标观测`)**: Switch to `指标观测`, filter by keyword (e.g., `process_cpu`), open a metric detail `Dialog`, and verify closing via `Escape` and close button.
5. **Dual Theme & Mobile Drawer (`390×844`)**: Toggle Dark ↔ Light themes in `/console` topbar and open/close the mobile sidebar `Drawer` at `390×844` with zero horizontal document overflow and zero console errors.
