import { isOryxError } from "@oryxjs/core";
import { describe, expect, it } from "vitest";
import { parseDatabaseUrl } from "./env.js";

describe("parseDatabaseUrl", () => {
  it("accepts and trims valid postgresql:// and postgres:// URLs", () => {
    expect(parseDatabaseUrl("  postgresql://user:pass@127.0.0.1:5432/oryxjs  ")).toBe(
      "postgresql://user:pass@127.0.0.1:5432/oryxjs",
    );
    expect(parseDatabaseUrl("postgres://user:pass@db.example.com:6543/app?sslmode=require")).toBe(
      "postgres://user:pass@db.example.com:6543/app?sslmode=require",
    );
  });

  it("rejects undefined or empty values with OryxError INTERNAL_ERROR", () => {
    for (const input of [undefined, "", "   "]) {
      let caught: unknown;
      try {
        parseDatabaseUrl(input);
      } catch (error) {
        caught = error;
      }
      expect(isOryxError(caught)).toBe(true);
      if (isOryxError(caught)) {
        expect(caught.code).toBe("INTERNAL_ERROR");
      }
    }
  });

  it("rejects non-PostgreSQL schemes and malformed URLs without leaking credentials", () => {
    const secret = "s3cr3t-p@ssword-do-not-leak";
    for (const invalid of [
      `mysql://root:${secret}@127.0.0.1:3306/oryxjs`,
      `file:./${secret}.db`,
      `not-a-url-${secret}`,
      `postgresql://${secret}@/missing-host`,
    ]) {
      let caught: unknown;
      try {
        parseDatabaseUrl(invalid);
      } catch (error) {
        caught = error;
      }
      expect(isOryxError(caught)).toBe(true);
      if (isOryxError(caught)) {
        expect(caught.code).toBe("INTERNAL_ERROR");
        expect(caught.message).not.toContain(secret);
        expect(caught.message).not.toContain(invalid);
      }
    }
  });
});
