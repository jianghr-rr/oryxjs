import { OryxError } from "@oryxjs/core";
import { z } from "zod";
import { getAuth } from "~/server/auth";

if (Reflect.get(globalThis, "window") !== undefined) {
  throw new Error("~/server/require-auth is server-only and must not be imported in client code");
}

export const authenticatedUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  image: z.string().nullable(),
  emailVerified: z.boolean(),
});

export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;

export const meResponseDataSchema = z.object({
  user: authenticatedUserSchema,
});

export type MeResponseData = z.infer<typeof meResponseDataSchema>;

export interface RequireAuthUserDeps {
  readonly getSessionByHeaders?: (headers: Headers) => Promise<{
    readonly user?: {
      readonly id?: unknown;
      readonly name?: unknown;
      readonly email?: unknown;
      readonly image?: unknown;
      readonly emailVerified?: unknown;
    } | null;
  } | null>;
}

/**
 * Verifies the database session from request headers and returns the sanitized user profile.
 */
export async function requireAuthUser(
  request: Request,
  deps?: RequireAuthUserDeps,
): Promise<AuthenticatedUser> {
  const session = deps?.getSessionByHeaders
    ? await deps.getSessionByHeaders(request.headers)
    : await getAuth().api.getSession({ headers: request.headers });

  const user = session?.user;
  if (!user) {
    throw new OryxError("Authentication required", {
      code: "UNAUTHORIZED",
    });
  }

  const parsed = authenticatedUserSchema.safeParse({
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    emailVerified: Boolean(user.emailVerified),
  });

  if (!parsed.success) {
    throw new OryxError("Invalid authenticated user session", {
      code: "UNAUTHORIZED",
    });
  }

  return parsed.data;
}
