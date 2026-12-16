import "dotenv/config";

import { defineConfig } from "prisma/config";

// Prisma 7 CLI config: reads DIRECT_URL directly (non-throwing fallback "")
// so `prisma generate` succeeds offline in CI without database credentials.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DIRECT_URL ?? "",
  },
});
