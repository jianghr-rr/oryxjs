import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { requireSession } from "./require-session";

describe("requireSession", () => {
  it("returns the session when authenticated", () => {
    const activeSession = { user: { id: "u_1", email: "user@example.com" } };
    expect(requireSession({ session: activeSession, redirectTo: "/console" })).toBe(activeSession);
  });

  it("throws a TanStack Router redirect to /login with sanitized redirect search", () => {
    let thrown: unknown;
    try {
      requireSession({ session: null, redirectTo: "/console" });
    } catch (error) {
      thrown = error;
    }

    expect(isRedirect(thrown)).toBe(true);
    if (isRedirect(thrown)) {
      expect(thrown.options.to).toBe("/login");
      expect(thrown.options.search).toEqual({ redirect: "/console" });
    }
  });

  it("sanitizes unsafe redirect targets before redirecting", () => {
    let thrown: unknown;
    try {
      requireSession({ session: undefined, redirectTo: "https://evil.com" });
    } catch (error) {
      thrown = error;
    }

    expect(isRedirect(thrown)).toBe(true);
    if (isRedirect(thrown)) {
      expect(thrown.options.search).toEqual({ redirect: "/console" });
    }
  });
});
