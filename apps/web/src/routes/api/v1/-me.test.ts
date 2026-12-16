import { describe, expect, it } from "vitest";
import { meResponseDataSchema } from "~/server/require-auth";
import { handleGetMe } from "./me";

describe("GET /api/v1/me", () => {
  it("returns 401 UNAUTHORIZED ApiResponse with x-trace-id when unauthenticated", async () => {
    const response = await handleGetMe(new Request("http://127.0.0.1:3000/api/v1/me"), {
      getSessionByHeaders: async () => null,
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("x-trace-id")).toBeTruthy();

    const body = (await response.json()) as {
      code: string;
      message: string;
      data: unknown;
    };
    expect(body.code).toBe("UNAUTHORIZED");
    expect(body.data).toBeNull();
  });

  it("returns 200 OK with sanitized user matching meResponseDataSchema when authenticated", async () => {
    const response = await handleGetMe(
      new Request("http://127.0.0.1:3000/api/v1/me", {
        headers: { "x-trace-id": "trace-me-200" },
      }),
      {
        getSessionByHeaders: async () => ({
          user: {
            id: "user_1",
            name: "Alice",
            email: "alice@example.com",
            image: null,
            emailVerified: true,
          },
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-trace-id")).toBe("trace-me-200");

    const body = (await response.json()) as {
      code: string;
      data: unknown;
    };
    expect(body.code).toBe("OK");
    const parsed = meResponseDataSchema.parse(body.data);
    expect(parsed.user).toEqual({
      id: "user_1",
      name: "Alice",
      email: "alice@example.com",
      image: null,
      emailVerified: true,
    });
  });
});
