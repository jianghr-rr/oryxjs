import { createLogger } from "@oryxjs/core";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { createNodeRequestLogger } from "./server/http-logging.mjs";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? "3000");

function oryxRequestLoggingPlugin(): Plugin {
  const devLogger = createLogger({ name: "oryxjs-web" });
  const middleware = createNodeRequestLogger({ logger: devLogger });
  return {
    name: "oryx-request-logging",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    host,
    port,
  },
  preview: {
    host,
    port,
  },
  plugins: [
    oryxRequestLoggingPlugin(),
    tailwindcss(),
    tanstackStart({
      server: {
        build: {
          inlineCss: true,
        },
      },
    }),
    viteReact(),
  ],
});
