# Data Model: PostgreSQL + Prisma 7 Database Foundation (Phase 1)

**Feature**: `specs/004-postgres-prisma7-storage` | **Date**: 2026-12-16  
**Source of Truth**: [`docs/auth-and-database-design.md`](../../docs/auth-and-database-design.md) §4.1–§4.3

---

## 1. Prisma 7 Configuration (`packages/storage/prisma/schema.prisma`)

- **Generator (`client`)**:
  - `provider = "prisma-client"`
  - `output = "../src/generated/prisma"`
  - `moduleFormat = "esm"`
  - `runtime = "nodejs"`
- **Datasource (`db`)**:
  - `provider = "postgresql"` (no `url` field; CLI reads `DIRECT_URL` via `packages/storage/prisma.config.ts`, runtime connects via `@prisma/adapter-pg` using `DATABASE_URL`).
- **Scope Boundary**: Zero Agent kernel tables (`llm_calls`, `tool_invocations`, `AgentSession`) are created in Phase 1; they will evolve on this same `schema.prisma` via future migrations.

---

## 2. Relational Entities (Better Auth Core Tables)

### `User`

Unique root identity for authenticated users.

| Field           | Prisma Type | Constraints & Defaults | Notes                             |
| --------------- | ----------- | ---------------------- | --------------------------------- |
| `id`            | `String`    | `@id @default(cuid())` | Primary key                       |
| `name`          | `String`    | Required               | Display name                      |
| `email`         | `String`    | `@unique`              | Unique login/allowlist identifier |
| `emailVerified` | `Boolean`   | `@default(false)`      | Verified state                    |
| `image`         | `String?`   | Optional               | Avatar URL                        |
| `createdAt`     | `DateTime`  | `@default(now())`      | Creation timestamp                |
| `updatedAt`     | `DateTime`  | `@updatedAt`           | Last update timestamp             |
| `sessions`      | `Session[]` | 1:N relation           | Owned sessions                    |
| `accounts`      | `Account[]` | 1:N relation           | Linked OAuth/credential accounts  |

### `Session`

Database-backed login session.

| Field       | Prisma Type | Constraints & Defaults                                    | Notes                 |
| ----------- | ----------- | --------------------------------------------------------- | --------------------- |
| `id`        | `String`    | `@id @default(cuid())`                                    | Primary key           |
| `expiresAt` | `DateTime`  | Required                                                  | Expiration timestamp  |
| `token`     | `String`    | `@unique`                                                 | Session token         |
| `ipAddress` | `String?`   | Optional                                                  | Client IP             |
| `userAgent` | `String?`   | Optional                                                  | Client user agent     |
| `createdAt` | `DateTime`  | `@default(now())`                                         | Creation timestamp    |
| `updatedAt` | `DateTime`  | `@updatedAt`                                              | Last update timestamp |
| `userId`    | `String`    | FK → `User.id` (`onDelete: Cascade`), `@@index([userId])` | Owner user ID         |

### `Account`

Linked OAuth provider or credential account.

| Field                   | Prisma Type | Constraints & Defaults                                    | Notes                             |
| ----------------------- | ----------- | --------------------------------------------------------- | --------------------------------- |
| `id`                    | `String`    | `@id @default(cuid())`                                    | Primary key                       |
| `accountId`             | `String`    | Required                                                  | Provider account identifier       |
| `providerId`            | `String`    | Required                                                  | Provider key (e.g., `"github"`)   |
| `accessToken`           | `String?`   | Optional                                                  | OAuth access token                |
| `refreshToken`          | `String?`   | Optional                                                  | OAuth refresh token               |
| `idToken`               | `String?`   | Optional                                                  | OIDC ID token                     |
| `accessTokenExpiresAt`  | `DateTime?` | Optional                                                  | Access token expiry               |
| `refreshTokenExpiresAt` | `DateTime?` | Optional                                                  | Refresh token expiry              |
| `scope`                 | `String?`   | Optional                                                  | Granted OAuth scope               |
| `password`              | `String?`   | Optional                                                  | Reserved Better Auth schema field |
| `createdAt`             | `DateTime`  | `@default(now())`                                         | Creation timestamp                |
| `updatedAt`             | `DateTime`  | `@updatedAt`                                              | Last update timestamp             |
| `userId`                | `String`    | FK → `User.id` (`onDelete: Cascade`), `@@index([userId])` | Owner user ID                     |

### `Verification`

Standalone verification token store (Magic Link flow may trigger before `User` exists).

| Field        | Prisma Type | Constraints & Defaults  | Notes                        |
| ------------ | ----------- | ----------------------- | ---------------------------- |
| `id`         | `String`    | `@id @default(cuid())`  | Primary key                  |
| `identifier` | `String`    | `@@index([identifier])` | Email or verification target |
| `value`      | `String`    | Required                | Verification token payload   |
| `expiresAt`  | `DateTime`  | Required                | Expiration timestamp         |
| `createdAt`  | `DateTime`  | `@default(now())`       | Creation timestamp           |
| `updatedAt`  | `DateTime`  | `@updatedAt`            | Last update timestamp        |

---

## 3. Domain Validation & Pure Models

- **`databaseUrlSchema` (Zod v4)**:
  - Accepts non-empty `string`, rejects missing/empty strings and non-`postgresql://` / non-`postgres://` URLs, and rejects malformed URLs without echoing credentials in error messages.
- **`AllowedEmailSet` (`ReadonlySet<string> | null`)**:
  - `parseAllowedEmails(raw)`: splits on `,`, trims whitespace, lowercases non-empty entries; returns `null` when `raw` is `undefined` or produces zero non-empty entries (meaning allowlist disabled).
  - `isEmailAllowed(email, allowed)`: returns `true` when `allowed === null`; otherwise returns `allowed.has(email.trim().toLowerCase())`.
