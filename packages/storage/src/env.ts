import { OryxError } from "@oryxjs/core";
import { z } from "zod";

const POSTGRES_PROTOCOLS = new Set(["postgresql:", "postgres:"]);

export const databaseUrlSchema = z
  .string()
  .trim()
  .min(1, "DATABASE_URL must be a non-empty PostgreSQL connection string")
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return POSTGRES_PROTOCOLS.has(parsed.protocol) && parsed.hostname.length > 0;
      } catch {
        return false;
      }
    },
    {
      message: "DATABASE_URL must use postgresql:// or postgres:// with a valid host",
    },
  );

/**
 * Validates and normalizes a PostgreSQL connection URL without echoing raw credentials in errors.
 */
export function parseDatabaseUrl(raw: string | undefined): string {
  if (typeof raw !== "string") {
    throw new OryxError("Missing DATABASE_URL environment variable", {
      code: "INTERNAL_ERROR",
    });
  }

  const result = databaseUrlSchema.safeParse(raw);
  if (!result.success) {
    const reason =
      result.error.issues[0]?.message ?? "Invalid PostgreSQL DATABASE_URL configuration";
    throw new OryxError(reason, {
      code: "INTERNAL_ERROR",
    });
  }

  return result.data;
}
