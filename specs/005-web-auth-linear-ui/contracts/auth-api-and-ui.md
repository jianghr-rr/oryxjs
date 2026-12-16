# Contracts: Better Auth HTTP Endpoints, Server Guards & Linear UI (Phase 2)

**Feature**: `specs/005-web-auth-linear-ui` | **Target Packages**: `@oryxjs/core` (minor optional context field), `@oryxjs/web`

---

## 1. HTTP Route Contracts (`apps/web/src/routes/`)

| Method & Path                               | Auth Policy                     | Response Contract                                 | Notes                                                                                            |
| ------------------------------------------- | ------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET / POST /api/auth/$`                    | Better Auth managed             | Better Auth JSON / 302 + `Set-Cookie`             | Delegates to `getAuth().handler(request)` (`tanstackStartCookies()` last)                        |
| `GET /api/v1/me`                            | Required (`requireAuthUser`)    | `ApiResponse<MeResponseData>`                     | `200` with `{ user }` when authenticated; `401 UNAUTHORIZED` + `x-trace-id` when unauthenticated |
| `GET /`, `/health`, `/info`, `/api/v1/ping` | Public                          | Unchanged                                         | Zero auth regression                                                                             |
| `GET /console`                              | `beforeLoad` session guard      | Renders Console or 302 `/login?redirect=/console` | Guarded by `getSession()` → `requireSession()`                                                   |
| `GET /login`                                | Public (redirects if signed in) | Renders Linear login page or 302 `callbackURL`    | `redirect` sanitized via `sanitizeRedirectPath`                                                  |

---

## 2. Server Modules (`apps/web/src/server/`)

- **`email.ts`** _(top-level browser guard)_:
  - `escapeHtml(value: string): string`
  - `parseSmtpConfig(env): SmtpConfig | null`
  - `sendMagicLinkEmail(to: string, url: string, deps?: SendMagicLinkDeps): Promise<void>`
- **`auth.ts`** _(top-level browser guard)_:
  - `createAuth(options?: CreateAuthOptions)`
  - `getAuth()`: lazily initialized singleton Better Auth instance
- **`session.ts`**:
  - `getSession`: `createServerFn({ method: "GET" })` reading request headers via `getRequest()` and returning `getAuth().api.getSession({ headers })` (returns `null` when signed out)
- **`require-auth.ts`** _(top-level browser guard)_:
  - `requireAuthUser(request: Request, deps?: { getSessionByHeaders?: ... }): Promise<AuthenticatedUser>` — throws `OryxError("UNAUTHORIZED")` when session/user missing; returns sanitized `AuthenticatedUser` (`id`, `name`, `email`, `image`, `emailVerified`)

---

## 3. Isomorphic & Client Modules (`apps/web/src/lib/` & `components/layout/`)

- **`lib/redirect.ts`**: `sanitizeRedirectPath(raw: unknown, fallback = "/console"): string`
- **`lib/require-session.ts`**: `requireSession<TSession>({ session, redirectTo }): TSession`
- **`lib/auth-client.ts`**: `authClient`, `signIn`, `signOut`, `useSession`
- **`components/layout/user-menu.tsx`**: `UserMenu` (`isPending` skeleton, signed-out "登录" link to `/login`, signed-in identity + "退出登录" invoking `signOut()` + `router.invalidate()`), integrated into `Navbar` and `ConsoleShell`.

---

## 4. Core Context Extension (`packages/core/src/context/request-context.ts`)

- `RequestContext` adds `readonly userId?: string` (backwards-compatible optional field).
