import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { getAuth } from "~/server/auth";

/**
 * Reads the current Better Auth session from request cookies on SSR or RPC calls.
 */
export const getSession = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  return getAuth().api.getSession({ headers: request.headers });
});
