import { OryxError, runWithRequestContext } from "@oryxjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { withApiHandler } from "~/server/http";
import { webLogger } from "~/server/logger";
import { meResponseDataSchema } from "~/server/require-auth";
import { handleGetMe } from "./me";

describe("GET /api/v1/me & withApiHandler logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 401 UNAUTHORIZED ApiResponse with x-trace-id and logs api_error at warn level when unauthenticated", async () => {
    const warnSpy = vi.spyOn(webLogger, "warn");
    const errorSpy = vi.spyOn(webLogger, "error");

    const response = await handleGetMe(
      new Request("http://127.0.0.1:3000/api/v1/me", {
        headers: {
          "x-trace-id": "invalid,multi sk-secret",
          "x-request-id": "req-fallback-401",
        },
      }),
      {
        getSessionByHeaders: async () => null,
      },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("x-trace-id")).toBe("req-fallback-401");

    const body = (await response.json()) as {
      code: string;
      message: string;
      data: unknown;
    };
    expect(body.code).toBe("UNAUTHORIZED");
    expect(body.data).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      {
        module: "api",
        event: "api_error",
        status: 401,
        code: "UNAUTHORIZED",
        traceId: "req-fallback-401",
      },
      body.message,
    );
  });

  it("reuses outer RequestContext traceId and logs 400 VALIDATION_ERROR as warn and 500 INTERNAL_ERROR as error", async () => {
    const warnSpy = vi.spyOn(webLogger, "warn");
    const errorSpy = vi.spyOn(webLogger, "error");

    const badReqRes = await runWithRequestContext({ traceId: "outer-trace-400" }, () =>
      withApiHandler(
        new Request("http://127.0.0.1:3000/api/v1/ping", {
          headers: { "x-trace-id": "should-not-override" },
        }),
        () => {
          z.string().min(1).parse("");
        },
      ),
    );
    expect(badReqRes.status).toBe(400);
    expect(badReqRes.headers.get("x-trace-id")).toBe("outer-trace-400");
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        module: "api",
        event: "api_error",
        status: 400,
        code: "VALIDATION_ERROR",
      }),
      expect.any(String),
    );

    const errRes = await withApiHandler(
      new Request("http://127.0.0.1:3000/api/v1/me", {
        headers: { "x-trace-id": "trace-err-500" },
      }),
      () => {
        throw new OryxError("boom", { code: "INTERNAL_ERROR" });
      },
    );
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get("x-trace-id")).toBe("trace-err-500");
    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        module: "api",
        event: "api_error",
        status: 500,
        code: "INTERNAL_ERROR",
      }),
      expect.any(String),
    );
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
