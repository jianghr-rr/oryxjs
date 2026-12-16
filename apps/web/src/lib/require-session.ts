import { redirect } from "@tanstack/react-router";
import { sanitizeRedirectPath } from "~/lib/redirect";

export interface RequireSessionArgs<TSession> {
  readonly session: TSession | null | undefined;
  readonly redirectTo: string;
}

/**
 * Pure route guard for protected pages: returns the active session or redirects to `/login`.
 */
export function requireSession<TSession>({
  session,
  redirectTo,
}: RequireSessionArgs<TSession>): TSession {
  if (!session) {
    throw redirect({
      to: "/login",
      search: {
        redirect: sanitizeRedirectPath(redirectTo, "/console"),
      },
    });
  }

  return session;
}
