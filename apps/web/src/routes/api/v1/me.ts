import { createFileRoute } from "@tanstack/react-router";
import { withApiHandler } from "~/server/http";
import {
  type MeResponseData,
  type RequireAuthUserDeps,
  requireAuthUser,
} from "~/server/require-auth";

export async function handleGetMe(request: Request, deps?: RequireAuthUserDeps): Promise<Response> {
  return withApiHandler<MeResponseData>(request, async () => {
    const user = await requireAuthUser(request, deps);
    return { user };
  });
}

export const Route = createFileRoute("/api/v1/me")({
  server: {
    handlers: {
      GET: ({ request }) => handleGetMe(request),
    },
  },
});
