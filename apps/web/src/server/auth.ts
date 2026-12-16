import { OryxError } from "@oryxjs/core";
import { getDb, isEmailAllowed, type PrismaClient, parseAllowedEmails } from "@oryxjs/storage";
import { APIError, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { createAuthMiddleware } from "better-auth/api";
import { magicLink } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { z } from "zod";
import { sendMagicLinkEmail } from "~/server/email";

if (Reflect.get(globalThis, "window") !== undefined) {
  throw new Error("~/server/auth is server-only and must not be imported in client code");
}

const authEnvSchema = z.object({
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().url("BETTER_AUTH_URL must be a valid URL"),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
});

export interface CreateAuthOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly db?: PrismaClient;
  readonly sendMagicLink?: (to: string, url: string) => Promise<void>;
}

const GLOBAL_AUTH_KEY = Symbol.for("oryxjs.web.betterAuth");

interface GlobalWithAuth {
  [GLOBAL_AUTH_KEY]?: ReturnType<typeof createAuth>;
}

const globalForAuth = globalThis as typeof globalThis & GlobalWithAuth;

function assertAllowedEmail(email: string, rawAllowlist: string | undefined): void {
  const allowed = parseAllowedEmails(rawAllowlist);
  if (!isEmailAllowed(email, allowed)) {
    throw new APIError("FORBIDDEN", {
      message: "该邮箱不在允许登录的白名单中",
    });
  }
}

/**
 * Creates a Better Auth server instance backed by `@oryxjs/storage` and PostgreSQL.
 */
export function createAuth(options?: CreateAuthOptions) {
  const env = options?.env ?? process.env;
  const parsedEnv = authEnvSchema.safeParse({
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    GITHUB_CLIENT_ID: env.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
  });

  if (!parsedEnv.success) {
    const reason = parsedEnv.error.issues[0]?.message ?? "Invalid auth environment configuration";
    throw new OryxError(`Invalid auth configuration: ${reason}`, {
      code: "INTERNAL_ERROR",
    });
  }

  const db = options?.db ?? getDb();
  const sendMagicLinkFn =
    options?.sendMagicLink ??
    ((email: string, url: string) => sendMagicLinkEmail(email, url, { env }));

  const githubClientId = parsedEnv.data.GITHUB_CLIENT_ID?.trim();
  const githubClientSecret = parsedEnv.data.GITHUB_CLIENT_SECRET?.trim();
  const hasGithub =
    Boolean(githubClientId && githubClientId.length > 0) &&
    Boolean(githubClientSecret && githubClientSecret.length > 0);

  return betterAuth({
    baseURL: parsedEnv.data.BETTER_AUTH_URL,
    secret: parsedEnv.data.BETTER_AUTH_SECRET,
    database: prismaAdapter(db, { provider: "postgresql" }),
    ...(hasGithub && githubClientId && githubClientSecret
      ? {
          socialProviders: {
            github: {
              clientId: githubClientId,
              clientSecret: githubClientSecret,
            },
          },
        }
      : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/magic-link") {
          return;
        }
        const body = ctx.body as { readonly email?: unknown } | undefined;
        if (typeof body?.email === "string") {
          assertAllowedEmail(body.email, env.AUTH_ALLOWED_EMAILS);
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            assertAllowedEmail(user.email, env.AUTH_ALLOWED_EMAILS);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const allowed = parseAllowedEmails(env.AUTH_ALLOWED_EMAILS);
            if (allowed === null) {
              return;
            }
            const owner = await db.user.findUnique({
              where: { id: session.userId },
              select: { email: true },
            });
            if (!owner || !isEmailAllowed(owner.email, allowed)) {
              throw new APIError("FORBIDDEN", {
                message: "该邮箱不在允许登录的白名单中",
              });
            }
          },
        },
      },
    },
    plugins: [
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          assertAllowedEmail(email, env.AUTH_ALLOWED_EMAILS);
          await sendMagicLinkFn(email, url);
        },
      }),
      // tanstackStartCookies() MUST remain last so Set-Cookie headers forward cleanly.
      tanstackStartCookies(),
    ],
  });
}

export type OryxAuth = ReturnType<typeof createAuth>;

/**
 * Lazily initializes and caches the Better Auth instance so offline builds never touch env/DB.
 */
export function getAuth(): OryxAuth {
  if (!globalForAuth[GLOBAL_AUTH_KEY]) {
    globalForAuth[GLOBAL_AUTH_KEY] = createAuth();
  }
  return globalForAuth[GLOBAL_AUTH_KEY];
}
