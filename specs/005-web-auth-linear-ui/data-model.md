# Data Model: Better Auth Authentication Loop & Linear Auth UI (Phase 2)

**Feature**: `specs/005-web-auth-linear-ui` | **Date**: 2026-12-16  
**Source of Truth**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) §4.1–§4.3, §6.1–§6.4

---

## 1. Database Schema Scope

- **Zero new tables or migrations in Phase 2**: Better Auth (`prismaAdapter(getDb(), { provider: "postgresql" })`) reuses the 4 Phase 1 models in `packages/storage/prisma/schema.prisma`:
  - `User` (`id`, `name`, `email`, `emailVerified`, `image`, `createdAt`, `updatedAt`)
  - `Session` (`id`, `expiresAt`, `token`, `ipAddress`, `userAgent`, `userId`, `createdAt`, `updatedAt`)
  - `Account` (`id`, `accountId`, `providerId`, `accessToken`, `refreshToken`, `idToken`, `accessTokenExpiresAt`, `refreshTokenExpiresAt`, `scope`, `password`, `userId`, `createdAt`, `updatedAt`)
  - `Verification` (`id`, `identifier`, `value`, `expiresAt`, `createdAt`, `updatedAt`)

---

## 2. Runtime Contracts & Zod Schemas (`apps/web`)

### 2.1 Auth Environment Schema (`apps/web/src/server/auth.ts`)

- `BETTER_AUTH_SECRET`: `z.string().min(32)` (never `VITE_` prefixed, never logged)
- `BETTER_AUTH_URL`: `z.string().url()`
- `GITHUB_CLIENT_ID`: `z.string().optional()` (enabled when paired with `GITHUB_CLIENT_SECRET`, or required when non-empty)
- `GITHUB_CLIENT_SECRET`: `z.string().optional()`
- `AUTH_ALLOWED_EMAILS`: `z.string().optional()` (parsed via `@oryxjs/storage` `parseAllowedEmails`)

### 2.2 SMTP Environment Schema (`apps/web/src/server/email.ts`)

- `EMAIL_HOST`: `z.string().trim().min(1)`
- `EMAIL_PORT`: `z.coerce.number().int().min(1).max(65535)` (`secure = port === 465`)
- `EMAIL_FROM`: `z.string().trim().min(1)`
- `EMAIL_PASSWORD`: `z.string().min(1)`
- Policy: Missing any field throws `OryxError("INTERNAL_ERROR")` when `NODE_ENV === "production"`, and logs only in `NODE_ENV === "development"` via `webLogger`.

### 2.3 API Response & UI Schemas

- **`meResponseDataSchema` (`apps/web/src/server/require-auth.ts` / `routes/api/v1/me.ts`)**:

  ```ts
  z.object({
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string().email(),
      image: z.string().nullable(),
      emailVerified: z.boolean(),
    }),
  })
  ```
- **`loginSearchSchema` (`apps/web/src/routes/login.tsx`)**:
  - `redirect`: optional string normalized by `sanitizeRedirectPath(raw, "/console")`.
- **`magicLinkFormSchema` (`apps/web/src/routes/login.tsx`)**:
  - `email`: `z.string().trim().email("请输入有效的邮箱地址")`.

---

## 3. `@oryxjs/core` Lightweight Context Extension

- **`RequestContext` (`packages/core/src/context/request-context.ts`)**:
  - Add optional `readonly userId?: string`.
  - `runWithRequestContext` accepts optional `userId?: string` cleanly while keeping existing `{ traceId?, profile? }` call sites 100% compatible.
