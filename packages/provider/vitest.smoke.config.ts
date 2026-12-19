import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL("../../tools/provider-smoke/", import.meta.url)),
  test: { include: ["provider-smoke.integration.test.ts"] },
});
