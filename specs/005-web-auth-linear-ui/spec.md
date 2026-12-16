# Feature Specification: Better Auth Authentication Loop & Linear Auth UI (Phase 2)

**Feature Branch**: `feat/postgres-prisma7-storage` _(pending dedicated Phase 2 branch per `docs/Contributing.md`, e.g., `feat/web-auth-linear-ui`)_ | **Feature Dir**: `specs/005-web-auth-linear-ui`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "请用 /oryxjs-feature-dev 承接 docs/auth-and-database-design.md 的 Phase 2（认证闭环与 Linear UI）开发"

**Upstream Design & Governance References** _(link-by-reference — single source of truth; details are not duplicated here)_:

- Upstream Design Document: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) — specifically §1 (`G2`–`G4`, §1.2 Out of Scope), §2 (Monorepo Package Boundaries), §4.2–§4.3 (Auth/SMTP Env Contracts, `sanitizeRedirectPath`, `meResponseDataSchema`), §5.1–§5.2 (Auth Flows, Server-Only Barrier, Graceful Shutdown), §6.1–§6.4 (HTTP Endpoints, Better Auth Assembly, Linear UI), §7 (Secrets, HTML Escaping, Defense-in-Depth), §8 (`Q2`–`Q4`), §10.1–§10.3 (Test Stratification & Phase 2 Slice).
- Phase 1 Foundation Spec: [`specs/004-postgres-prisma7-storage/spec.md`](../004-postgres-prisma7-storage/spec.md) (`@oryxjs/storage` PostgreSQL + Prisma 7 client, `disconnectDb`, `parseAllowedEmails`, `isEmailAllowed`).
- Project Constitution: [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) (v2.0.0 — Principles I, III, IV, V, VI, VII & Architecture Constraints).
- UI Design Baseline: [`docs/web-linear-design-system.md`](../../docs/web-linear-design-system.md) & [`.agents/skills/oryxjs-ui-style/SKILL.md`](../../.agents/skills/oryxjs-ui-style/SKILL.md).

---

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Better Auth Core, GitHub OAuth + Magic Link SMTP & Allowlist Interception (Priority: P1) 🎯 MVP

As a self-hosted `oryxjs` operator, I want `@oryxjs/web` (`apps/web`) to mount Better Auth at `/api/auth/$` backed by `@oryxjs/storage` (`prismaAdapter(getDb(), { provider: "postgresql" })`), supporting GitHub OAuth and passwordless email magic links (`nodemailer` SMTP) with 7-day database sessions (1-day sliding refresh), optional `AUTH_ALLOWED_EMAILS` dual interception, strict production SMTP failure enforcement, and `disconnectDb()` graceful shutdown, so that authenticated identities are persisted securely in PostgreSQL without leaking secrets or breaking offline builds.

**Why this priority**: Establishes the core authentication engine, SMTP delivery policy, allowlist enforcement, and DB session lifecycle that route guards, API endpoints, and UI rely upon.

**Independent Test**: Can be independently verified by offline Vitest unit tests (`email.test.ts` validating HTML link escaping, production missing-SMTP rejection, and dev `pino` logging without `console.log`) and PostgreSQL 16 integration tests (`auth.integration.test.ts` validating `AUTH_ALLOWED_EMAILS` interception across `sendMagicLink` and Better Auth `databaseHooks`).

**Acceptance Scenarios**:

1. **Given** `NODE_ENV=production` with incomplete SMTP environment variables (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_FROM`, `EMAIL_PASSWORD`), **When** `sendMagicLinkEmail` is invoked, **Then** it throws an explicit `OryxError` without logging the magic link URL or sending mail.
2. **Given** `NODE_ENV=development` with no SMTP configuration, **When** `sendMagicLinkEmail` is invoked, **Then** it emits the magic link only via structured `pino` logger (`webLogger`) and never calls `console.log`, while configured SMTP deliveries escape HTML entities (`&`, `"`, `'`, `<`, `>`) in the rendered template.
3. **Given** `AUTH_ALLOWED_EMAILS` is configured, **When** an unlisted email requests a magic link or completes a GitHub OAuth callback, **Then** `sendMagicLink` and Better Auth `databaseHooks` (`user.create.before` / `session.create.before`) reject the request before creating a `User`, `Session`, or `Verification` record.
4. **Given** `apps/web/server/start.mjs` receives `SIGINT` or `SIGTERM`, **When** the HTTP server finishes closing within the 10-second shutdown window, **Then** `disconnectDb()` from `@oryxjs/storage` is awaited to release PostgreSQL connections cleanly.

---

### User Story 2 - Route Guard (`/console`), Server Defense-in-Depth (`requireAuthUser`) & `GET /api/v1/me` (Priority: P2)

As an `oryxjs` operator, I want `/console` to enforce authentication in `beforeLoad` (redirecting unauthenticated visitors to `/login?redirect=/console` via sanitized path helpers), protected server entrypoints (`requireAuthUser()` and `GET /api/v1/me`) to verify database sessions independently of client state using standard `ApiResponse` envelopes, and public routes (`/`, `/health`, `/info`, `/api/v1/ping`) to remain accessible without login, so that private operational views and APIs are protected in depth against bypasses and open redirects.

**Why this priority**: Enforces server-first and route-level security (`Q2`, §5.2, §7) while keeping existing node liveness and landing routes non-regressing.

**Independent Test**: Can be independently verified via offline Vitest unit tests for `sanitizeRedirectPath` (blocking `//`, `http:`, `https:`, `\r`, `\n`), `requireSession` (redirect vs pass-through), `requireAuthUser` / `GET /api/v1/me` (`401 UNAUTHORIZED` when unauthenticated vs `200` sanitized user payload when authenticated), and `@oryxjs/core` `RequestContext` optional `userId`.

**Acceptance Scenarios**:

1. **Given** an unauthenticated request to `/console`, **When** TanStack Router runs `beforeLoad`, **Then** `getSession()` → `requireSession({ session, redirectTo: "/console" })` throws a redirect to `/login?redirect=/console` before rendering private console panels.
2. **Given** an unauthenticated request to `GET /api/v1/me`, **When** `withApiHandler` invokes `requireAuthUser(request)`, **Then** the endpoint returns HTTP `401` with standard `ApiResponse` (`code: "UNAUTHORIZED"`, `x-trace-id` header) and zero sensitive fields.
3. **Given** an authenticated request carrying a valid Better Auth session cookie to `GET /api/v1/me`, **When** `requireAuthUser(request)` resolves the user, **Then** the endpoint returns HTTP `200` with `meResponseDataSchema` (`id`, `name`, `email`, `image`, `emailVerified`).
4. **Given** unauthenticated requests to `/`, `/health`, `/info`, and `/api/v1/ping?echo=ok`, **When** handled by `@oryxjs/web`, **Then** all four routes succeed with HTTP `200`.

---

### User Story 3 - Linear-Styled `/login` Page & `UserMenu` Integration (Priority: P3)

As an `oryxjs` user, I want a Linear dual-theme `/login` page (offering "使用 GitHub 登录" and an email magic link form covering `idle`, `loading`/`sending`, `sent`, `error`, and `forbidden` allowlist rejection states, plus automatic redirect when already signed in) and a `UserMenu` component integrated into both the homepage `Navbar` and `ConsoleShell` (`isPending` skeleton, signed-out login entry, signed-in user identity + sign-out button refreshing router state), so that signing in and out feels cohesive, responsive, and accessible in both Dark and Light themes.

**Why this priority**: Completes the end-to-end user-facing login/logout loop strictly adhering to Linear visual tokens and dual-theme standards.

**Independent Test**: Can be independently verified by SSR markup & token unit tests (`-login.test.tsx`, `user-menu.test.tsx`, plus regression checks on `ui.test.tsx`, `index.test.tsx`, `-console.test.tsx`), `pnpm verify` + `pnpm build`, and live local browser inspection across Dark/Light themes and `1440×900` / `390×844` viewports.

**Acceptance Scenarios**:

1. **Given** an unauthenticated visitor opens `/login?redirect=/console`, **When** the page renders in Dark or Light mode, **Then** it displays a centered Linear card using semantic theme tokens (zero hardcoded `bg-neutral-950` / `text-white`), a GitHub OAuth sign-in action, and an email magic link form.
2. **Given** an already-authenticated user navigates to `/login?redirect=/console`, **When** `beforeLoad` checks `getSession()`, **Then** the router redirects immediately to the sanitized `callbackURL` (`/console` by default).
3. **Given** a signed-in user views `/` (`Navbar`) or `/console` (`ConsoleShell`), **When** `UserMenu` renders, **Then** it shows the user's name/email and an explicit "退出登录" button that calls `signOut()`, invokes `router.invalidate()`, and transitions back to the signed-out "登录" entry.

---

### Edge Cases

- **Open Redirect injection**: Queries such as `/login?redirect=//evil.com`, `/login?redirect=https://evil.com`, `/login?redirect=/\r\n`, or non-string values MUST fall back to `"/console"` in `sanitizeRedirectPath`.
- **Offline CI build & unit tests (`pnpm verify` / `pnpm build`)**: Importing server routes or auth modules during `vite build` or offline Vitest runs without `DATABASE_URL`, `BETTER_AUTH_SECRET`, or SMTP vars MUST NOT throw at module import time (`getAuth()` initializes lazily).
- **Standalone SSR component tests**: Existing `ui.test.tsx`, `index.test.tsx`, and `-console.test.tsx` render `Navbar`, `HomePage`, and `ConsolePage` with `renderToStaticMarkup` outside `<RouterProvider>`; `UserMenu` MUST degrade gracefully when router context is absent.
- **Unconnected DB on shutdown**: In `apps/web/server/start.mjs`, calling `disconnectDb()` during `SIGINT`/`SIGTERM` when `getDb()` was never initialized MUST resolve cleanly without preventing exit `0`.
- **No Phase 3 or out-of-scope leakage**: Phase 2 MUST NOT modify `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, `docs/Deployment.md`, `apps/cli`, `packages/{provider,memory,tool}`, or Prisma schema/migrations.

---

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: `@oryxjs/web` MUST add `@oryxjs/storage` (`workspace:*`), `better-auth`, and `nodemailer` (`@types/nodemailer` in `devDependencies`) and lazily instantiate Better Auth (`getAuth()` / `createAuth()`) in `apps/web/src/server/auth.ts` with a top-level browser import guard.
- **FR-002**: `auth.ts` MUST configure `prismaAdapter(getDb(), { provider: "postgresql" })`, 7-day sessions with 1-day `updateAge`, `socialProviders.github`, and `plugins: [magicLink({ sendMagicLink }), tanstackStartCookies()]` with `tanstackStartCookies()` strictly last.
- **FR-003**: `auth.ts` MUST enforce optional `AUTH_ALLOWED_EMAILS` allowlist checks (via `parseAllowedEmails` / `isEmailAllowed` from `@oryxjs/storage`) both before sending magic links in `sendMagicLink` and inside Better Auth `databaseHooks.user.create.before` & `databaseHooks.session.create.before`.
- **FR-004**: `apps/web/src/routes/api/auth/$.ts` MUST mount Better Auth `GET` and `POST` handlers at `/api/auth/$`.
- **FR-005**: `apps/web/src/server/email.ts` MUST enforce a top-level browser guard, escape `&`, `"`, `'`, `<`, `>` in magic-link URLs, send via `nodemailer` when all SMTP vars (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_FROM`, `EMAIL_PASSWORD`) are valid, throw `OryxError` (`INTERNAL_ERROR`) when `NODE_ENV === "production"` lacks complete SMTP configuration, and log via `webLogger` (never `console.log`) ONLY when `NODE_ENV === "development"`.
- **FR-006**: `apps/web/src/lib/redirect.ts` MUST export pure `sanitizeRedirectPath(raw, fallback = "/console")` permitting only safe same-origin relative paths starting with a single `/` (excluding `//`, protocols, and control characters).
- **FR-007**: `apps/web/src/lib/require-session.ts` MUST export pure `requireSession({ session, redirectTo })` throwing TanStack Router `redirect({ to: "/login", search: { redirect } })` when `session` is nullish.
- **FR-008**: `apps/web/src/server/session.ts` MUST expose `getSession` (`createServerFn({ method: "GET" })` reading request headers via `getRequest()`), and `apps/web/src/server/require-auth.ts` MUST expose `requireAuthUser(request?)` throwing `OryxError("UNAUTHORIZED")` when unauthenticated.
- **FR-009**: `apps/web/src/routes/api/v1/me.ts` MUST implement `GET /api/v1/me` wrapped in `withApiHandler`, validating and returning `meResponseDataSchema` (`ApiResponse<{ user: ... }>`), and returning HTTP `401` (`UNAUTHORIZED`) when unauthenticated.
- **FR-010**: `@oryxjs/core` `RequestContext` and `runWithRequestContext` MAY add optional `userId?: string` cleanly without breaking any existing callers or signatures.
- **FR-011**: `apps/web/src/routes/console.tsx` MUST add a `beforeLoad` guard calling `getSession()` → `requireSession({ session, redirectTo: "/console" })`.
- **FR-012**: `apps/web/src/lib/auth-client.ts` MUST export `authClient`, `signIn`, `signOut`, and `useSession` using `createAuthClient` + `magicLinkClient()`.
- **FR-013**: `apps/web/src/routes/login.tsx` MUST implement the Linear dual-theme login page with sanitized `redirect` search handling, `beforeLoad` redirect when already signed in, GitHub OAuth action (`idle` / `loading` / `error`), and Magic Link form (`idle` / `sending` / `sent` / `error` / `forbidden`).
- **FR-014**: `apps/web/src/components/layout/user-menu.tsx` MUST implement `UserMenu` (`isPending` skeleton, signed-out login link, signed-in display + `signOut()` + `router.invalidate()`), integrated into both `Navbar` and `ConsoleShell` while remaining SSR-safe without `RouterProvider`.
- **FR-015**: `apps/web/server/start.mjs` MUST call `disconnectDb()` from `@oryxjs/storage` during `SIGINT`/`SIGTERM` graceful shutdown inside the 10-second timeout guard.
- **FR-016**: Phase 2 MUST include offline Vitest unit tests (`redirect.test.ts`, `require-session.test.ts`, `email.test.ts`, `-me.test.ts`, `user-menu.test.tsx`, `-login.test.tsx`, core `userId` context test) run by `pnpm verify`, and a real-PostgreSQL integration test (`auth.integration.test.ts`) run by `pnpm --filter @oryxjs/web test:integration`, while preserving `/`, `/health`, `/info`, and `/api/v1/ping` public access.

### Key Entities

- **AuthSession**: Better Auth session payload (`session` + `user`) resolved server-side from request cookies or client-side via `useSession()`.
- **AuthenticatedUser**: Sanitized user projection (`id`, `name`, `email`, `image`, `emailVerified`) returned by `requireAuthUser()` and `GET /api/v1/me`.
- **SmtpConfig**: Validated SMTP credentials (`host`, `port`, `from`, `password`) parsed via Zod.
- **AuthEnvConfig**: Validated runtime auth config (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, optional `AUTH_ALLOWED_EMAILS`).

---

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: All offline unit tests in `@oryxjs/core` and `@oryxjs/web` pass 100% under `pnpm verify` without PostgreSQL, SMTP, or GitHub credentials.
- **SC-002**: `pnpm --filter @oryxjs/web test:integration` passes 100% against Docker `postgres:16-alpine`, verifying Better Auth + `AUTH_ALLOWED_EMAILS` interception (`sendMagicLink` and `databaseHooks`).
- **SC-003**: `pnpm verify` (`biome check` → `typecheck` → `test` → `audit`) and `pnpm build` succeed cleanly with zero errors, zero skipped assertions, and zero `@ts-ignore` / `as any` / `console.*` violations.
- **SC-004**: Running local `@oryxjs/web` against PostgreSQL demonstrates unauthenticated `/console` → `/login?redirect=%2Fconsole` redirect, `GET /api/v1/me` HTTP `401 UNAUTHORIZED`, and `/`, `/health`, `/info`, `/api/v1/ping` HTTP `200 OK`.
- **SC-005**: `/login`, `Navbar` (`UserMenu`), and `ConsoleShell` (`UserMenu`) render cleanly in both Dark and Light themes at `1440×900` and `390×844` with zero horizontal overflow or console errors.
- **SC-006**: `Dockerfile`, `.github/workflows/deploy.yml`, `deploy/`, `docs/Deployment.md`, `apps/cli`, and `packages/{provider,memory,tool}` remain completely unmodified in Phase 2.

---

## Assumptions

- Phase 1 (`@oryxjs/storage` + Docker `postgres:16-alpine` + initial migration) is present and verified.
- Real GitHub OAuth App callback and real QQ/163 SMTP delivery require external credentials (`TBD-1` / `TBD-3`) and are tracked explicitly as manual real-environment verification items separate from automated Vitest runs.
