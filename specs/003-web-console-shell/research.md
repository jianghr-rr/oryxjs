# Research: Web Linear Console Shell & Real Node Observability Console (Phase 2)

**Feature**: `003-web-console-shell` | **Date**: 2026-12-15

## 1. Decision: Native HTML `<dialog>` for `Dialog` & `Drawer` (`TBD-2`)

- **Decision**: Implement `Dialog` and mobile `Drawer` using native HTML `<dialog>` elements controlled via `useRef<HTMLDialogElement>` + `useEffect` (`showModal()` when `open` is true, `close()` when false), handling `onCancel` (Escape key) and backdrop click (`event.target === dialogRef.current`).
- **Rationale**: Zero third-party dependencies, built-in top-layer stacking above `z-index` headers, native `Escape` dismissal, and native inert background behavior. Guarding `showModal()`/`close()` strictly inside `useEffect` guarantees SSR safety (`renderToStaticMarkup` never invokes DOM methods).
- **Biome Consideration**: Biome's `a11y/useKeyWithClickEvents` or `noStaticElementInteractions` can flag click handlers on `<dialog>`; clicking `<dialog>` backdrop can use `onMouseDown` comparing `e.target === e.currentTarget` or an explicit backdrop button / close button, verified directly with `./node_modules/.bin/biome check`.

## 2. Decision: TanStack Query + Zod-Validated `console-api` for Real Telemetry (`TBD-1`)

- **Decision**: Fetch `/health`, `/info`, and `/metrics` via `useQuery` from `@tanstack/react-query` (already mounted in `apps/web/src/routes/__root.tsx`) and execute interactive `GET /api/v1/ping` probes via `probeApiPing({ echo, signal })` in `apps/web/src/lib/console-api.ts`.
- **Rationale**: Reuses the existing `QueryClientProvider`, cleanly passes `signal` (`AbortSignal`) on unmount/refetch, validates all JSON payloads with Zod v4, and displays real HTTP status, round-trip `performance.now()` latency, and `x-trace-id` header without fabricating data.

## 3. Decision: Lightweight Prometheus Text Exposition Parser

- **Decision**: Parse Prometheus text from `/metrics` in `parsePrometheusMetrics(rawText)` inside `apps/web/src/lib/console-api.ts`, grouping `# HELP` and `# TYPE` metadata with metric sample lines (`metricName{labels} value`) into `PrometheusMetricFamily[]`.
- **Rationale**: Allows instant client-side keyword search, tabular alignment (`tabular-nums`), and `Dialog` family inspection without requiring external parser libraries.

## 4. Decision: Route Test File Naming (`-console.test.tsx`)

- **Decision**: Name the new route test `apps/web/src/routes/-console.test.tsx` (using TanStack Router's default `routeFileIgnorePrefix: "-"`).
- **Rationale**: Eliminates the TanStack Router Vite build warning seen in Phase 1 (`Route file ... does not export a Route`) while remaining matched by `apps/web/vitest.config.ts` (`src/**/*.test.tsx`).
