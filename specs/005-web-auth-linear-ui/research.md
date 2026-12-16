# Phase 0 Research: Better Auth Authentication Loop & Linear Auth UI (Phase 2)

**Feature**: `specs/005-web-auth-linear-ui` | **Date**: 2026-12-16  
**Upstream Design**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) (§4.2–§4.3, §5.1–§5.2, §6.1–§6.4, §7, §8 Q2–Q4, §10.1, §10.3)

---

## R1: Lazy `getAuth()` Initialization for Offline CI Build & Unit Tests

- **Decision**: Expose `createAuth()` and a lazily cached `getAuth()` in `apps/web/src/server/auth.ts` (with top-level `Reflect.get(globalThis, "window") !== undefined` server-only barrier), rather than eagerly executing `betterAuth(...)` at module evaluation time.
- **Rationale**: `vite build` (`pnpm build`) and offline unit tests (`pnpm verify`) import route files (`/api/auth/$`, `/api/v1/me`, `/console`) without `DATABASE_URL`, `BETTER_AUTH_SECRET`, or `BETTER_AUTH_URL` configured. Eager initialization would call `getDb()` or validate secrets at import time and fail CI. Lazy `getAuth()` validates required runtime auth environment variables cleanly on first request while keeping `vite build` and offline unit tests 100% green.

---

## R2: Better Auth `tanstackStartCookies()` Ordering & `.d.ts` Verification

- **Decision**: Configure `betterAuth({ database: prismaAdapter(getDb(), { provider: "postgresql" }), ... })` with `plugins: [magicLink({ sendMagicLink }), tanstackStartCookies()]` where `tanstackStartCookies()` is strictly LAST. Inspect `.d.ts` definitions in `node_modules/better-auth` (`index`, `adapters/prisma`, `plugins`, `tanstack-start`, `react`, `api`) and `node_modules/@types/nodemailer` before implementing `auth.ts`, `email.ts`, and `auth-client.ts`.
- **Rationale**: `tanstackStartCookies()` wraps Better Auth responses for TanStack Start cookie forwarding (`Set-Cookie`) and must run after all other plugins. Verifying real `.d.ts` signatures prevents type drift (especially `APIError` signature and `databaseHooks` context types).

---

## R3: Strict SMTP Delivery Policy, HTML Escaping & Zero `console.log` (`Q3` / `C3`)

- **Decision**: Implement `apps/web/src/server/email.ts` using Zod-validated SMTP environment variables (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_FROM`, `EMAIL_PASSWORD`), escaping `&`, `"`, `'`, `<`, `>` in magic-link URLs before embedding into HTML, throwing `OryxError("INTERNAL_ERROR")` in `NODE_ENV === "production"` when SMTP configuration is incomplete, and logging via `webLogger.info` (never `console.log`) ONLY when `NODE_ENV === "development"`. Accept an injectable `sendMail` / `createTransport` dependency for unit testing.
- **Rationale**: Satisfies `C3` / `Q3`, Biome `noConsole: "error"`, and Constitution Principle IV (never degrade to logging production magic-link tokens).

---

## R4: SSR-Safe `UserMenu` Without Requiring `RouterProvider` in Markup Unit Tests

- **Decision**: In `apps/web/src/components/layout/user-menu.tsx`, read the router optionally (e.g., `useRouter({ warn: false })` or checking whether router context exists — verified against `@tanstack/react-router` `.d.ts` before coding) so `UserMenu` calls `await router.invalidate()` after `signOut()` in live browser sessions while degrading cleanly when `Navbar`, `LandingShell`, `HomePage`, or `ConsolePage` are rendered via `renderToStaticMarkup` in existing Vitest suites (`ui.test.tsx`, `index.test.tsx`, `-console.test.tsx`).
- **Rationale**: Preserves 100% backward compatibility with existing Phase 1/2 UI unit tests without weakening assertions or requiring test harness rewrites.

---

## R5: Offline Unit Tests vs Real-PostgreSQL Auth Hook Integration Tests

- **Decision**: Exclude `src/**/*.integration.test.ts` from `apps/web/vitest.config.ts` (executed by `pnpm test` / `pnpm verify`), and add `apps/web/vitest.integration.config.ts` (`test:integration`) to test `createAuth()` + `AUTH_ALLOWED_EMAILS` interception (`sendMagicLink` and `databaseHooks`) against real Docker `postgres:16-alpine`.
- **Rationale**: Matches `@oryxjs/storage` test stratification and Constitution Principle VI — offline CI runs unit tests deterministically without DB, while real DB hook persistence is verified via `test:integration`.

---

## R6: Graceful Shutdown DB Cleanup in `apps/web/server/start.mjs`

- **Decision**: Import `disconnectDb` from `@oryxjs/storage` in `apps/web/server/start.mjs` and invoke `await disconnectDb()` inside `shutdown(signal)` after `await server.close()` within the existing 10-second timeout guard.
- **Rationale**: Ensures PostgreSQL connection pools opened by Better Auth / `@oryxjs/storage` drain cleanly on `SIGINT`/`SIGTERM`, and remains a safe no-op when no DB requests occurred.
